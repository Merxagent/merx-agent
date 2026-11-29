import { after } from "next/server";
import { agentById } from "@/lib/data";
import { recordSettledSale } from "@/lib/live/record-sale";
import { getRuntime, liveStatus } from "@/lib/live/runtime";
import { ratingSummary, saveRating, verifyRating, type RatingInput } from "@/lib/ratings";

export const dynamic = "force-dynamic";

const headers = { "access-control-allow-origin": "*", "cache-control": "no-store" };

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...headers, "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-allow-headers": "content-type" } });
}

/** GET /api/ratings?agent=warden → count, average and the latest ratings. */
export async function GET(request: Request) {
  const agent = new URL(request.url).searchParams.get("agent") ?? "";
  if (!agentById[agent]) return Response.json({ error: "unknown_agent" }, { status: 404, headers });
  return Response.json(await ratingSummary(agent), { headers });
}

/**
 * POST a rating for a call you paid for: { skill, tx, score, comment?, signature }.
 * The signature is an EIP-191 signature of the rating text by the wallet that paid in `tx`.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 4_096) return Response.json({ error: "body_too_large" }, { status: 413, headers });
  let input: RatingInput;
  try {
    input = JSON.parse(raw);
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400, headers });
  }
  const verified = await verifyRating(input, liveStatus().payTo, getRuntime().client);
  if (!verified.ok) return Response.json({ error: verified.error }, { status: 400, headers });
  const saved = await saveRating(verified.rating).catch(() => ({ ok: false as const, error: "store_unavailable" }));
  if (!saved.ok) return Response.json({ error: saved.error }, { status: saved.error === "already_rated" ? 409 : 503, headers });
  // A rated call is a verified sale; make sure the ledger has it.
  after(() => recordSettledSale(verified.rating.skill, verified.rating.tx).catch(() => undefined));
  return Response.json({ ok: true, rating: verified.rating }, { headers });
}
