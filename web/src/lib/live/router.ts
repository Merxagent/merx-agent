// The skill router: ask for a task, not a skill. Each task has more than one Merx skill that can do it. The router
// tries them in order of their record (uptime over 30 days and recent failures, with the fuller answer first when
// records are equal), moves to the next one if a skill fails, and answers in one shape whichever skill served. The
// buyer pays the task's price once, only when a skill answered; if every skill fails, nothing is charged.

import type { LiveContext, LiveSkill } from "./skills.ts";

export type Level = "red" | "amber" | "green" | "info";

export interface TokenCheck {
  verdict: "red_flags" | "caution" | "no_red_flags" | "not_a_token";
  coverage: "full" | "contract only";
  name: string | null;
  symbol: string | null;
  findings: { level: Level; text: string }[];
}

export interface CryptoMood {
  mood: "bullish" | "neutral" | "bearish" | "mixed" | null;
  score: number | null;
  summary: string | null;
  posts: { url: string; author: string; text: string }[];
  source: string;
}

interface Candidate<I, A> {
  skill: string;
  /** Lower comes first when records are equally good: the fuller answer. */
  prefer: number;
  input(i: I): unknown;
  answer(output: unknown): A;
}

export interface Task<I, A> {
  id: string;
  candidates: Candidate<I, A>[];
  /** Failures that mean the request itself cannot be served, so trying another skill would be wrong. */
  final?(error: Error): boolean;
}

type Out = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : null);

export const TOKEN_CHECK: Task<{ token: string }, TokenCheck> = {
  id: "token-check",
  candidates: [
    {
      skill: "swarm/token-report",
      prefer: 0,
      input: ({ token }) => ({ token }),
      answer(o) {
        const r = o as Out & { contract?: Out; findings?: { level: Level; text: string }[] };
        return {
          verdict: r.verdict as TokenCheck["verdict"],
          coverage: "full",
          name: str(r.contract?.name),
          symbol: str(r.contract?.symbol),
          findings: (r.findings ?? []).map((f) => ({ level: f.level, text: f.text })),
        };
      },
    },
    {
      skill: "scope/token-inspector",
      prefer: 1,
      input: ({ token }) => ({ token }),
      answer(o) {
        const r = o as Out & { risks?: string[] };
        const only = { level: "info" as const, text: "Only the contract was checked: not its market, source code, deployer or metadata." };
        if (r.isContract !== true || r.standard !== "ERC-20") {
          return { verdict: "not_a_token", coverage: "contract only", name: null, symbol: null, findings: [{ level: "info", text: r.isContract === true ? "This contract is not an ERC-20 token." : "This address is a wallet, not a contract." }] };
        }
        const risks = r.risks ?? [];
        return {
          // A contract-only check never says "red flags": it did not look at enough to weigh them.
          verdict: risks.length ? "caution" : "no_red_flags",
          coverage: "contract only",
          name: str(r.name),
          symbol: str(r.symbol),
          findings: [...risks.map((text) => ({ level: "amber" as const, text })), only],
        };
      },
    },
  ],
};

export const CRYPTO_MOOD: Task<{ query: string; days: number }, CryptoMood> = {
  id: "crypto-mood",
  candidates: [
    {
      skill: "herald/x-pulse",
      prefer: 0,
      input: ({ query, days }) => ({ query, days }),
      answer(o) {
        const r = o as Out & { posts?: { url: string; author: string; gist: string }[] };
        return {
          mood: (r.mood as CryptoMood["mood"]) ?? null,
          score: typeof r.score === "number" ? r.score : null,
          summary: str(r.summary),
          posts: (r.posts ?? []).map((p) => ({ url: p.url, author: p.author, text: p.gist })),
          source: "X, read by Grok",
        };
      },
    },
    {
      skill: "herald/social-search",
      prefer: 1,
      input: ({ query }) => ({ query, sort: "latest", limit: 20 }),
      answer(o) {
        const r = o as Out & { posts?: { url: string; author: string; text: string }[]; mood?: { label: CryptoMood["mood"]; score: number } | null; ai?: { summary?: string } | null };
        return {
          mood: r.mood?.label ?? null,
          score: r.mood?.score ?? null,
          summary: str(r.ai?.summary),
          posts: (r.posts ?? []).slice(0, 10).map((p) => ({ url: p.url, author: p.author, text: p.text.slice(0, 280) })),
          source: "Bluesky",
        };
      },
    },
  ],
  // X Pulse covers crypto and web3 only; another source must not answer what the task does not cover.
  final: (e) => /crypto and web3 topics only/.test(e.message),
};

// ── Records ──

const RECENT = 10;
const recent = new Map<string, boolean[]>();

/** Remembers how a routed call went, for ordering the next ones. */
export function recordOutcome(skill: string, ok: boolean) {
  const list = recent.get(skill) ?? [];
  list.push(ok);
  recent.set(skill, list.slice(-RECENT));
}

export function resetOutcomes() {
  recent.clear();
}

export interface SkillRecord {
  skill: string;
  uptimePercent: number | null;
  recentFailures: number;
  recentCalls: number;
  healthy: boolean;
}

/** A skill is healthy with at least 95% uptime over 30 days (or no data yet) and fewer than 3 of its last 5 routed calls failed. */
export function recordOf(skill: string, uptime: number | null): SkillRecord {
  const list = recent.get(skill) ?? [];
  const last5 = list.slice(-5);
  const recentFailures = last5.filter((ok) => !ok).length;
  return { skill, uptimePercent: uptime, recentFailures, recentCalls: list.length, healthy: (uptime === null || uptime >= 95) && recentFailures < 3 };
}

/** Healthy skills first; among equals, the fuller answer first. */
export function order<I, A>(task: Task<I, A>, uptime: (skill: string) => number | null): { candidate: Candidate<I, A>; record: SkillRecord }[] {
  return task.candidates
    .map((candidate) => ({ candidate, record: recordOf(candidate.skill, uptime(candidate.skill)) }))
    .sort((a, b) => Number(b.record.healthy) - Number(a.record.healthy) || a.candidate.prefer - b.candidate.prefer);
}

export interface Routed<A> {
  task: string;
  answer: A;
  servedBy: { skill: string; price: string };
  tried: { skill: string; outcome: string }[];
  records: SkillRecord[];
  raw: unknown;
}

export interface RouteDeps {
  skills: Record<string, LiveSkill<never, unknown>>;
  uptime(skill: string): number | null;
}

/** Runs the task: each skill in order until one answers. Throws, so nothing is charged, when none can. */
export async function route<I, A>(task: Task<I, A>, input: I, ctx: LiveContext, deps: RouteDeps): Promise<Routed<A>> {
  const ordered = order(task, deps.uptime);
  const tried: Routed<A>["tried"] = [];
  for (const { candidate } of ordered) {
    const live = deps.skills[candidate.skill];
    if (!live) {
      tried.push({ skill: candidate.skill, outcome: "not available" });
      continue;
    }
    // Shield Mode runs without AI models, so a skill only an AI model can answer is skipped, not tried.
    if (live.needsAi && (ctx.private || !ctx.ai)) {
      tried.push({ skill: candidate.skill, outcome: ctx.private ? "skipped in Shield Mode" : "skipped: no AI model available" });
      continue;
    }
    const valid = live.validate(candidate.input(input));
    if (!valid.ok) {
      tried.push({ skill: candidate.skill, outcome: `input not accepted: ${valid.error}` });
      continue;
    }
    try {
      const raw = await live.run(valid.value as never, ctx);
      const answer = candidate.answer(raw);
      recordOutcome(candidate.skill, true);
      return { task: task.id, answer, servedBy: { skill: candidate.skill, price: live.price }, tried, records: ordered.map((o) => o.record), raw };
    } catch (e) {
      // A request the task does not cover ends here, and says nothing about the skill's health.
      if (task.final?.(e as Error)) throw e;
      recordOutcome(candidate.skill, false);
      tried.push({ skill: candidate.skill, outcome: "failed" });
    }
  }
  throw new Error(`No skill could do ${task.id} right now (${tried.map((t) => `${t.skill}: ${t.outcome}`).join("; ")}). Nothing was charged.`);
}
