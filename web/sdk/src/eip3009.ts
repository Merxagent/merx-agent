import { getAddress, hashTypedData, isAddress, isHex, recoverTypedDataAddress } from "viem";
import { chainIdFromCaip2 } from "./networks.ts";
import type { Address, Eip3009Authorization, Hex, PaymentPayload, PaymentRequirements, ResourceInfo } from "./types.ts";
import { X402_VERSION } from "./types.ts";

export const TRANSFER_WITH_AUTHORIZATION_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

export interface TypedDataSigner {
  address: Address;
  signTypedData(args: {
    domain: { name: string; version: string; chainId: number; verifyingContract: Address };
    types: typeof TRANSFER_WITH_AUTHORIZATION_TYPES;
    primaryType: "TransferWithAuthorization";
    message: { from: Address; to: Address; value: bigint; validAfter: bigint; validBefore: bigint; nonce: Hex };
  }): Promise<Hex>;
}

export function eip712Domain(req: PaymentRequirements) {
  const chainId = chainIdFromCaip2(req.network);
  const name = req.extra?.name;
  const version = req.extra?.version;
  if (chainId === null) throw new Error(`Unsupported network: ${req.network}`);
  if (typeof name !== "string" || typeof version !== "string") {
    throw new Error("Payment requirements are missing the EIP-712 domain (extra.name, extra.version)");
  }
  if (!isAddress(req.asset)) throw new Error(`Invalid asset address: ${req.asset}`);
  return { name, version, chainId, verifyingContract: getAddress(req.asset) };
}

export function authorizationMessage(auth: Eip3009Authorization) {
  return {
    from: getAddress(auth.from),
    to: getAddress(auth.to),
    value: BigInt(auth.value),
    validAfter: BigInt(auth.validAfter),
    validBefore: BigInt(auth.validBefore),
    nonce: auth.nonce,
  };
}

export function randomNonce(): Hex {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let hex = "0x";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex as Hex;
}

export interface SignOptions {
  /** Seconds since epoch; defaults to the local clock. */
  now?: number;
  /** Backdate validAfter to tolerate clock skew between client and chain. */
  skewSeconds?: number;
  nonce?: Hex;
  resource?: ResourceInfo;
}

/** Builds and signs an EIP-3009 transferWithAuthorization for the given requirements. */
export async function createPaymentPayload(
  signer: TypedDataSigner,
  req: PaymentRequirements,
  options: SignOptions = {},
): Promise<PaymentPayload> {
  if (!/^\d+$/.test(req.amount)) throw new Error(`Invalid amount: ${req.amount}`);
  if (!isAddress(req.payTo)) throw new Error(`Invalid payTo address: ${req.payTo}`);
  const now = options.now ?? Math.floor(Date.now() / 1000);
  // 10 minutes, as in the x402 reference implementation: a buyer whose clock runs a little fast must still be able to pay.
  const skew = options.skewSeconds ?? 600;
  const authorization: Eip3009Authorization = {
    from: getAddress(signer.address),
    to: getAddress(req.payTo),
    value: req.amount,
    validAfter: String(Math.max(0, now - skew)),
    validBefore: String(now + req.maxTimeoutSeconds),
    nonce: options.nonce ?? randomNonce(),
  };
  const signature = await signer.signTypedData({
    domain: eip712Domain(req),
    types: TRANSFER_WITH_AUTHORIZATION_TYPES,
    primaryType: "TransferWithAuthorization",
    message: authorizationMessage(authorization),
  });
  return {
    x402Version: X402_VERSION,
    ...(options.resource ? { resource: options.resource } : {}),
    accepted: req,
    payload: { signature, authorization },
  };
}

/** The key that signed an ordinary (ECDSA) payment. A contract wallet's payment has no such key: see checkSignature. */
export async function recoverPayer(payload: PaymentPayload): Promise<Address> {
  return recoverTypedDataAddress({
    domain: eip712Domain(payload.accepted),
    types: TRANSFER_WITH_AUTHORIZATION_TYPES,
    primaryType: "TransferWithAuthorization",
    message: authorizationMessage(payload.payload.authorization),
    signature: payload.payload.signature,
  });
}

/** The EIP-712 digest the payer signs: what an EIP-1271 wallet's isValidSignature is asked about. */
export function authorizationHash(payload: PaymentPayload): Hex {
  return hashTypedData({
    domain: eip712Domain(payload.accepted),
    types: TRANSFER_WITH_AUTHORIZATION_TYPES,
    primaryType: "TransferWithAuthorization",
    message: authorizationMessage(payload.payload.authorization),
  });
}

/** Structural check of an untrusted payload before any cryptography or RPC work. */
export function isWellFormedPayload(value: unknown): value is PaymentPayload {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<PaymentPayload>;
  const a = p.payload?.authorization;
  return (
    typeof p.x402Version === "number" &&
    !!p.accepted &&
    typeof p.accepted === "object" &&
    typeof p.payload?.signature === "string" &&
    isHex(p.payload.signature) &&
    !!a &&
    typeof a.from === "string" &&
    isAddress(a.from) &&
    typeof a.to === "string" &&
    isAddress(a.to) &&
    typeof a.value === "string" &&
    /^\d+$/.test(a.value) &&
    typeof a.validAfter === "string" &&
    /^\d+$/.test(a.validAfter) &&
    typeof a.validBefore === "string" &&
    /^\d+$/.test(a.validBefore) &&
    typeof a.nonce === "string" &&
    /^0x[0-9a-fA-F]{64}$/.test(a.nonce)
  );
}
