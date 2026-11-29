import { ROBINHOOD } from "@merxagent/sdk/seller";
import { getAddress } from "viem";
import { getRuntime } from "@/lib/live/runtime";
import { privateSettleLimiter, settlePrivatePayout, stealthFromExtra } from "@/lib/private-settle";
import { json, preflight, readFacilitatorRequest } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const OPTIONS = preflight;

const privateLimits = privateSettleLimiter();

/**
 * Settles payments made to Merx Agent's own payee, and private payouts of sellers using the SDK's privatePayee (a quote
 * that pays a fresh one-time address and carries its announcement). Nothing else is settled here.
 */
export async function POST(request: Request) {
  const parsed = await readFacilitatorRequest(request);
  if (!parsed) return json(400, { success: false, errorReason: "invalid_payment_requirements", transaction: "", network: "" });
  const { facilitator, status, client } = getRuntime();
  const network = parsed.requirements.network;
  if (!status.enabled || !status.payTo) return json(403, { success: false, errorReason: "payee_not_served", transaction: "", network });
  if (parsed.requirements.payTo.toLowerCase() === status.payTo.toLowerCase()) return json(200, await facilitator.settle(parsed.payload, parsed.requirements));

  if (!stealthFromExtra(parsed.requirements.extra)) return json(403, { success: false, errorReason: "payee_not_served", transaction: "", network });
  const result = await settlePrivatePayout(parsed.payload, parsed.requirements, {
    isFresh: async (address) => {
      const [code, sent] = await Promise.all([client.getCode({ address: getAddress(address) }), client.getTransactionCount({ address: getAddress(address) })]);
      return (!code || code === "0x") && sent === 0;
    },
    verify: (p, r) => facilitator.verify(p, r),
    settle: (p, r) => facilitator.settle(p, r),
    limiter: privateLimits,
    decimals: ROBINHOOD.usdg.decimals,
  });
  return json(result.success ? 200 : 400, result);
}
