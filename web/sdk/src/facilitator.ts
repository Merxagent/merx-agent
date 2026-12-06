import { getAddress, parseAbi, parseSignature, toEventSelector, type Account, type Chain, type PublicClient, type Transport, type WalletClient } from "viem";
import { authorizationHash, isWellFormedPayload } from "./eip3009.ts";
import { networkByCaip2 } from "./networks.ts";
import type {
  Address,
  Hex,
  PaymentPayload,
  PaymentRequirements,
  SettleResponse,
  SupportedResponse,
  VerifyResponse,
  X402ErrorCode,
} from "./types.ts";
import { payerOf, X402_VERSION } from "./types.ts";
import { trimTrailingSlashes } from "./url.ts";
import { checkSignature, isCounterfactualSignature, isKeySignature } from "./signature.ts";
import { isPermit2Payload, isPermit2Requirement, permit2SettleArgs, PERMIT2_PROXY_ABI, verifyPermit2Payment, X402_PERMIT2_PROXY, type Permit2PaymentPayload } from "./permit2.ts";

export const EIP3009_ABI = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)",
  // The form that takes the signature as bytes, so a contract wallet's EIP-1271 signature reaches it unchanged.
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)",
]);

export const AUTHORIZATION_USED_TOPIC = toEventSelector("AuthorizationUsed(address,bytes32)");

/** A payment payload of either transfer method: EIP-3009 (USDG) or Permit2 (any ERC-20, such as $MERX). */
export type AnyPaymentPayload = PaymentPayload | Permit2PaymentPayload;

export interface Facilitator {
  verify(payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<VerifyResponse>;
  settle(payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse>;
}

const lower = (s: unknown) => (typeof s === "string" ? s.toLowerCase() : s);
const invalid = (reason: X402ErrorCode, payer?: string): VerifyResponse => ({ isValid: false, invalidReason: reason, ...(payer ? { payer } : {}) });

/** True when the payer's `accepted` requirements are exactly the ones the server issued. */
export function requirementsMatch(accepted: PaymentRequirements, required: PaymentRequirements): boolean {
  return (
    accepted.scheme === required.scheme &&
    accepted.network === required.network &&
    accepted.amount === required.amount &&
    lower(accepted.asset) === lower(required.asset) &&
    lower(accepted.payTo) === lower(required.payTo) &&
    accepted.extra?.name === required.extra?.name &&
    accepted.extra?.version === required.extra?.version &&
    (accepted.extra?.assetTransferMethod ?? "eip3009") === (required.extra?.assetTransferMethod ?? "eip3009")
  );
}

type ReadClient = Pick<PublicClient, "readContract" | "simulateContract">;

export interface VerifyOptions {
  client: ReadClient;
  /** Address used as msg.sender when simulating settlement. */
  simulateFrom: Address;
  now?: () => number;
  /** Authorization must stay valid at least this long, so settlement can still land. */
  settleBufferSeconds?: number;
}

function splitSignature(signature: Hex) {
  const { r, s, v, yParity } = parseSignature(signature);
  const vNum = v !== undefined ? Number(v) : yParity + 27;
  return { r, s, v: vNum < 27 ? vNum + 27 : vNum };
}

/**
 * Arguments for transferWithAuthorization. A key signature goes as v, r, s. Any other signature (a contract wallet's)
 * goes as bytes, exactly as signed, and USDG checks it through the payer's isValidSignature.
 */
async function transferArgs(payload: PaymentPayload) {
  const a = payload.payload.authorization;
  const head = [getAddress(a.from), getAddress(a.to), BigInt(a.value), BigInt(a.validAfter), BigInt(a.validBefore), a.nonce] as const;
  if (await isKeySignature(a.from, authorizationHash(payload), payload.payload.signature)) {
    const { v, r, s } = splitSignature(payload.payload.signature);
    return [...head, v, r, s] as const;
  }
  return [...head, payload.payload.signature] as const;
}

/** Full `exact`/EIP-3009 verification per the x402 spec, using Robinhood Chain state. */
export async function verifyExactPayment(
  payload: unknown,
  requirements: PaymentRequirements,
  options: VerifyOptions,
): Promise<VerifyResponse> {
  if (!isWellFormedPayload(payload)) return invalid("invalid_payload");
  const auth = payload.payload.authorization;
  const payer = getAddress(auth.from);
  if (payload.x402Version !== X402_VERSION) return invalid("invalid_x402_version", payer);
  if (requirements.scheme !== "exact") return invalid("unsupported_scheme", payer);
  if (payload.accepted.scheme !== "exact") return invalid("invalid_scheme", payer);
  if (payload.accepted.network !== requirements.network || !networkByCaip2(requirements.network)) return invalid("invalid_network", payer);
  if (!requirementsMatch(payload.accepted, requirements)) return invalid("invalid_payment_requirements", payer);
  if (lower(auth.to) !== lower(requirements.payTo)) return invalid("invalid_exact_evm_payload_recipient_mismatch", payer);
  if (auth.value !== requirements.amount) return invalid("invalid_exact_evm_payload_authorization_value_mismatch", payer);

  const now = Math.floor((options.now ?? Date.now)() / 1000);
  const buffer = options.settleBufferSeconds ?? 6;
  if (BigInt(auth.validAfter) > BigInt(now)) return invalid("invalid_exact_evm_payload_authorization_valid_after", payer);
  if (BigInt(auth.validBefore) <= BigInt(now + buffer)) return invalid("invalid_exact_evm_payload_authorization_valid_before", payer);

  // An ordinary key signature, or a deployed contract wallet's (EIP-1271). A wallet that is not deployed yet (ERC-6492)
  // cannot pay: USDG only asks a contract that exists.
  let hash: Hex;
  try {
    hash = authorizationHash(payload);
  } catch {
    return invalid("invalid_exact_evm_payload_signature", payer);
  }
  if (!(await checkSignature(options.client, payer, hash, payload.payload.signature))) {
    const undeployed = isCounterfactualSignature(payload.payload.signature);
    return invalid(undeployed ? "invalid_exact_evm_payload_undeployed_smart_wallet" : "invalid_exact_evm_payload_signature", payer);
  }

  const asset = getAddress(requirements.asset);
  try {
    const [balance, used] = await Promise.all([
      options.client.readContract({ address: asset, abi: EIP3009_ABI, functionName: "balanceOf", args: [payer] }),
      options.client.readContract({ address: asset, abi: EIP3009_ABI, functionName: "authorizationState", args: [payer, auth.nonce] }),
    ]);
    if (balance < BigInt(auth.value)) return invalid("insufficient_funds", payer);
    if (used) return invalid("invalid_transaction_state", payer);
  } catch {
    return invalid("unexpected_verify_error", payer);
  }

  try {
    await options.client.simulateContract({
      address: asset,
      abi: EIP3009_ABI,
      functionName: "transferWithAuthorization",
      args: await transferArgs(payload),
      account: options.simulateFrom,
    });
  } catch {
    return invalid("invalid_transaction_state", payer);
  }

  return { isValid: true, payer };
}

export interface RemoteFacilitatorOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

/** A facilitator reached over the standard x402 HTTP interface (/verify, /settle). */
export class HttpFacilitator implements Facilitator {
  readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly headers: Record<string, string>;

  constructor(baseUrl: string, options: RemoteFacilitatorOptions = {}) {
    this.baseUrl = trimTrailingSlashes(baseUrl);
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.headers = options.headers ?? {};
  }

  private async post<T>(path: "verify" | "settle", payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...this.headers },
      body: JSON.stringify({ x402Version: X402_VERSION, paymentPayload: payload, paymentRequirements: requirements }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await res.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      throw new Error(`Facilitator ${path} returned non-JSON (HTTP ${res.status})`);
    }
    if (res.status >= 500) throw new Error(`Facilitator ${path} failed (HTTP ${res.status})`);
    return body as T;
  }

  async verify(payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<VerifyResponse> {
    const r = await this.post<Partial<VerifyResponse>>("verify", payload, requirements);
    if (typeof r.isValid !== "boolean") throw new Error("Facilitator verify response is malformed");
    return r as VerifyResponse;
  }

  async settle(payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse> {
    const r = await this.post<Partial<SettleResponse>>("settle", payload, requirements);
    if (typeof r.success !== "boolean") throw new Error("Facilitator settle response is malformed");
    return {
      success: r.success,
      transaction: typeof r.transaction === "string" ? r.transaction : "",
      network: typeof r.network === "string" ? r.network : requirements.network,
      ...(r.errorReason ? { errorReason: r.errorReason } : {}),
      ...(r.payer ? { payer: r.payer } : {}),
      ...(r.amount ? { amount: r.amount } : {}),
    };
  }
}

type ChainClient = Pick<PublicClient, "readContract" | "simulateContract" | "getBlockNumber" | "getLogs" | "waitForTransactionReceipt">;

export interface MerxFacilitatorOptions {
  client: ChainClient;
  /** Signs and pays gas for settlements. When absent, settlement goes to `providers`. */
  relayer?: WalletClient<Transport, Chain, Account>;
  /** Ordered list of backup settlement providers (standard x402 HTTP facilitators). */
  providers?: Facilitator[];
  /** msg.sender for the pre-settlement dry run when no relayer is configured. Defaults to the payee. */
  simulateFrom?: Address;
  now?: () => number;
  /** How far back to search for an AuthorizationUsed event when recovering a lost settlement. */
  recoveryLookbackBlocks?: bigint;
}

/**
 * Merx Agent's facilitator. Verification always runs here, against chain state. Settlement uses
 * the configured relayer, or falls back to backup providers. Any provider claim is checked
 * on-chain before it is trusted.
 */
export class MerxFacilitator implements Facilitator {
  private readonly options: MerxFacilitatorOptions;

  constructor(options: MerxFacilitatorOptions) {
    this.options = options;
  }

  get relayerAddress(): Address | null {
    return this.options.relayer?.account.address ?? null;
  }

  get canSettle(): boolean {
    return !!this.options.relayer || (this.options.providers?.length ?? 0) > 0;
  }

  verify(payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<VerifyResponse> {
    const simulateFrom = this.relayerAddress ?? this.options.simulateFrom ?? getAddress(requirements.payTo);
    if (isPermit2Requirement(requirements)) return verifyPermit2Payment(payload, requirements, { client: this.options.client, simulateFrom, now: this.options.now });
    return verifyExactPayment(payload, requirements, {
      client: this.options.client,
      simulateFrom: this.relayerAddress ?? this.options.simulateFrom ?? getAddress(requirements.payTo),
      now: this.options.now,
    });
  }

  supported(networks: string[], assets: Record<string, { address: Address; name: string; version: string }>): SupportedResponse {
    return {
      kinds: networks.map((network) => ({
        x402Version: X402_VERSION,
        scheme: "exact",
        network,
        extra: { assetTransferMethod: "eip3009", ...(assets[network] ? { asset: assets[network].address, name: assets[network].name, version: assets[network].version } : {}) },
      })),
      extensions: [],
      signers: { "eip155:*": this.relayerAddress ? [this.relayerAddress] : [] },
    };
  }

  private async nonceUsed(payload: PaymentPayload, requirements: PaymentRequirements): Promise<boolean> {
    const a = payload.payload.authorization;
    return this.options.client.readContract({
      address: getAddress(requirements.asset),
      abi: EIP3009_ABI,
      functionName: "authorizationState",
      args: [getAddress(a.from), a.nonce],
    });
  }

  private async findSettlementTx(payload: PaymentPayload, requirements: PaymentRequirements): Promise<string> {
    const a = payload.payload.authorization;
    const latest = await this.options.client.getBlockNumber();
    const lookback = this.options.recoveryLookbackBlocks ?? BigInt(20_000);
    const logs = await this.options.client.getLogs({
      address: getAddress(requirements.asset),
      event: EIP3009_ABI[4],
      args: { authorizer: getAddress(a.from), nonce: a.nonce },
      fromBlock: latest > lookback ? latest - lookback : BigInt(0),
      toBlock: latest,
    });
    return logs[0]?.transactionHash ?? "";
  }

  private settled(payload: AnyPaymentPayload, requirements: PaymentRequirements, transaction: string): SettleResponse {
    return {
      success: true,
      transaction,
      network: requirements.network,
      payer: getAddress(payerOf(payload)!),
      amount: requirements.amount,
    };
  }

  private failed(payload: AnyPaymentPayload, requirements: PaymentRequirements, errorReason: string): SettleResponse {
    const payer = payerOf(payload);
    return {
      success: false,
      errorReason,
      transaction: "",
      network: requirements.network,
      ...(payer ? { payer: getAddress(payer) } : {}),
    };
  }

  /** Permit2 settlement: the relayer calls the canonical x402 proxy, and success needs the token Transfer to the payee. */
  private async settlePermit2(payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse> {
    const relayer = this.options.relayer;
    if (!relayer || !isPermit2Payload(payload)) return this.failed(payload, requirements, "unsupported_settlement_method");
    let hash: Hex;
    try {
      const { request } = await this.options.client.simulateContract({ address: X402_PERMIT2_PROXY, abi: PERMIT2_PROXY_ABI, functionName: "settle", args: permit2SettleArgs(payload), account: relayer.account });
      hash = await relayer.writeContract(request);
    } catch {
      return this.failed(payload, requirements, "invalid_transaction_state");
    }
    try {
      const receipt = await this.options.client.waitForTransactionReceipt({ hash, timeout: 90_000 });
      const a = payload.payload.permit2Authorization;
      const pad = (x: string) => `0x${x.slice(2).toLowerCase().padStart(64, "0")}`;
      const transferTopic = toEventSelector("Transfer(address,address,uint256)");
      const paid =
        receipt.status === "success" &&
        receipt.logs.some(
          (log) =>
            log.address.toLowerCase() === requirements.asset.toLowerCase() &&
            log.topics[0]?.toLowerCase() === transferTopic &&
            log.topics[1]?.toLowerCase() === pad(a.from) &&
            log.topics[2]?.toLowerCase() === pad(requirements.payTo) &&
            BigInt(log.data) === BigInt(requirements.amount),
        );
      return paid ? this.settled(payload, requirements, hash) : this.failed(payload, requirements, "invalid_transaction_state");
    } catch {
      return this.failed(payload, requirements, "invalid_transaction_state");
    }
  }

  async settle(payload: AnyPaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse> {
    const check = await this.verify(payload, requirements);
    if (!check.isValid) return this.failed(payload, requirements, check.invalidReason ?? "invalid_payload");
    if (isPermit2Requirement(requirements)) return this.settlePermit2(payload, requirements);
    if (isPermit2Payload(payload)) return this.failed(payload, requirements, "invalid_payload");

    const relayer = this.options.relayer;
    if (relayer) {
      // Success only counts when it is our own transaction that spent the authorization.
      let hash: Hex | undefined;
      try {
        const { request } = await this.options.client.simulateContract({
          address: getAddress(requirements.asset),
          abi: EIP3009_ABI,
          functionName: "transferWithAuthorization",
          args: await transferArgs(payload),
          account: relayer.account,
        });
        hash = await relayer.writeContract(request);
      } catch {
        return this.failed(payload, requirements, "invalid_transaction_state");
      }
      if (await this.receiptSpendsAuthorization(hash, payload, 90_000)) return this.settled(payload, requirements, hash);
      return this.failed(payload, requirements, "invalid_transaction_state");
    }

    const providers = this.options.providers ?? [];
    let lastReason = "unexpected_settle_error";
    for (const provider of providers) {
      let response: SettleResponse | null = null;
      try {
        response = await provider.settle(payload, requirements);
      } catch {
        response = null;
      }

      if (response?.success) {
        // Never trust a provider's word alone: confirm the authorization was spent on-chain.
        const hash = /^0x[0-9a-fA-F]{64}$/.test(response.transaction) ? (response.transaction as Hex) : null;
        if (hash && (await this.receiptSpendsAuthorization(hash, payload))) return this.settled(payload, requirements, hash);
        if (await this.waitForNonceUsed(payload, requirements, 3)) {
          return this.settled(payload, requirements, hash ?? (await this.findSettlementTx(payload, requirements).catch(() => "")));
        }
        lastReason = "invalid_transaction_state";
        continue;
      }
      if (response === null) {
        // Timeout or network error: the provider may still have broadcast our transaction.
        if (await this.waitForNonceUsed(payload, requirements, 3)) {
          return this.settled(payload, requirements, await this.findSettlementTx(payload, requirements).catch(() => ""));
        }
        continue;
      }
      // An explicit rejection. If the nonce is spent now, someone else spent it, so it is not our success.
      lastReason = response.errorReason ?? lastReason;
      if (lastReason !== "unexpected_settle_error") break;
    }
    return this.failed(payload, requirements, providers.length ? lastReason : "unexpected_settle_error");
  }

  /** True when the transaction succeeded and emitted AuthorizationUsed for this exact authorization. */
  private async receiptSpendsAuthorization(hash: Hex, payload: PaymentPayload, timeoutMs = 30_000): Promise<boolean> {
    try {
      const receipt = await this.options.client.waitForTransactionReceipt({ hash, timeout: timeoutMs });
      if (receipt.status !== "success") return false;
      const a = payload.payload.authorization;
      const authorizer = `0x${a.from.slice(2).toLowerCase().padStart(64, "0")}`;
      return receipt.logs.some(
        (log) =>
          log.topics[0]?.toLowerCase() === AUTHORIZATION_USED_TOPIC &&
          log.topics[1]?.toLowerCase() === authorizer &&
          log.topics[2]?.toLowerCase() === a.nonce.toLowerCase(),
      );
    } catch {
      return false;
    }
  }

  private async waitForNonceUsed(payload: PaymentPayload, requirements: PaymentRequirements, attempts: number): Promise<boolean> {
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, 2_000));
      if (await this.nonceUsed(payload, requirements).catch(() => false)) return true;
    }
    return false;
  }
}
