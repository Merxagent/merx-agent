import {
  CORS_HEADERS,
  handlePaidRequest,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  ROBINHOOD,
  tryDecodeHeader,
  type PaymentPayload,
  type SettleResponse,
} from "@merxagent/sdk/seller";
import { after } from "next/server";
import { getAddress, isAddress } from "viem";
import { activeListings } from "@/lib/listings";
import { recordSettledSale } from "@/lib/live/record-sale";
import { getRuntime, liveStatus, settlementReady } from "@/lib/live/runtime";
import { asTrial } from "@/lib/live/skills";
import { TrialLimiter } from "@/lib/live/trial";
import { SITE_URL } from "@/lib/site";
import { runStudio, stepCost } from "@/lib/studio";
import { loadStudioAgent, STUDIO_SKILLS, studioPaidRunner } from "@/lib/studio-server";
import { corsJson } from "@/lib/http";

// A Studio agent as a paid endpoint, hosted by Merx Agent. Buyers pay the agent's price straight to the seller wallet
// in the path; the steps run on the market's own skills. Anyone can sell a saved Studio agent this way: the listing
// must be signed by the wallet that gets paid, so a seller can only ever list their own address.

export const dynamic = "force-dynamic";
export const maxDuration = 120;
const MAX_INPUT = 20_000;

// Merx pays the relayer gas and the skills behind every hosted call, so hosted calls are capped per day: per seller
// wallet and per buyer wallet. A seller paying their own agent moves no money and is refused outright.
const perSeller = new TrialLimiter(500, 5_000);
const perBuyer = new TrialLimiter(100, 5_000);
const MIN_PRICE = 0.001;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

async function resolve(ctx: RouteContext<"/api/studio/x402/[id]/[payTo]">) {
  const { id, payTo } = await ctx.params;
  if (!isAddress(payTo)) return { error: corsJson(404, { error: "unknown_seller", detail: "The last part of the URL must be the seller's 0x address." }) };
  const agent = await loadStudioAgent(id);
  if (!agent) return { error: corsJson(404, { error: "unknown_agent", detail: "No saved Studio agent with that id." }) };
  return { agent, payTo: getAddress(payTo) };
}

/** Describes the endpoint. Paying for a call requires POST. */
export async function GET(_request: Request, ctx: RouteContext<"/api/studio/x402/[id]/[payTo]">) {
  const r = await resolve(ctx);
  if ("error" in r) return r.error;
  const { agent, payTo } = r;
  return corsJson(200, {
    agent: agent.name,
    description: agent.description,
    builtWith: `${SITE_URL}/studio/${agent.id}`,
    method: "POST",
    price: { amount: agent.price, token: "USDG", unit: "call" },
    payTo,
    network: ROBINHOOD.caip2,
    protocol: "x402 v2 (exact, EIP-3009)",
    input: Object.fromEntries(agent.inputs.map((f) => [f, "string"])),
    output: { result: "the last skill's output, or why a rule stopped the run", outcome: "done | stopped", steps: "{ step, status }[]" },
    skillsCost: stepCost(agent, STUDIO_SKILLS),
    live: liveStatus().enabled,
  });
}

export async function POST(request: Request, ctx: RouteContext<"/api/studio/x402/[id]/[payTo]">) {
  const r = await resolve(ctx);
  if ("error" in r) return r.error;
  const { agent, payTo } = r;
  const floor = Math.max(MIN_PRICE, stepCost(agent, STUDIO_SKILLS));
  if (Number(agent.price) < floor) {
    return corsJson(409, { error: "price_below_cost", detail: `This agent's price is below the ${floor} USDG its skills cost, so Merx does not host it. Save a copy with a higher price.` });
  }
  const payer = tryDecodeHeader<PaymentPayload>(request.headers.get(HEADER_PAYMENT_SIGNATURE))?.payload?.authorization?.from?.toLowerCase();
  if (payer && payer === payTo.toLowerCase()) {
    return corsJson(403, { error: "self_payment", detail: "A seller cannot pay their own agent. Test it for free in Merx Studio. Nothing was charged." });
  }
  const runtime = getRuntime();
  if (!runtime.status.enabled) return corsJson(503, { error: "payments_not_configured", detail: "Payments are temporarily unavailable. Nothing was charged." });
  if (!(await settlementReady()).ready) return corsJson(503, { error: "settlement_unavailable", detail: "Settlement is temporarily unavailable. Nothing was charged; try again shortly." });
  if (payer) {
    if (perSeller.take(payTo.toLowerCase()) === null || perBuyer.take(payer) === null) {
      return corsJson(429, { error: "daily_limit", detail: "This hosted agent has reached today's call limit. Nothing was charged; try again tomorrow." });
    }
  }
  // Hosted calls draw on the AI budget Merx funds for free use, not on the budget paid house calls rely on.
  const run = studioPaidRunner(() => asTrial(runtime.context));
  const endpoint = `${SITE_URL}/api/studio/x402/${agent.id}/${payTo}`;
  const response = await handlePaidRequest(request, {
    price: agent.price,
    payTo,
    network: ROBINHOOD,
    resource: { url: endpoint, description: agent.description || agent.name, mimeType: "application/json" },
    facilitator: runtime.facilitator,
    validate: (input) => {
      const o = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
      const value: Record<string, string> = {};
      for (const f of agent.inputs) {
        const v = o[f];
        if (typeof v !== "string" || !v.trim()) return { ok: false, error: `${f} is required` };
        if (v.length > MAX_INPUT) return { ok: false, error: `${f} must be at most ${MAX_INPUT} characters` };
        value[f] = v;
      }
      return { ok: true, value };
    },
    // Runs before settlement. A failed step throws, so the buyer is not charged; a rule that stops the run is a
    // real answer and is paid for.
    handler: async (input) => {
      const result = await runStudio(agent, input as Record<string, string>, STUDIO_SKILLS, run);
      if (result.outcome === "failed") throw new Error("A step failed");
      return { result: result.output, outcome: result.outcome, steps: result.log.map((l) => ({ step: l.label, status: l.status })) };
    },
  });
  // A sale of a Studio agent that is listed on the market counts toward that listing's numbers, like any other sale.
  const settlement = response.ok ? tryDecodeHeader<SettleResponse>(response.headers.get(HEADER_PAYMENT_RESPONSE)) : null;
  if (payer && !settlement?.transaction) {
    perSeller.refund(payTo.toLowerCase());
    perBuyer.refund(payer);
  }
  if (settlement?.transaction) {
    after(async () => {
      const listing = (await activeListings().catch(() => [])).find((l) => l.endpoint === endpoint);
      if (listing) await recordSettledSale(listing.id, settlement.transaction).catch(() => undefined);
    });
  }
  return response;
}
