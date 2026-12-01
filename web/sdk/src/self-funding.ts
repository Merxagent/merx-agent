// Self-funding agents: an agent whose wallet is its own payee earns from every call it sells and pays for the skills it
// uses out of those earnings, with no one topping it up. The buyer's payment settles first, so the money is in the
// agent's wallet before it buys anything; if the call then fails, the agent refunds the buyer from that wallet.
//
// The refund is an ordinary USDG authorization the agent signs, settled by the same facilitator, so the agent needs no
// ETH. Through Merx's facilitator (https://merxagent.com/api/facilitator) both sales and refunds of a listed agent are
// settled without gas; a refund names the sale it returns, which the facilitator checks on chain.

import { formatUnits, getAddress, parseAbi, type PublicClient } from "viem";
import { createPaymentPayload, type TypedDataSigner } from "./eip3009.ts";
import type { Facilitator } from "./facilitator.ts";
import type { Network } from "./networks.ts";
import type { Address, PaymentRequirements } from "./types.ts";

export interface SelfFunding {
  /** The agent's wallet: it is the payee, and it signs refunds. */
  signer: TypedDataSigner;
  /** The agent's USDG balance right now, in base units. A refund never asks for more than this. */
  balance(): Promise<bigint>;
}

export interface Refund {
  /** USDG sent back, as a decimal string; "0" when no refund could be made. */
  amount: string;
  transaction: string | null;
  /** Why the refund was smaller than the payment, or why it failed. */
  note: string | null;
}

const BALANCE_ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);

/** A balance reader for `SelfFunding.balance`, from any viem public client. */
export const usdgBalance = (client: Pick<PublicClient, "readContract">, address: Address, network: Network) => () =>
  client.readContract({ address: network.usdg.address, abi: BALANCE_ABI, functionName: "balanceOf", args: [address] }) as Promise<bigint>;

/** The quote a refund is settled against: the buyer as payee, and the sale it returns in `extra.refundOf`. */
export function refundRequirements(network: Network, buyer: Address, amount: bigint, refundOf: string): PaymentRequirements {
  return {
    scheme: "exact",
    network: network.caip2,
    amount: amount.toString(),
    asset: network.usdg.address,
    payTo: getAddress(buyer),
    maxTimeoutSeconds: 300,
    extra: { assetTransferMethod: "eip3009", name: network.usdg.name, version: network.usdg.version, refundOf },
  };
}

/**
 * Sends a buyer's payment back after a failed call: as much as was paid, or all the agent holds if that is less (an
 * agent that has just started can have spent part of the payment on skills before the failure). One retry.
 */
export async function refundBuyer(args: { selfFunding: SelfFunding; facilitator: Facilitator; network: Network; buyer: Address; paid: bigint; saleTransaction: string }): Promise<Refund> {
  const { selfFunding, facilitator, network, buyer, paid, saleTransaction } = args;
  const balance = await selfFunding.balance().catch(() => paid);
  const amount = balance < paid ? balance : paid;
  const short = amount < paid ? `Only ${formatUnits(amount, network.usdg.decimals)} of ${formatUnits(paid, network.usdg.decimals)} USDG was left in the agent's wallet to refund.` : null;
  if (amount <= BigInt(0)) return { amount: "0", transaction: null, note: "The agent's wallet is empty, so nothing could be refunded." };
  const requirements = refundRequirements(network, buyer, amount, saleTransaction);
  let lastError = "refund_failed";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const payload = await createPaymentPayload(selfFunding.signer, requirements);
      const settled = await facilitator.settle(payload, requirements);
      if (settled.success) return { amount: formatUnits(amount, network.usdg.decimals), transaction: settled.transaction, note: short };
      lastError = settled.errorReason ?? lastError;
    } catch (e) {
      lastError = (e as Error).message || lastError;
    }
  }
  return { amount: "0", transaction: null, note: `The refund could not be settled (${lastError}).` };
}
