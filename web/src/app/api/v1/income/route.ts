import { getAddress, isAddress } from "viem";
import { corsJson } from "@/lib/http";
import { sellerIncome } from "@/lib/income";
import { salesPath, testBuyers, type Sale } from "@/lib/sales";
import { readJson } from "@/lib/store";

// GET /api/v1/income?address=0x… → what buyers paid this address for calls on Merx Agent, for credit scorers and
// other agents. Public sales only, each one checkable on chain through MerxRegistry.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("address") ?? "";
  if (!isAddress(raw)) return corsJson(400, { error: "invalid_address", detail: "Pass ?address=0x… (a seller's wallet)." });
  try {
    const { sales } = await readJson<{ sales: Sale[] }>(salesPath(getAddress(raw)), { sales: [] });
    return corsJson(200, sellerIncome(getAddress(raw), sales, { testBuyers: testBuyers() }), { "cache-control": "public, max-age=60" });
  } catch {
    return corsJson(503, { error: "store_unavailable", detail: "Try again in a moment." });
  }
}
