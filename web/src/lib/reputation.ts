// One reputation score per seller, from facts anyone can check: what buyers paid them (USDG on Robinhood Chain, also
// written to MerxRegistry), how many different buyers, how often their endpoints answered, verified ratings from
// buyers who paid, and their agents' loan record on Priors. Open to any protocol at /api/v1/reputation.
//
// The score only counts what has been shown: a component without data scores zero and says so, never a guess. Each
// component lists its points, its maximum and the value it came from, so anyone can recompute it.

import type { Address } from "viem";
import type { SellerIncome } from "./income.ts";
import type { CreditRecord } from "./live/priors.ts";

export const REPUTATION_VERSION = 1;
export const MAX = { income: 25, buyers: 25, uptime: 20, ratings: 15, loans: 15 } as const;
/** USDG paid in 90 days for full income points, and distinct buyers in 90 days for full buyer points. */
export const FULL_INCOME_USDG = 100;
export const FULL_BUYERS = 50;
/** Uptime below this earns nothing; 100% earns full points. */
export const UPTIME_FLOOR = 90;
/** Ratings start from a neutral 3 with this much weight, so a few ratings cannot swing the score. */
export const RATING_PRIOR = { score: 3, weight: 5 } as const;
/** The most a seller whose agents defaulted on a loan can score. */
export const DEFAULT_CAP = 25;

export interface ReputationFacts {
  address: Address;
  kind: "merx" | "independent" | "unknown";
  income: SellerIncome;
  uptime: { percent: number | null; checks: number; endpoints: number };
  ratings: { count: number; sum: number };
  /** The Priors record; null when Priors has none, undefined when it could not be read. */
  credit: CreditRecord | null | undefined;
}

export interface Component {
  key: keyof typeof MAX;
  label: string;
  points: number;
  max: number;
  value: string;
  measured: boolean;
}

export interface Reputation {
  address: Address;
  network: "eip155:4663";
  version: number;
  score: number;
  max: 100;
  asOf: string;
  kind: ReputationFacts["kind"];
  components: Component[];
  flags: string[];
  methodology: string;
  sources: { income: string; loans: string | null };
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
/** 0 at zero, 1 at `full`, rising fastest early: the first buyers and dollars matter most. */
const logShare = (v: number, full: number) => (v > 0 ? clamp01(Math.log10(1 + v) / Math.log10(1 + full)) : 0);

export function reputation(f: ReputationFacts, siteUrl: string): Reputation {
  const flags: string[] = [];
  const recent = f.income.last90Days;
  const usdg = Number(recent.usdg);
  const top = f.income.total.topBuyerShare;
  // When one buyer pays most of the income it says little about the market, so income counts for less (half at 100%).
  const concentration = top > 0.5 ? 1 - (top - 0.5) : 1;
  if (top > 0.5 && recent.calls > 0) flags.push(`One buyer paid ${Math.round(top * 100)}% of all income, so income counts for less.`);

  const income: Component = {
    key: "income",
    label: "Income, last 90 days",
    points: round1(MAX.income * logShare(usdg, FULL_INCOME_USDG) * concentration),
    max: MAX.income,
    value: `${recent.usdg} USDG from ${recent.calls} paid call${recent.calls === 1 ? "" : "s"}`,
    measured: true,
  };
  const buyers: Component = {
    key: "buyers",
    label: "Distinct buyers, last 90 days",
    points: round1(MAX.buyers * logShare(recent.buyers, FULL_BUYERS)),
    max: MAX.buyers,
    value: `${recent.buyers} buyer${recent.buyers === 1 ? "" : "s"}`,
    measured: true,
  };
  const uptime: Component =
    f.uptime.percent === null
      ? { key: "uptime", label: "Uptime, last 30 days", points: 0, max: MAX.uptime, value: "not measured yet", measured: false }
      : {
          key: "uptime",
          label: "Uptime, last 30 days",
          points: round1(MAX.uptime * clamp01((f.uptime.percent - UPTIME_FLOOR) / (100 - UPTIME_FLOOR))),
          max: MAX.uptime,
          value: `${f.uptime.percent}% of ${f.uptime.checks} checks across ${f.uptime.endpoints} endpoint${f.uptime.endpoints === 1 ? "" : "s"}`,
          measured: true,
        };
  const avg = f.ratings.count ? (f.ratings.sum + RATING_PRIOR.score * RATING_PRIOR.weight) / (f.ratings.count + RATING_PRIOR.weight) : null;
  const ratings: Component =
    avg === null
      ? { key: "ratings", label: "Verified ratings", points: 0, max: MAX.ratings, value: "no ratings yet", measured: false }
      : {
          key: "ratings",
          label: "Verified ratings",
          points: round1(MAX.ratings * clamp01((avg - 1) / 4)),
          max: MAX.ratings,
          value: `${round1(f.ratings.sum / f.ratings.count)} out of 5 from ${f.ratings.count} rating${f.ratings.count === 1 ? "" : "s"} (${round1(avg)} weighted)`,
          measured: true,
        };
  const verdict = f.credit === undefined ? null : (f.credit?.verdict ?? "no record");
  const loanPoints = verdict === "repaid" ? MAX.loans : verdict === "no repayments yet" ? 5 : 0;
  if (verdict === "defaulted") flags.push(`Agents of this seller defaulted on a loan on Priors, so the score is capped at ${DEFAULT_CAP}.`);
  const loans: Component = {
    key: "loans",
    label: "Loan record on Priors",
    points: loanPoints,
    max: MAX.loans,
    value: verdict === null ? "could not be read right now" : verdict,
    measured: verdict !== null,
  };

  const components = [income, buyers, uptime, ratings, loans];
  const total = components.reduce((t, c) => t + c.points, 0);
  const score = Math.round(verdict === "defaulted" ? Math.min(total, DEFAULT_CAP) : total);
  return {
    address: f.address,
    network: "eip155:4663",
    version: REPUTATION_VERSION,
    score,
    max: 100,
    asOf: f.income.asOf,
    kind: f.kind,
    components,
    flags,
    methodology: `${siteUrl}/methodology#reputation`,
    sources: { income: `${siteUrl}/api/v1/income?address=${f.address}`, loans: f.credit?.checkUrl ?? null },
  };
}
