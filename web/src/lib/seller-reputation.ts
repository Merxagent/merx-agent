// A seller's reputation as /api/v1/reputation and the remote MCP server serve it, from the live market's records.

import type { Address } from "viem";
import { priorsCredit } from "./live/priors.ts";
import { liveStatus } from "./live/runtime.ts";
import { reputation, type Reputation } from "./reputation.ts";
import { sellerFacts } from "./reputation-data.ts";
import { testBuyers } from "./sales.ts";
import { SITE_URL } from "./site.ts";

export async function sellerReputation(address: Address): Promise<Reputation> {
  const facts = await sellerFacts(address, { payTo: liveStatus().payTo, testBuyers: testBuyers(), credit: (a) => priorsCredit(a) });
  return reputation(facts, SITE_URL);
}
