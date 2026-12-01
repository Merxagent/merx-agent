// Gasless settlement for agents listed on Merx: their sales, and the refunds a self-funding agent sends back when a
// call fails. The Merx relayer pays the gas. A sale is settled only to the pay-to wallet of an active listing. A refund
// is settled only from such a wallet, back to the buyer of a sale that wallet received within the last hour, for no
// more than that sale, and once per sale. Both are capped per wallet per day.

import { decodeEventLog, erc20Abi, getAddress, type Address, type Hex } from "viem";
import type { AnyPaymentPayload } from "../../sdk/src/facilitator.ts";
import { payerOf, type PaymentRequirements, type SettleResponse, type VerifyResponse } from "../../sdk/src/types.ts";

export const REFUND_WINDOW_SECONDS = 3_600;

export interface ListedSettleDeps {
  usdg: Address;
  /** Pay-to wallets of active listings, lowercase. */
  listedPayees(): Promise<Set<string>>;
  receipt(hash: Hex): Promise<{ status: "success" | "reverted"; blockNumber: bigint; logs: { address: string; topics: Hex[]; data: Hex }[] } | null>;
  blockTime(blockNumber: bigint): Promise<number>;
  now(): number;
  /** Marks a sale as refunded; false when it already was. */
  claimRefund(sale: Hex): Promise<boolean>;
  releaseRefund(sale: Hex): Promise<void>;
  /** False when the relayer's gas is kept for Merx's own sales; new listed sales wait, refunds of past sales still go out. */
  hasRoom(): Promise<boolean>;
  take(payee: string): boolean;
  refundTake(payee: string): void;
  verify(payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<VerifyResponse>;
  settle(payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse>;
}

const fail = (requirements: PaymentRequirements, errorReason: string): SettleResponse => ({ success: false, errorReason, transaction: "", network: requirements.network });

/** The sale a refund names, or null when the requirements are not a refund. */
export function refundOf(requirements: PaymentRequirements): Hex | null {
  const v = (requirements.extra as { refundOf?: unknown } | undefined)?.refundOf;
  return typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v) ? (v.toLowerCase() as Hex) : null;
}

/** Settles a listed agent's sale or refund. Null when the request is neither, so the caller can try other rules. */
export async function settleListed(payload: AnyPaymentPayload, requirements: PaymentRequirements, deps: ListedSettleDeps): Promise<SettleResponse | null> {
  const listed = await deps.listedPayees();
  const sale = refundOf(requirements);

  if (!sale) {
    const payee = requirements.payTo.toLowerCase();
    if (!listed.has(payee)) return null;
    if (!(await deps.hasRoom().catch(() => false))) return fail(requirements, "relayer_reserved");
    if (!deps.take(payee)) return fail(requirements, "daily_limit");
    return settleChecked(payload, requirements, deps, () => deps.refundTake(payee));
  }

  // A refund: from a listed wallet, back to whoever paid it in a recent sale.
  const refunder = payerOf(payload)?.toLowerCase();
  if (!refunder || !listed.has(refunder)) return fail(requirements, "refunder_not_listed");
  const r = await deps.receipt(sale).catch(() => null);
  if (!r || r.status !== "success") return fail(requirements, "sale_not_found");
  const age = deps.now() / 1000 - (await deps.blockTime(r.blockNumber));
  if (age > REFUND_WINDOW_SECONDS) return fail(requirements, "sale_too_old_to_refund");
  const buyer = requirements.payTo.toLowerCase();
  const paid = r.logs.reduce((max, log) => {
    if (log.address.toLowerCase() !== deps.usdg.toLowerCase()) return max;
    try {
      const e = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics as [Hex, ...Hex[]] });
      if (e.eventName !== "Transfer" || getAddress(e.args.from).toLowerCase() !== buyer || getAddress(e.args.to).toLowerCase() !== refunder) return max;
      return e.args.value > max ? e.args.value : max;
    } catch {
      return max;
    }
  }, BigInt(0));
  if (paid === BigInt(0)) return fail(requirements, "sale_does_not_match_refund");
  if (BigInt(requirements.amount) > paid) return fail(requirements, "refund_exceeds_sale");
  if (!(await deps.claimRefund(sale))) return fail(requirements, "already_refunded");
  if (!deps.take(refunder)) {
    await deps.releaseRefund(sale);
    return fail(requirements, "daily_limit");
  }
  return settleChecked(payload, requirements, deps, async () => {
    deps.refundTake(refunder);
    await deps.releaseRefund(sale);
  });
}

async function settleChecked(payload: AnyPaymentPayload, requirements: PaymentRequirements, deps: ListedSettleDeps, undo: () => void | Promise<void>): Promise<SettleResponse> {
  const v = await deps.verify(payload, requirements).catch(() => null);
  if (!v?.isValid) {
    await undo();
    return fail(requirements, v?.invalidReason ?? "invalid_payload");
  }
  const s = await deps.settle(payload, requirements).catch(() => fail(requirements, "unexpected_settle_error"));
  if (!s.success) await undo();
  return s;
}
