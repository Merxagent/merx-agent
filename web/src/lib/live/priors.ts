// Credit records from Priors (priors.trade), a lending protocol for ERC-8004 agents on Robinhood Chain: what an
// address's agents have borrowed and repaid. Read from Priors' public check API, which is free, keyless and meant for
// third-party readers (https://github.com/priors-agents/priors/blob/main/docs/CHECK-API.md).
//
// The answer is untrusted input. Only numbers and known values are kept, free text such as agent names is dropped,
// and links are built here from the agent id. Any failure returns null, and the caller carries on without it.

import type { Address } from "viem";

const ENDPOINT = "https://priors.trade/api/check";
const TIMEOUT_MS = 4_000;
const CACHE_MS = 5 * 60_000;
const CACHE_MAX = 500;
const MAX_AGENTS = 5;

const VERDICTS = ["no record", "defaulted", "no repayments yet", "repaid"] as const;
export type CreditVerdict = (typeof VERDICTS)[number];

export interface CreditAgent {
  agentId: number;
  /** Why the agent matched the address: it owns the agent, or the agent declared it as its payment wallet. */
  matchedAs: ("owner" | "declared wallet")[];
  loansRepaid: number;
  volumeRepaidUsdg: number;
  activeLoans: number;
  defaulted: boolean;
  /** Priors Score v2, 0 to 1000, or null while Priors' published scores are stale. */
  score: number | null;
  page: string;
}

export interface CreditRecord {
  source: "Priors (priors.trade)";
  verdict: CreditVerdict;
  agents: CreditAgent[];
  /** The chain block the answer was read at. */
  block: number | null;
  checkUrl: string;
}

const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 1_000_000) / 1_000_000 : 0);

/** Keeps only the fields Merx shows, in the shapes it expects. Null when the answer is not a Priors check answer. */
export function parseCredit(body: unknown, checkUrl: string): CreditRecord | null {
  const b = body as { verdict?: unknown; agents?: unknown; block?: unknown } | null;
  if (!b || !VERDICTS.includes(b.verdict as CreditVerdict) || !Array.isArray(b.agents)) return null;
  const agents: CreditAgent[] = [];
  for (const raw of b.agents.slice(0, MAX_AGENTS)) {
    const a = raw as { agentId?: unknown; matchedAs?: unknown; record?: Record<string, unknown>; scoreV2?: { score?: unknown } | null };
    if (typeof a?.agentId !== "number" || !Number.isSafeInteger(a.agentId) || a.agentId < 0) continue;
    const r = a.record ?? {};
    const score = a.scoreV2 && typeof a.scoreV2.score === "number" && a.scoreV2.score >= 0 && a.scoreV2.score <= 1000 ? Math.round(a.scoreV2.score) : null;
    agents.push({
      agentId: a.agentId,
      matchedAs: Array.isArray(a.matchedAs) ? (a.matchedAs.filter((m) => m === "owner" || m === "declared wallet") as CreditAgent["matchedAs"]) : [],
      loansRepaid: count(r.loansRepaid),
      volumeRepaidUsdg: amount(r.volumeRepaidUsdg),
      activeLoans: count(r.activeLoans),
      defaulted: r.defaulted === true,
      score,
      page: `https://priors.trade/agent?id=${a.agentId}`,
    });
  }
  return { source: "Priors (priors.trade)", verdict: b.verdict as CreditVerdict, agents, block: typeof b.block === "number" ? count(b.block) : null, checkUrl };
}

const cache = new Map<string, { at: number; value: CreditRecord }>();

/** The Priors credit record of an address, or null when Priors could not be reached or answered something unexpected. */
export async function priorsCredit(address: Address, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<CreditRecord | null> {
  const key = address.toLowerCase();
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  const checkUrl = `${ENDPOINT}?address=${key}`;
  try {
    const res = await fetchImpl(checkUrl, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const value = parseCredit(await res.json(), checkUrl);
    if (!value) return null;
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    cache.set(key, { at: now, value });
    return value;
  } catch {
    return null;
  }
}

/** For tests. */
export function resetPriorsCache() {
  cache.clear();
}
