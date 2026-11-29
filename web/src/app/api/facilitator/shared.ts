import { CORS_HEADERS, ROBINHOOD, type PaymentPayload, type PaymentRequirements } from "@merxagent/sdk/seller";

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS_HEADERS },
  });

export function preflight() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/** Parses a standard facilitator request: { x402Version, paymentPayload, paymentRequirements }. */
export async function readFacilitatorRequest(
  request: Request,
): Promise<{ payload: PaymentPayload; requirements: PaymentRequirements } | null> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return null;
  }
  const b = body as { paymentPayload?: PaymentPayload; paymentRequirements?: PaymentRequirements } | null;
  const r = b?.paymentRequirements;
  if (!b?.paymentPayload || !r || typeof r !== "object") return null;
  if (r.scheme !== "exact" || r.network !== ROBINHOOD.caip2) return null;
  if (typeof r.asset !== "string" || r.asset.toLowerCase() !== ROBINHOOD.usdg.address.toLowerCase()) return null;
  if (typeof r.amount !== "string" || !/^\d+$/.test(r.amount)) return null;
  if (typeof r.payTo !== "string" || typeof r.maxTimeoutSeconds !== "number") return null;
  return { payload: b.paymentPayload, requirements: r };
}
