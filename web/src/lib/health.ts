// Uptime history: every few minutes a scheduled job asks each paid skill for a quote (no payment) and checks the
// chain. Results are aggregated per UTC day in one document, so the status page needs a single read.

import { decodeHeader } from "../../sdk/src/encoding.ts";
import { listedSkills } from "./data.ts";
import { readJson, updateDoc } from "./store.ts";

export const HEALTH_DOC = "health/summary.json";
export const KEEP_DAYS = 90;
/** Samples closer together than this are ignored, so extra requests to the job can't skew the numbers. */
export const MIN_SAMPLE_GAP_MS = 4 * 60_000;

export type Results = Record<string, boolean>;
export interface DayTally {
  up: number;
  total: number;
}
export interface HealthSummary {
  since: string | null;
  days: Record<string, Record<string, DayTally>>;
  last: { at: number; results: Results } | null;
}

export const EMPTY_SUMMARY: HealthSummary = { since: null, days: {}, last: null };

export const CHECKS: { key: string; label: string }[] = [
  ...listedSkills.map((s) => ({ key: s.key, label: `${s.agentName} · ${s.name}` })),
  { key: "chain", label: "Chain (new blocks)" },
];

/** A skill is up when it answers an unpaid request with a valid 402 quote at its catalog price, to the expected payee. */
export async function checkSkills(
  siteUrl: string,
  payTo: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<Results> {
  const results: Results = {};
  await Promise.all(
    listedSkills.map(async (s) => {
      try {
        const res = await fetchImpl(`${siteUrl}/api/x402/${s.key}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(s.example.input),
          signal: AbortSignal.timeout(15_000),
        });
        const header = res.headers.get("PAYMENT-REQUIRED");
        if (res.status !== 402 || !header || !payTo) {
          results[s.key] = false;
          return;
        }
        const quote = decodeHeader<{ accepts: { amount: string; payTo: string }[] }>(header).accepts?.[0];
        const expected = String(Math.round(s.price.amount * 1e6));
        results[s.key] = !!quote && quote.amount === expected && quote.payTo.toLowerCase() === payTo.toLowerCase();
      } catch {
        results[s.key] = false;
      }
    }),
  );
  return results;
}

/** Adds one sample to a summary in place: a tally per key for the sample's UTC day, keeping the last KEEP_DAYS days. */
export function addSample(s: HealthSummary, results: Results, now: number): HealthSummary {
  const day = new Date(now).toISOString().slice(0, 10);
  const tallies = (s.days[day] ??= {});
  for (const [key, up] of Object.entries(results)) {
    const t = (tallies[key] ??= { up: 0, total: 0 });
    t.total += 1;
    if (up) t.up += 1;
  }
  const keep = Object.keys(s.days).sort((a, b) => a.localeCompare(b)).slice(-KEEP_DAYS);
  s.days = Object.fromEntries(keep.map((d) => [d, s.days[d]]));
  s.since = s.since && keep.includes(s.since) ? s.since : keep[0];
  s.last = { at: now, results };
  return s;
}

/** Adds one sample. Returns false when it was skipped because the previous sample is too recent. */
export async function recordSample(results: Results, now = Date.now()): Promise<boolean> {
  let recorded = false;
  await updateDoc<HealthSummary>(HEALTH_DOC, EMPTY_SUMMARY, (s) => {
    if (s.last && now - s.last.at < MIN_SAMPLE_GAP_MS) return null;
    recorded = true;
    return addSample(s, results, now);
  });
  return recorded;
}

/** Uptime over the last `days` days across several keys together (all of one seller's endpoints), or null without data. */
export function combinedUptime(summary: HealthSummary, keys: string[], days = 30): { percent: number | null; checks: number } {
  const recent = Object.keys(summary.days).sort((a, b) => a.localeCompare(b)).slice(-days);
  let up = 0;
  let total = 0;
  for (const d of recent) {
    for (const k of keys) {
      const t = summary.days[d][k];
      if (t) {
        up += t.up;
        total += t.total;
      }
    }
  }
  return { percent: total ? Math.round((up / total) * 10_000) / 100 : null, checks: total };
}

export const loadHealth = () => readJson<HealthSummary>(HEALTH_DOC, EMPTY_SUMMARY);

/** Uptime over the days that have samples, as a percentage with two decimals, or null without data. */
export function uptimePercent(summary: HealthSummary, key: string, days = 30): number | null {
  const recent = Object.keys(summary.days).sort((a, b) => a.localeCompare(b)).slice(-days);
  let up = 0;
  let total = 0;
  for (const d of recent) {
    const t = summary.days[d][key];
    if (t) {
      up += t.up;
      total += t.total;
    }
  }
  return total ? Math.round((up / total) * 10_000) / 100 : null;
}

/** The last `days` calendar days ending today, each with its share of successful checks (null when not sampled). */
export function dailyShares(summary: HealthSummary, key: string, days = 30, now = Date.now()): { day: string; share: number | null }[] {
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(now - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    const t = summary.days[day]?.[key];
    return { day, share: t && t.total ? t.up / t.total : null };
  });
}
