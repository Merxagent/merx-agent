import { ROBINHOOD } from "@merxagent/sdk/seller";
import { getAddress } from "viem";
import { getRuntime, LOW_GAS_SETTLEMENTS, settlementReady, settlementsLeft } from "@/lib/live/runtime";
import { privateSettleLimiter, settlePrivatePayout, stealthFromExtra } from "@/lib/private-settle";
import { settleListed } from "@/lib/listed-settle";
import { activeListings } from "@/lib/listings";
import { TrialLimiter } from "@/lib/live/trial";
import { claimRefund, releaseRefund } from "@/lib/refunds";
import { json, preflight, readFacilitatorRequest } from "../shared";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const OPTIONS = preflight;

const privateLimits = privateSettleLimiter();
/** Gasless settlements (sales and refunds) per listed wallet per UTC day, and in all. */
const listedLimits = new TrialLimiter(100, 500);

/**
 * Settles payments made to Merx Agent's own payee; sales of agents listed on Merx and refunds a self-funding agent sends
 * back (see lib/listed-settle.ts); and private payouts of sellers using the SDK's privatePayee (a quote that pays a
 * fresh one-time address and carries its announcement). Nothing else is settled here.
 */
export async function POST(request: Request) {
  const parsed = await readFacilitatorRequest(request);
  if (!parsed) return json(400, { success: false, errorReason: "invalid_payment_requirements", transaction: "", network: "" });
  const { facilitator, status, client } = getRuntime();
  const network = parsed.requirements.network;
  if (!status.enabled || !status.payTo) return json(403, { success: false, errorReason: "payee_not_served", transaction: "", network });
  if (parsed.requirements.payTo.toLowerCase() === status.payTo.toLowerCase()) return json(200, await facilitator.settle(parsed.payload, parsed.requirements));

  // Agents listed on Merx: their sales, and refunds from a self-funding agent to the buyer of a recent sale.
  const listed = await settleListed(parsed.payload, parsed.requirements, {
    usdg: ROBINHOOD.usdg.address,
    listedPayees: async () => new Set((await activeListings()).filter((l) => !l.endpoint.includes("/st:eth:")).map((l) => l.payTo.toLowerCase())),
    receipt: async (hash) => {
      const r = await client.getTransactionReceipt({ hash });
      return { status: r.status, blockNumber: r.blockNumber, logs: r.logs };
    },
    blockTime: async (blockNumber) => Number((await client.getBlock({ blockNumber })).timestamp),
    now: Date.now,
    claimRefund,
    releaseRefund,
    // Merx's own sales come first: listed agents are served only while the relayer has gas well above the warning level.
    hasRoom: async () => (settlementsLeft((await settlementReady()).relayerWei) ?? 0) >= LOW_GAS_SETTLEMENTS,
    take: (payee) => listedLimits.take(payee) !== null,
    refundTake: (payee) => listedLimits.refund(payee),
    verify: (p, r) => facilitator.verify(p, r),
    settle: (p, r) => facilitator.settle(p, r),
  });
  if (listed) return json(listed.success ? 200 : 400, listed);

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
