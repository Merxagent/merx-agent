import { loadRecent } from "@/lib/sales";

export const dynamic = "force-dynamic";

/** GET /api/activity?limit=20 → the latest verified paid calls across Merx Agent, newest first. */
export async function GET(request: Request) {
  const raw = Number(new URL(request.url).searchParams.get("limit") ?? 20);
  const limit = Number.isInteger(raw) && raw >= 1 && raw <= 50 ? raw : 20;
  try {
    const sales = await loadRecent(limit);
    return Response.json({ sales }, { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=0, s-maxage=10" } });
  } catch {
    return Response.json({ error: "store_unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
