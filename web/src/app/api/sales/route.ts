import { recordSettledSale } from "@/lib/live/record-sale";

export const dynamic = "force-dynamic";

const headers = { "access-control-allow-origin": "*", "cache-control": "no-store" };

export function OPTIONS() {
  return new Response(null, { status: 204, headers: { ...headers, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" } });
}

/**
 * POST { skill, tx } records a sale: `skill` is a Merx Agent skill key or an independent listing id, `tx` the settlement
 * transaction. Anyone may report one; it is counted only when the chain shows the exact price paid to that skill's
 * pay-to address through an x402 (EIP-3009) authorization, and only once.
 */
export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 1_024) return Response.json({ error: "body_too_large" }, { status: 413, headers });
  let body: { skill?: unknown; tx?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400, headers });
  }
  const result = await recordSettledSale(String(body.skill ?? ""), String(body.tx ?? "")).catch(() => ({ ok: false as const, error: "store_unavailable" }));
  if (!result.ok) return Response.json({ error: result.error }, { status: result.error === "store_unavailable" ? 503 : 400, headers });
  return Response.json({ ok: true, recorded: result.added }, { headers });
}
