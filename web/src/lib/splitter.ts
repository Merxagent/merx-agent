// Settlement for agents Merx hosts: the buyer authorizes a USDG transfer to MerxSplitter, which pays the seller their
// share and the Merx treasury the cost of the skills, in the same transaction. Verification is the standard one.

import type { Facilitator, PaymentPayload, PaymentRequirements, SettleResponse, VerifyResponse } from "@merxagent/sdk/seller";
import { getAddress, parseSignature, type Address, type Hex, type PublicClient, type WalletClient, type Account, type Chain, type Transport } from "viem";
import { MERX_SPLITTER, SPLITTER_ABI } from "./contracts.ts";

/** Splits an EIP-3009 signature into v, r and s, as USDG's transferWithAuthorization takes them. */
function vrs(signature: Hex) {
  const { r, s, v, yParity } = parseSignature(signature);
  const n = v !== undefined ? Number(v) : yParity + 27;
  return { v: n < 27 ? n + 27 : n, r, s };
}

export class SplitFacilitator implements Facilitator {
  private readonly base: Facilitator;
  private readonly client: Pick<PublicClient, "simulateContract" | "waitForTransactionReceipt">;
  private readonly relayer: WalletClient<Transport, Chain, Account>;
  private readonly seller: Address;
  private readonly fee: bigint;

  constructor(options: {
    base: Facilitator;
    client: Pick<PublicClient, "simulateContract" | "waitForTransactionReceipt">;
    relayer: WalletClient<Transport, Chain, Account>;
    seller: Address;
    fee: bigint;
  }) {
    this.base = options.base;
    this.client = options.client;
    this.relayer = options.relayer;
    this.seller = getAddress(options.seller);
    this.fee = options.fee;
  }

  verify(payload: PaymentPayload, requirements: PaymentRequirements): Promise<VerifyResponse> {
    return this.base.verify(payload, requirements);
  }

  async settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse> {
    const payer = getAddress(payload.payload.authorization.from);
    const failed = (errorReason: string): SettleResponse => ({ success: false, errorReason, transaction: "", network: requirements.network, payer });
    if (getAddress(requirements.payTo) !== MERX_SPLITTER) return failed("invalid_payment_requirements");
    const check = await this.verify(payload, requirements);
    if (!check.isValid) return failed(check.invalidReason ?? "invalid_payload");

    const a = payload.payload.authorization;
    const { v, r, s } = vrs(payload.payload.signature);
    let hash: Hex;
    try {
      const { request } = await this.client.simulateContract({
        address: MERX_SPLITTER,
        abi: SPLITTER_ABI,
        functionName: "settle",
        args: [payer, BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce, v, r, s, this.seller, this.fee],
        account: this.relayer.account,
      });
      hash = await this.relayer.writeContract(request);
    } catch {
      return failed("invalid_transaction_state");
    }
    try {
      const receipt = await this.client.waitForTransactionReceipt({ hash, timeout: 90_000 });
      if (receipt.status !== "success") return failed("invalid_transaction_state");
    } catch {
      return failed("invalid_transaction_state");
    }
    return { success: true, transaction: hash, network: requirements.network, payer, amount: requirements.amount };
  }
}
