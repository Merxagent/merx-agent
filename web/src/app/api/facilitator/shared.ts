import { CORS_HEADERS, ROBINHOOD, type PaymentPayload, type PaymentRequirements } from "@merxagent/sdk/seller";

export { corsJson as json } from "@/lib/http";

/** 0.001 USDG, the cheapest price in the catalog, in base units. */
export const MIN_SETTLE_UNITS = BigInt(1_000);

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
  // Settling costs the relayer gas, so dust payments below the cheapest skill price are refused.
  if (BigInt(r.amount) < MIN_SETTLE_UNITS) return null;
  if (typeof r.payTo !== "string" || typeof r.maxTimeoutSeconds !== "number") return null;
  return { payload: b.paymentPayload, requirements: r };
}
