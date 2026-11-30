import { CORS_HEADERS, handlePaidRequest, HEADER_PAYMENT_RESPONSE, ROBINHOOD, tryDecodeHeader, type SettleResponse } from "@merxagent/sdk/seller";
import { after } from "next/server";
import { skillByKey } from "@/lib/data";
import { getRuntime, liveStatus, settlementReady } from "@/lib/live/runtime";
import { recordSettledSale } from "@/lib/live/record-sale";
import { LIVE_SKILLS } from "@/lib/live/skills";
import { SITE_URL } from "@/lib/site";
import { markPrivateCall, markResponsePrivate, privateContext, wantsPrivate } from "@/lib/buyer-privacy";
import { corsJson } from "@/lib/http";
import { merxToken } from "@/lib/holders";
import { merxRequirement } from "@/lib/merx-pay";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

/** Describes the endpoint. Paying for a call requires POST. */
export async function GET(_request: Request, ctx: RouteContext<"/api/x402/[agent]/[skill]">) {
  const { agent, skill } = await ctx.params;
  const key = `${agent}/${skill}`;
  const live = LIVE_SKILLS[key];
  const listing = skillByKey[key];
  if (!live || !listing) return corsJson(404, { error: "unknown_skill" });
  return corsJson(200, {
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
  if (!live) return corsJson(404, { error: "unknown_skill" });
  const isPrivate = wantsPrivate(request);
  if (isPrivate && live.needsAi) {
    return corsJson(400, { error: "private_mode_unavailable", detail: "This skill is answered by an AI model, so it cannot run in private mode. Nothing was charged." });
  }
  const runtime = getRuntime();
  if (!runtime.status.enabled || !runtime.status.payTo) {
    return corsJson(503, { error: "payments_not_configured", detail: "Payments for this skill are temporarily unavailable. Nothing was charged." });
  }
  if (!(await settlementReady()).ready) {
    return corsJson(503, { error: "settlement_unavailable", detail: "Settlement is temporarily unavailable. Nothing was charged; try again shortly." });
  }
  const response = await handlePaidRequest(request, {
    price: live.price,
    payTo: runtime.status.payTo,
    network: ROBINHOOD,
    resource: { url: `${SITE_URL}/api/x402/${key}`, description: live.description, mimeType: "application/json" },
    facilitator: runtime.facilitator,
    validate: (input) => live.validate(input),
    // The same call in $MERX at a discount, through Permit2, whenever the token's price can be read.
    alternatives: async (_input, payment) => {
      const token = merxToken();
      if (!token || process.env.MERX_PAY?.trim().toLowerCase() === "off") return [];
      const option = await merxRequirement({ skill: key, usdg: live.price, payTo: runtime.status.payTo!, token, network: ROBINHOOD.caip2, client: runtime.client, payload: payment });
      return option ? [option] : [];
    },
    handler: (input) => live.run(input as never, isPrivate ? privateContext(runtime.context) : runtime.context),
  });
  const settlement = response.ok ? tryDecodeHeader<SettleResponse>(response.headers.get(HEADER_PAYMENT_RESPONSE)) : null;
  if (isPrivate) {
    // Remembered before the answer leaves, so nobody can report this payment as a public sale afterwards.
    if (settlement?.transaction) await markPrivateCall(settlement.transaction).catch(() => undefined);
    return markResponsePrivate(response);
  }
  // Add the sale to the seller dashboard once the response is on its way.
  if (settlement?.transaction) after(() => recordSettledSale(key, settlement.transaction).catch(() => undefined));
  return response;
}
