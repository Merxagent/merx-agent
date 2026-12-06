// x402 "exact" payments through Permit2, for tokens without EIP-3009 (such as $MERX). The buyer approves Permit2 once,
// then signs a PermitWitnessTransferFrom per payment whose spender is the canonical x402ExactPermit2Proxy. The witness
// fixes the recipient, so whoever submits the payment can only send it to the seller who quoted it.
//
// Spec: https://github.com/coinbase/x402/blob/main/specs/schemes/exact/scheme_exact_evm.md (assetTransferMethod "permit2").

import { getAddress, hashTypedData, isAddress, isHex, parseAbi, recoverTypedDataAddress, type PublicClient } from "viem";
import { chainIdFromCaip2, networkByCaip2 } from "./networks.ts";
import { checkSignature, isCounterfactualSignature } from "./signature.ts";
import type { Address, Hex, PaymentRequirements, ResourceInfo, VerifyResponse } from "./types.ts";
import { X402_VERSION } from "./types.ts";

/** Uniswap's Permit2, at the same address on every chain, Robinhood Chain included. */
export const PERMIT2: Address = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
/** The canonical x402ExactPermit2Proxy, at the same address on every chain, Robinhood Chain included. */
export const X402_PERMIT2_PROXY: Address = "0x402085c248EeA27D92E8b30b2C58ed07f9E20001";
/** $MERX on Robinhood Chain. Merx's own skills accept it through Permit2 at a discount. */
export const MERX_TOKEN: Address = "0x944df824e87964fb3e46e245c626147d15404ac7";

export const PERMIT2_WITNESS_TYPES = {
  PermitWitnessTransferFrom: [
    { name: "permitted", type: "TokenPermissions" },
    { name: "spender", type: "address" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
    { name: "witness", type: "Witness" },
  ],
  TokenPermissions: [
    { name: "token", type: "address" },
    { name: "amount", type: "uint256" },
  ],
  Witness: [
    { name: "to", type: "address" },
    { name: "validAfter", type: "uint256" },
  ],
} as const;

export const PERMIT2_ABI = parseAbi([
  "function nonceBitmap(address owner, uint256 wordPos) view returns (uint256)",
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
]);
export const PERMIT2_PROXY_ABI = parseAbi([
  "function settle(((address token, uint256 amount) permitted, uint256 nonce, uint256 deadline) permit, address owner, (address to, uint256 validAfter) witness, bytes signature)",
]);
export const ERC20_PERMIT2_ABI = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export interface Permit2Authorization {
  permitted: { token: Address; amount: string };
  from: Address;
  spender: Address;
  nonce: string;
  deadline: string;
  witness: { to: Address; validAfter: string };
}

export interface Permit2PaymentPayload {
  x402Version: number;
  resource?: ResourceInfo;
  accepted: PaymentRequirements;
  payload: { signature: Hex; permit2Authorization: Permit2Authorization };
  extensions?: Record<string, unknown>;
}

/** Any signer that can sign this typed data; viem accounts and wallet clients can. */
export interface Permit2Signer {
  address: Address;
  signTypedData(args: {
    domain: { name: string; chainId: number; verifyingContract: Address };
    types: typeof PERMIT2_WITNESS_TYPES;
    primaryType: "PermitWitnessTransferFrom";
    message: ReturnType<typeof permit2Message>;
  }): Promise<Hex>;
}

/** The one-time approval that lets Permit2 move a token for you; send it with walletClient.writeContract(permit2Approval(token)). */
export const permit2Approval = (token: Address, amount = BigInt("0xffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff")) =>
  ({ address: getAddress(token), abi: ERC20_PERMIT2_ABI, functionName: "approve", args: [PERMIT2, amount] }) as const;

export const isPermit2Requirement = (r: PaymentRequirements | undefined) => r?.extra?.assetTransferMethod === "permit2";

const digits = (v: unknown) => typeof v === "string" && /^\d{1,78}$/.test(v);

export function isPermit2Payload(value: unknown): value is Permit2PaymentPayload {
  const p = value as Partial<Permit2PaymentPayload> | null;
  const a = p?.payload?.permit2Authorization;
  return (
    !!p &&
    typeof p.x402Version === "number" &&
    !!p.accepted &&
    typeof p.payload?.signature === "string" &&
    isHex(p.payload.signature) &&
    !!a &&
    typeof a.from === "string" &&
    isAddress(a.from) &&
    typeof a.spender === "string" &&
    isAddress(a.spender) &&
    typeof a.permitted?.token === "string" &&
    isAddress(a.permitted.token) &&
    digits(a.permitted.amount) &&
    digits(a.nonce) &&
    digits(a.deadline) &&
    typeof a.witness?.to === "string" &&
    isAddress(a.witness.to) &&
    digits(a.witness.validAfter)
  );
}

export const permit2Domain = (chainId: number) => ({ name: "Permit2", chainId, verifyingContract: PERMIT2 });

export function permit2Message(a: Permit2Authorization) {
  return {
    permitted: { token: getAddress(a.permitted.token), amount: BigInt(a.permitted.amount) },
    spender: getAddress(a.spender),
    nonce: BigInt(a.nonce),
    deadline: BigInt(a.deadline),
    witness: { to: getAddress(a.witness.to), validAfter: BigInt(a.witness.validAfter) },
  };
}

/** A random 256-bit Permit2 nonce. Permit2 nonces are unordered, so any unused value works. */
export function randomPermit2Nonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return BigInt(`0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`).toString();
}

/** Signs a Permit2 payment for requirements that ask for assetTransferMethod "permit2". */
export async function createPermit2Payload(
  signer: Permit2Signer,
  req: PaymentRequirements,
  options: { now?: number; skewSeconds?: number; nonce?: string; resource?: ResourceInfo } = {},
): Promise<Permit2PaymentPayload> {
  const chainId = chainIdFromCaip2(req.network);
  if (chainId === null) throw new Error(`Unsupported network: ${req.network}`);
  if (!isPermit2Requirement(req)) throw new Error("These payment requirements do not use Permit2");
  if (!/^\d+$/.test(req.amount)) throw new Error(`Invalid amount: ${req.amount}`);
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const authorization: Permit2Authorization = {
    permitted: { token: getAddress(req.asset), amount: req.amount },
    from: getAddress(signer.address),
    spender: X402_PERMIT2_PROXY,
    nonce: options.nonce ?? randomPermit2Nonce(),
    deadline: String(now + req.maxTimeoutSeconds),
    witness: { to: getAddress(req.payTo), validAfter: String(Math.max(0, now - (options.skewSeconds ?? 600))) },
  };
  const signature = await signer.signTypedData({
    domain: permit2Domain(chainId),
    types: PERMIT2_WITNESS_TYPES,
    primaryType: "PermitWitnessTransferFrom",
    message: permit2Message(authorization),
  });
  return { x402Version: X402_VERSION, ...(options.resource ? { resource: options.resource } : {}), accepted: req, payload: { signature, permit2Authorization: authorization } };
}

export async function recoverPermit2Payer(payload: Permit2PaymentPayload, chainId: number): Promise<Address> {
  return recoverTypedDataAddress({
    domain: permit2Domain(chainId),
    types: PERMIT2_WITNESS_TYPES,
    primaryType: "PermitWitnessTransferFrom",
    message: permit2Message(payload.payload.permit2Authorization),
    signature: payload.payload.signature,
  });
}

/** The EIP-712 digest the payer signs for Permit2. */
export function permit2Hash(payload: Permit2PaymentPayload, chainId: number): Hex {
  return hashTypedData({
    domain: permit2Domain(chainId),
    types: PERMIT2_WITNESS_TYPES,
    primaryType: "PermitWitnessTransferFrom",
    message: permit2Message(payload.payload.permit2Authorization),
  });
}

export function permit2SettleArgs(payload: Permit2PaymentPayload) {
  const a = payload.payload.permit2Authorization;
  const m = permit2Message(a);
  return [{ permitted: m.permitted, nonce: m.nonce, deadline: m.deadline }, getAddress(a.from), m.witness, payload.payload.signature] as const;
}

const lower = (s: unknown) => (typeof s === "string" ? s.toLowerCase() : s);
const invalid = (reason: string, payer?: string): VerifyResponse => ({ isValid: false, invalidReason: reason, ...(payer ? { payer } : {}) });

export interface Permit2VerifyOptions {
  client: Pick<PublicClient, "readContract" | "simulateContract">;
  /** msg.sender for the dry run of settle: the account that will submit it. */
  simulateFrom: Address;
  now?: () => number;
  settleBufferSeconds?: number;
}

/** Verifies a Permit2 payment in the order the x402 spec gives, against chain state. */
export async function verifyPermit2Payment(payload: unknown, requirements: PaymentRequirements, options: Permit2VerifyOptions): Promise<VerifyResponse> {
  if (!isPermit2Payload(payload)) return invalid("invalid_payload");
  const a = payload.payload.permit2Authorization;
  const payer = getAddress(a.from);
  if (payload.x402Version !== X402_VERSION) return invalid("invalid_x402_version", payer);
  if (requirements.scheme !== "exact" || payload.accepted.scheme !== "exact") return invalid("unsupported_scheme", payer);
  if (!isPermit2Requirement(requirements) || !isPermit2Requirement(payload.accepted)) return invalid("invalid_payment_requirements", payer);
  const chainId = chainIdFromCaip2(requirements.network);
  if (payload.accepted.network !== requirements.network || chainId === null || !networkByCaip2(requirements.network)) return invalid("invalid_network", payer);
  if (payload.accepted.amount !== requirements.amount || lower(payload.accepted.asset) !== lower(requirements.asset) || lower(payload.accepted.payTo) !== lower(requirements.payTo)) {
    return invalid("invalid_payment_requirements", payer);
  }
  if (lower(a.spender) !== lower(X402_PERMIT2_PROXY)) return invalid("invalid_permit2_spender", payer);
  if (lower(a.witness.to) !== lower(requirements.payTo)) return invalid("invalid_exact_evm_payload_recipient_mismatch", payer);
  if (lower(a.permitted.token) !== lower(requirements.asset)) return invalid("invalid_payment_requirements", payer);
  if (a.permitted.amount !== requirements.amount) return invalid("invalid_exact_evm_payload_authorization_value_mismatch", payer);

  const now = Math.floor((options.now ?? Date.now)() / 1000);
  if (BigInt(a.witness.validAfter) > BigInt(now)) return invalid("invalid_exact_evm_payload_authorization_valid_after", payer);
  if (BigInt(a.deadline) <= BigInt(now + (options.settleBufferSeconds ?? 6))) return invalid("invalid_exact_evm_payload_authorization_valid_before", payer);

  // A key signature or a deployed contract wallet's (EIP-1271); Permit2 itself asks the wallet when it has code.
  let hash: Hex;
  try {
    hash = permit2Hash(payload, chainId);
  } catch {
    return invalid("invalid_exact_evm_payload_signature", payer);
  }
  if (!(await checkSignature(options.client, payer, hash, payload.payload.signature))) {
    const undeployed = isCounterfactualSignature(payload.payload.signature);
    return invalid(undeployed ? "invalid_exact_evm_payload_undeployed_smart_wallet" : "invalid_exact_evm_payload_signature", payer);
  }

  const token = getAddress(requirements.asset);
  const amount = BigInt(a.permitted.amount);
  const nonce = BigInt(a.nonce);
  try {
    const [balance, allowance, bitmap] = await Promise.all([
      options.client.readContract({ address: token, abi: ERC20_PERMIT2_ABI, functionName: "balanceOf", args: [payer] }),
      options.client.readContract({ address: token, abi: ERC20_PERMIT2_ABI, functionName: "allowance", args: [payer, PERMIT2] }),
      options.client.readContract({ address: PERMIT2, abi: PERMIT2_ABI, functionName: "nonceBitmap", args: [payer, nonce >> BigInt(8)] }),
    ]);
    if (allowance < amount) return invalid("permit2_allowance_required", payer);
    if (balance < amount) return invalid("insufficient_funds", payer);
    if ((bitmap >> (nonce & BigInt(255))) & BigInt(1)) return invalid("invalid_transaction_state", payer);
  } catch {
    return invalid("unexpected_verify_error", payer);
  }

  try {
    await options.client.simulateContract({ address: X402_PERMIT2_PROXY, abi: PERMIT2_PROXY_ABI, functionName: "settle", args: permit2SettleArgs(payload), account: options.simulateFrom });
  } catch {
    return invalid("invalid_transaction_state", payer);
  }
  return { isValid: true, payer };
}
