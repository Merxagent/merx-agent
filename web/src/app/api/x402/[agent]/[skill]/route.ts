import { CORS_HEADERS, handlePaidRequest, HEADER_PAYMENT_RESPONSE, ROBINHOOD, tryDecodeHeader, type SettleResponse } from "@merx/sdk/seller";
import { after } from "next/server";
import { skillByKey } from "@/lib/data";
import { getRuntime, liveStatus, settlementReady } from "@/lib/live/runtime";
import { recordSettledSale } from "@/lib/live/record-sale";
import { LIVE_SKILLS } from "@/lib/live/skills";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS_HEADERS },
  });

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/** Describes the endpoint. Paying for a call requires POST. */
export async function GET(_request: Request, ctx: RouteContext<"/api/x402/[agent]/[skill]">) {
  const { agent, skill } = await ctx.params;
  const key = `${agent}/${skill}`;
  const live = LIVE_SKILLS[key];
  const listing = skillByKey[key];
  if (!live || !listing) return json(404, { error: "unknown_skill" });
  return json(200, {
    skill: key,
    name: listing.name,
    description: live.description,
    method: "POST",
    price: { amount: live.price, token: "USDG", unit: listing.unit },
    network: ROBINHOOD.caip2,
    protocol: "x402 v2 (exact, EIP-3009)",
    input: listing.input,
    output: listing.output,
    live: liveStatus().enabled,
  });
}

export async function POST(request: Request, ctx: RouteContext<"/api/x402/[agent]/[skill]">) {
  const { agent, skill } = await ctx.params;
  const key = `${agent}/${skill}`;
  const live = LIVE_SKILLS[key];
  if (!live) return json(404, { error: "unknown_skill" });
  const runtime = getRuntime();
  if (!runtime.status.enabled || !runtime.status.payTo) {
    return json(503, { error: "payments_not_configured", detail: "Payments for this skill are temporarily unavailable. Nothing was charged." });
  }
  if (!(await settlementReady()).ready) {
    return json(503, { error: "settlement_unavailable", detail: "Settlement is temporarily unavailable. Nothing was charged; try again shortly." });
  }
  const response = await handlePaidRequest(request, {
    price: live.price,
    payTo: runtime.status.payTo,
    network: ROBINHOOD,
    resource: { url: `${SITE_URL}/api/x402/${key}`, description: live.description, mimeType: "application/json" },
    facilitator: runtime.facilitator,
    validate: (input) => live.validate(input),
    handler: (input) => live.run(input as never, runtime.context),
  });
  // Add the sale to the seller dashboard once the response is on its way.
  const settlement = response.ok ? tryDecodeHeader<SettleResponse>(response.headers.get(HEADER_PAYMENT_RESPONSE)) : null;
  if (settlement?.transaction) after(() => recordSettledSale(key, settlement.transaction).catch(() => undefined));
  return response;
}
