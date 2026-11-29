import { CORS_HEADERS, handlePaidRequest, HEADER_PAYMENT_RESPONSE, ROBINHOOD, tryDecodeHeader, type SettleResponse } from "@merx/sdk/seller";
import { after } from "next/server";
import { getAddress, isAddress } from "viem";
import { activeListings } from "@/lib/listings";
import { recordSettledSale } from "@/lib/live/record-sale";
import { getRuntime, liveStatus, settlementReady } from "@/lib/live/runtime";
import { SITE_URL } from "@/lib/site";
import { runStudio, stepCost } from "@/lib/studio";
import { loadStudioAgent, STUDIO_SKILLS, studioPaidRunner } from "@/lib/studio-server";

// A Studio agent as a paid endpoint, hosted by Merx Agent. Buyers pay the agent's price straight to the seller wallet
// in the path; the steps run on the market's own skills. Anyone can sell a saved Studio agent this way: the listing
// must be signed by the wallet that gets paid, so a seller can only ever list their own address.

export const dynamic = "force-dynamic";
export const maxDuration = 120;
const MAX_INPUT = 20_000;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS_HEADERS },
  });

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

async function resolve(ctx: RouteContext<"/api/studio/x402/[id]/[payTo]">) {
  const { id, payTo } = await ctx.params;
  if (!isAddress(payTo)) return { error: json(404, { error: "unknown_seller", detail: "The last part of the URL must be the seller's 0x address." }) };
  const agent = await loadStudioAgent(id);
  if (!agent) return { error: json(404, { error: "unknown_agent", detail: "No saved Studio agent with that id." }) };
  return { agent, payTo: getAddress(payTo) };
}

/** Describes the endpoint. Paying for a call requires POST. */
export async function GET(_request: Request, ctx: RouteContext<"/api/studio/x402/[id]/[payTo]">) {
  const r = await resolve(ctx);
  if ("error" in r) return r.error;
  const { agent, payTo } = r;
  return json(200, {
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
  const runtime = getRuntime();
  if (!runtime.status.enabled) return json(503, { error: "payments_not_configured", detail: "Payments are temporarily unavailable. Nothing was charged." });
  if (!(await settlementReady()).ready) return json(503, { error: "settlement_unavailable", detail: "Settlement is temporarily unavailable. Nothing was charged; try again shortly." });
  const run = studioPaidRunner(() => runtime.context);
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
  if (settlement?.transaction) {
    after(async () => {
      const listing = (await activeListings().catch(() => [])).find((l) => l.endpoint === endpoint);
      if (listing) await recordSettledSale(listing.id, settlement.transaction).catch(() => undefined);
    });
  }
  return response;
}
