import { getRuntime } from "@/lib/live/runtime";

// One RPC read every few seconds, shared by every visitor through the CDN cache.
// Rendered on request (never at build time); only successful reads are cached.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const block = await getRuntime().client.getBlock({ blockTag: "latest" });
    return Response.json(
      {
        source: "chain-rpc",
        chainId: 4663,
        number: Number(block.number),
        timestamp: Number(block.timestamp),
        baseFeeGwei: Number(block.baseFeePerGas ?? BigInt(0)) / 1e9,
        txCount: block.transactions.length,
        servedAt: Math.floor(Date.now() / 1000),
      },
      { headers: { "access-control-allow-origin": "*", "cache-control": "public, s-maxage=4, stale-while-revalidate=20" } },
    );
  } catch {
    return Response.json(
      { error: "rpc_unavailable" },
      { status: 503, headers: { "access-control-allow-origin": "*", "cache-control": "no-store" } },
    );
  }
}
