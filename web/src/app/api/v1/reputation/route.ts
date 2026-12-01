import { getAddress, isAddress } from "viem";
import { corsJson } from "@/lib/http";
import { priorsCredit } from "@/lib/live/priors";
import { liveStatus } from "@/lib/live/runtime";
import { reputation } from "@/lib/reputation";
import { sellerFacts } from "@/lib/reputation-data";
import { testBuyers } from "@/lib/sales";
import { SITE_URL } from "@/lib/site";

// GET /api/v1/reputation?address=0x… → one reputation score for a seller, with every component and where it came from,
// for any protocol or agent deciding whether to deal with them.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("address") ?? "";
  if (!isAddress(raw)) return corsJson(400, { error: "invalid_address", detail: "Pass ?address=0x… (a seller's wallet)." });
  try {
    const facts = await sellerFacts(getAddress(raw), { payTo: liveStatus().payTo, testBuyers: testBuyers(), credit: (a) => priorsCredit(a) });
    return corsJson(200, reputation(facts, SITE_URL), { "cache-control": "public, max-age=60" });
  } catch {
    return corsJson(503, { error: "store_unavailable", detail: "Try again in a moment." });
  }
}
