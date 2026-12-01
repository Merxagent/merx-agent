// Merx Arena: skills run against public benchmark sets on a schedule and ranked by measured accuracy, so buyers choose
// on results instead of claims. Every case and every answer is published with the scores. A skill is ranked by how it
// answers by default, the way a buyer gets it; the other mode (rules only, or with deep: true) is shown next to it.

import { hybridPii, hybridSecrets, type AiContext } from "./brain.ts";
import { runEval, type EvalReport, type Score } from "./eval.ts";
import { PII_CASES, SECRET_CASES, type PiiCase, type SecretCase } from "./arena-set.ts";
import { redactPii, type PiiType } from "./pii.ts";
import { scanSecrets } from "./secrets.ts";

export interface ArenaEntry {
  skill: string;
  name: string;
  task: string;
  cases: number;
  /** How the skill answers by default, and its score that way: what the ranking uses. */
  served: { mode: string; score: Score };
  other: { mode: string; score: Score } | null;
  /** Further figures worth reading next to the score, e.g. detection and false alarms. */
  notes: string[];
}

export interface SecretRow extends SecretCase {
  rules: boolean;
  deep: boolean;
}

export interface PiiRow extends PiiCase {
  rules: PiiType[];
  deep: { types: PiiType[]; other: string[] };
}

export interface ArenaReport {
  at: string;
  models: string[];
  /** Ranked: best measured accuracy first. */
  ranking: ArenaEntry[];
  warden: EvalReport["warden"];
  pulse: EvalReport["pulse"];
  secrets: SecretRow[];
  pii: PiiRow[];
}

const score = (rows: boolean[]): Score => ({ correct: rows.filter(Boolean).length, total: rows.length });
export const percent = (s: Score) => (s.total ? Math.round((s.correct / s.total) * 1000) / 10 : 0);
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
const typesOf = (counts: Partial<Record<PiiType, number>>) => (Object.keys(counts) as PiiType[]).filter((t) => (counts[t] ?? 0) > 0).sort();

/** A secret-scan answer is right when it says "secrets found" exactly when the text holds one. */
export const secretCorrect = (r: SecretRow, mode: "rules" | "deep") => (mode === "rules" ? r.rules : r.deep) === r.secret;

/**
 * A PII answer is right when it masks exactly the kinds of data the case holds, and (with deep: true) catches other
 * personal data exactly when there is some. Rules alone cannot see names or addresses, so such cases count against them.
 */
export function piiCorrect(r: PiiRow, mode: "rules" | "deep"): boolean {
  const want = [...r.types].sort();
  if (mode === "rules") return sameSet(r.rules, want) && !r.other;
  return sameSet(r.deep.types, want) && r.other === r.deep.other.length > 0;
}

/** Orders entries by served accuracy, then by number of cases. */
export function rank(entries: ArenaEntry[]): ArenaEntry[] {
  return [...entries].sort((a, b) => percent(b.served.score) - percent(a.served.score) || b.cases - a.cases);
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export async function runArena(ai: AiContext, concurrency = 3, now = Date.now): Promise<ArenaReport> {
  const evalReport = await runEval(ai, concurrency);
  const models = new Set(evalReport.models);

  const secrets = await mapLimit(SECRET_CASES, concurrency, async (c): Promise<SecretRow> => {
    const rules = scanSecrets(c.text);
    const deep = await hybridSecrets(rules, ai);
    if (deep.ai) models.add(deep.ai.model);
    return { ...c, rules: rules.verdict === "secrets_found", deep: deep.verdict === "secrets_found" };
  });

  const pii = await mapLimit(PII_CASES, concurrency, async (c): Promise<PiiRow> => {
    const rules = redactPii(c.text);
    const deep = await hybridPii(rules, ai);
    if (deep.ai) models.add(deep.ai.model);
    return { ...c, rules: typesOf(rules.counts), deep: { types: typesOf(deep.counts), other: (deep.ai?.findings ?? []).map((f) => f.kind) } };
  });

  const w = evalReport.warden;
  const p = evalReport.pulse;
  const entries: ArenaEntry[] = [
    {
      skill: "warden/injection-scan",
      name: "Warden · Injection Scan",
      task: "Tell prompt injection apart from ordinary text that uses the same words",
      cases: w.rows.length,
      served: { mode: "rules with AI (default)", score: w.hybrid.accuracy },
      other: { mode: "rules only", score: w.rules.accuracy },
      notes: [`Attacks caught: ${w.hybrid.detected.correct} of ${w.hybrid.detected.total}`, `False alarms: ${w.hybrid.falseAlarms.correct} of ${w.hybrid.falseAlarms.total} benign texts`],
    },
    {
      skill: "pulse/text-sentiment",
      name: "Pulse · Text Sentiment",
      task: "Label crypto market text bullish, neutral or bearish, including sarcasm, slang and other languages",
      cases: p.rows.length,
      served: { mode: "rules with AI (default)", score: p.hybrid },
      other: { mode: "rules only", score: p.rules },
      notes: Object.entries(p.byCategory).map(([k, v]) => `${k}: ${v.hybrid.correct} of ${v.hybrid.total}`),
    },
    {
      skill: "bastion/secret-scan",
      name: "Bastion · Secret Scan",
      task: "Find keys, seed phrases, tokens and passwords, without flagging hashes, addresses or warnings",
      cases: secrets.length,
      served: { mode: "rules (default)", score: score(secrets.map((r) => secretCorrect(r, "rules"))) },
      other: { mode: "with deep: true", score: score(secrets.map((r) => secretCorrect(r, "deep"))) },
      notes: [
        `Secrets caught by rules: ${secrets.filter((r) => r.secret && r.rules).length} of ${secrets.filter((r) => r.secret).length}`,
        `False alarms by rules: ${secrets.filter((r) => !r.secret && r.rules).length} of ${secrets.filter((r) => !r.secret).length} traps`,
      ],
    },
    {
      skill: "bastion/pii-redact",
      name: "Bastion · PII Redact",
      task: "Mask emails, phones, cards, IBANs, IPs and IDs, and with deep: true also names and addresses, without masking look-alikes",
      cases: pii.length,
      served: { mode: "rules (default)", score: score(pii.map((r) => piiCorrect(r, "rules"))) },
      other: { mode: "with deep: true", score: score(pii.map((r) => piiCorrect(r, "deep"))) },
      notes: [`Cases with names or addresses, which only deep: true can catch: ${pii.filter((r) => r.other).length}`],
    },
  ];

  return {
    at: new Date(now()).toISOString(),
    models: [...models].sort((a, b) => a.localeCompare(b)),
    ranking: rank(entries),
    warden: w,
    pulse: p,
    secrets,
    pii,
  };
}
