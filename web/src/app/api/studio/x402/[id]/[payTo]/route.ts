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
import { DailyCounter, sellerTierOf } from "@/lib/holders";
import { MERX_SPLITTER } from "@/lib/contracts";
import { asTier } from "@/lib/live/skills";
import { hostedFeeUnits, MIN_SELLER_MARGIN, SELLER_TIERS } from "@/lib/merx-terms";
import { SplitFacilitator } from "@/lib/splitter";
import { TrialLimiter } from "@/lib/live/trial";
import { announce, metaFromPath, metaKey, privateQuote, privateSalesEnabled, type PrivateQuote } from "@/lib/private-sales";
import { SITE_URL } from "@/lib/site";
import { runStudio, stepCost } from "@/lib/studio";
import { loadStudioAgent, STUDIO_SKILLS, studioPaidRunner } from "@/lib/studio-server";
import { markPrivateCall, markResponsePrivate, privateContext, wantsPrivate } from "@/lib/buyer-privacy";
import { corsJson } from "@/lib/http";

// A Studio agent as a paid endpoint, hosted by Merx Agent. The buyer pays the agent's price to MerxSplitter, which in
// the same transaction pays the seller the price minus the skills cost and pays the Merx treasury the skills cost
// (less the seller's MERX tier discount). The seller is a wallet address, or a stealth meta-address for private
// sales, where the seller's share goes to a fresh one-time address only the seller can find.

export const dynamic = "force-dynamic";
export const maxDuration = 120;
const MAX_INPUT = 20_000;

// Hosted calls are capped per day per seller (by MERX tier) and per buyer wallet. A seller paying their own agent
// is refused; from any other wallet it costs them the skills like any buyer.
const perSeller = new DailyCounter();
const perBuyer = new TrialLimiter(500, 20_000);

/** The lowest price Merx hosts an agent at: its skills cost plus a minimum margin for the seller. */
const floorPrice = (skillsCost: number) => Math.round((skillsCost + MIN_SELLER_MARGIN) * 1_000_000) / 1_000_000;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

type Seller = { kind: "wallet"; address: `0x${string}`; key: string; path: string } | { kind: "private"; meta: NonNullable<ReturnType<typeof metaFromPath>>; key: string; path: string };

async function resolve(ctx: RouteContext<"/api/studio/x402/[id]/[payTo]">) {
  const { id, payTo } = await ctx.params;
  let seller: Seller | null = null;
  if (isAddress(payTo)) {
    const address = getAddress(payTo);
    seller = { kind: "wallet", address, key: address.toLowerCase(), path: address };
  } else {
    const meta = metaFromPath(payTo);
    if (meta) seller = { kind: "private", meta, key: metaKey(meta), path: `st:eth:${metaKey(meta)}` };
  }
  if (!seller) return { error: corsJson(404, { error: "unknown_seller", detail: "The last part of the URL must be the seller's 0x address or stealth meta-address." }) };
  if (seller.kind === "private" && !privateSalesEnabled()) return { error: corsJson(503, { error: "private_sales_unavailable", detail: "Private sales are not available right now. Nothing was charged." }) };
  const agent = await loadStudioAgent(id);
  if (!agent) return { error: corsJson(404, { error: "unknown_agent", detail: "No saved Studio agent with that id." }) };
  return { agent, seller };
}

/** Describes the endpoint. Paying for a call requires POST. */
export async function GET(_request: Request, ctx: RouteContext<"/api/studio/x402/[id]/[payTo]">) {
  const r = await resolve(ctx);
  if ("error" in r) return r.error;
  const { agent, seller } = r;
  const skillsCost = stepCost(agent, STUDIO_SKILLS);
  return corsJson(200, {
    agent: agent.name,
    description: agent.description,
    builtWith: `${SITE_URL}/studio/${agent.id}`,
    method: "POST",
    price: { amount: agent.price, token: "USDG", unit: "call" },
    payTo: MERX_SPLITTER,
    split: {
      contract: "MerxSplitter",
      seller: seller.kind === "wallet" ? seller.address : "a new one-time address for every call",
      skillsCost,
      sellerReceives: Math.round((Number(agent.price) - skillsCost) * 1_000_000) / 1_000_000,
    },
    private: seller.kind === "private",
    network: ROBINHOOD.caip2,
    protocol: "x402 v2 (exact, EIP-3009)",
    input: Object.fromEntries(agent.inputs.map((f) => [f, "string"])),
    output: { result: "the last skill's output, or why a rule stopped the run", outcome: "done | stopped", steps: "{ step, status }[]" },
    live: liveStatus().enabled,
  });
}

export async function POST(request: Request, ctx: RouteContext<"/api/studio/x402/[id]/[payTo]">) {
  const r = await resolve(ctx);
  if ("error" in r) return r.error;
  const { agent, seller } = r;
  const skillsCost = stepCost(agent, STUDIO_SKILLS);
  const floor = floorPrice(skillsCost);
  if (Number(agent.price) < floor) {
    return corsJson(409, {
      error: "price_below_cost",
      detail: `This agent must cost at least ${floor} USDG: its skills cost ${skillsCost} and the seller keeps at least ${MIN_SELLER_MARGIN}. Save a copy with a higher price.`,
    });
  }
  const payment = tryDecodeHeader<PaymentPayload>(request.headers.get(HEADER_PAYMENT_SIGNATURE));
  const payer = payment?.payload?.authorization?.from?.toLowerCase();
  if (payer && seller.kind === "wallet" && payer === seller.key) {
    return corsJson(403, { error: "self_payment", detail: "A seller cannot pay their own agent. Test it for free in Merx Studio. Nothing was charged." });
  }
  const runtime = getRuntime();
  const relayer = runtime.relayer;
  if (!runtime.status.enabled || !relayer) return corsJson(503, { error: "payments_not_configured", detail: "Payments are temporarily unavailable. Nothing was charged." });
  if (!(await settlementReady()).ready) return corsJson(503, { error: "settlement_unavailable", detail: "Settlement is temporarily unavailable. Nothing was charged; try again shortly." });
  const endpoint = `${SITE_URL}/api/studio/x402/${agent.id}/${seller.path}`;
  // The seller's tier comes from the MERX held by the wallet that owns the agent: the pay-to wallet, or for a private
  // sale the wallet that signed its listing. Before the token launches every seller is on the standard tier.
  const owner = seller.kind === "wallet" ? seller.address : ((await activeListings().catch(() => [])).find((l) => l.endpoint === endpoint)?.payTo ?? null);
  const tier = owner ? await sellerTierOf(owner) : SELLER_TIERS[0];
  if (payer) {
    if (perSeller.take(seller.key, tier.hostedPerDay) === null || perBuyer.take(payer) === null) {
      return corsJson(429, { error: "daily_limit", detail: "This hosted agent has reached today's call limit. Nothing was charged; try again tomorrow." });
    }
  }
  // The buyer pays for the skills, so hosted calls use the same AI budget as any paid call, live X search included.
  // In a buyer's private mode the steps run without AI models or third-party lookups.
  const isPrivate = wantsPrivate(request);
  const run = studioPaidRunner(() => (isPrivate ? privateContext(runtime.context) : asTier(runtime.context, "paid")));
  // A private quote's address is recomputed from the nonce the buyer echoes back, so quote and payment agree.
  const stealth: PrivateQuote | null = seller.kind === "private" ? privateQuote(seller.meta, (payment?.accepted?.extra?.stealth as { nonce?: unknown } | undefined)?.nonce) : null;
  const recipient = stealth ? stealth.stealthAddress : (seller as Extract<Seller, { kind: "wallet" }>).address;
  const priceUnits = BigInt(Math.round(Number(agent.price) * 1_000_000));
  const marginUnits = BigInt(Math.round(MIN_SELLER_MARGIN * 1_000_000));
  // The skills cost, capped so the seller always keeps the minimum margin.
  const skillsFee = hostedFeeUnits(skillsCost, tier);
  const fee = skillsFee < priceUnits - marginUnits ? skillsFee : priceUnits - marginUnits;
  const response = await handlePaidRequest(request, {
    price: agent.price,
    payTo: MERX_SPLITTER,
    extra: {
      split: { contract: "MerxSplitter", sellerAmount: (priceUnits - fee).toString(), fee: fee.toString() },
      ...(stealth ? { stealth: { scheme: 1, nonce: stealth.nonce, ephemeralPublicKey: stealth.ephemeralPublicKey, viewTag: stealth.viewTag } } : {}),
    },
    network: ROBINHOOD,
    resource: { url: endpoint, description: agent.description || agent.name, mimeType: "application/json" },
    facilitator: new SplitFacilitator({ base: runtime.facilitator, client: runtime.client, relayer, seller: recipient, fee }),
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
      // The payment's address is announced before the skills run and before settlement (see announce()).
      if (stealth) await announce(stealth);
      const result = await runStudio(agent, input as Record<string, string>, STUDIO_SKILLS, run);
      if (result.outcome === "failed") throw new Error("A step failed");
      return { result: result.output, outcome: result.outcome, steps: result.log.map((l) => ({ step: l.label, status: l.status })) };
    },
  });
  // A sale of a Studio agent that is listed on the market counts toward that listing's numbers, like any other sale.
  const settlement = response.ok ? tryDecodeHeader<SettleResponse>(response.headers.get(HEADER_PAYMENT_RESPONSE)) : null;
  if (payer && !settlement?.transaction) {
    perSeller.refund(seller.key);
    perBuyer.refund(payer);
  }
  if (stealth && settlement?.transaction) {
    // Private sales are announced for the seller to find, and never added to the public sales board.
    after(() => announce(stealth, settlement.transaction, Date.now(), agent.price).catch(() => undefined));
  } else if (settlement?.transaction && isPrivate) {
    await markPrivateCall(settlement.transaction).catch(() => undefined);
  } else if (settlement?.transaction) {
    after(async () => {
      const listing = (await activeListings().catch(() => [])).find((l) => l.endpoint === endpoint);
      if (listing) await recordSettledSale(listing.id, settlement.transaction).catch(() => undefined);
    });
  }
  return isPrivate ? markResponsePrivate(response) : response;
}
