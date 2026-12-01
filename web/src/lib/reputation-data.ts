// Gathers the facts behind a seller's reputation score from what Merx already keeps: the sales ledger, the uptime
// history of house skills and of independent listings, verified ratings, and the Priors loan record.

import { getAddress, type Address } from "viem";
import { agents, listedSkills } from "./data.ts";
import { combinedUptime, EMPTY_SUMMARY, HEALTH_DOC, type HealthSummary } from "./health.ts";
import { sellerIncome } from "./income.ts";
import { LISTING_HEALTH_DOC, LISTINGS_DOC, type Listing } from "./listings.ts";
import type { CreditRecord } from "./live/priors.ts";
import { ratingsPath, type Rating } from "./ratings.ts";
import type { ReputationFacts } from "./reputation.ts";
import { salesPath, type Sale } from "./sales.ts";
import { readJson } from "./store.ts";

export interface FactDeps {
  /** The treasury: Merx's own house skills are paid to it. */
  payTo: Address | null;
  testBuyers: Set<string>;
  /** The Priors record, or null when Priors could not be read. */
  credit(address: Address): Promise<CreditRecord | null>;
  now?: number;
}

export async function sellerFacts(raw: Address, deps: FactDeps): Promise<ReputationFacts> {
  const address = getAddress(raw);
  const isMerx = !!deps.payTo && getAddress(deps.payTo) === address;
  const [{ sales }, credit] = await Promise.all([readJson<{ sales: Sale[] }>(salesPath(address), { sales: [] }), deps.credit(address).catch(() => null)]);
  const income = sellerIncome(address, sales, { testBuyers: deps.testBuyers, now: deps.now });

  let uptime: ReputationFacts["uptime"];
  let ratings = { count: 0, sum: 0 };
  let kind: ReputationFacts["kind"];
  if (isMerx) {
    kind = "merx";
    const keys = listedSkills.map((s) => s.key);
    uptime = { ...combinedUptime(await readJson<HealthSummary>(HEALTH_DOC, EMPTY_SUMMARY), keys), endpoints: keys.length };
    const docs = await Promise.all(agents.map((a) => readJson<{ ratings: Rating[] }>(ratingsPath(a.id), { ratings: [] })));
    const all = docs.flatMap((d) => d.ratings);
    ratings = { count: all.length, sum: all.reduce((t, r) => t + r.score, 0) };
  } else {
    const { listings } = await readJson<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] });
    const own = listings.filter((l) => getAddress(l.payTo) === address).map((l) => l.id);
    kind = own.length || sales.length ? "independent" : "unknown";
    uptime = { ...combinedUptime(await readJson<HealthSummary>(LISTING_HEALTH_DOC, EMPTY_SUMMARY), own), endpoints: own.length };
  }
  return { address, kind, income, uptime, ratings, credit: credit ?? undefined };
}
