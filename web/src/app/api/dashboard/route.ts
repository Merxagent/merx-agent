import { isAddress, getAddress } from "viem";
import { liveStatus } from "@/lib/live/runtime";
import { skillRating } from "@/lib/ratings";
import { sellerDashboard } from "@/lib/sales";

export const dynamic = "force-dynamic";

const headers = { "access-control-allow-origin": "*", "cache-control": "no-store" };

/** GET /api/dashboard?address=0x… → sales, revenue and skill health for one pay-to address. Sales are public on-chain data. */
export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("address") ?? "";
  if (!isAddress(raw)) return Response.json({ error: "address must be a wallet address" }, { status: 400, headers });
  try {
    const dashboard = await sellerDashboard(getAddress(raw), { merxPayTo: liveStatus().payTo, ratings: skillRating });
    return Response.json(dashboard, { headers });
  } catch {
    return Response.json({ error: "store_unavailable" }, { status: 503, headers });
  }
}
