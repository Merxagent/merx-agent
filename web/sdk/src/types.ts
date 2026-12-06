// x402 v2 wire types (https://github.com/coinbase/x402 — specs/x402-specification-v2.md).

export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export const X402_VERSION = 2 as const;

export const HEADER_PAYMENT_REQUIRED = "PAYMENT-REQUIRED";
export const HEADER_PAYMENT_SIGNATURE = "PAYMENT-SIGNATURE";
export const HEADER_PAYMENT_RESPONSE = "PAYMENT-RESPONSE";
/** Merx extension: "1" asks a Merx skill to run in private mode (no AI model, no third-party lookups, off public records). */
export const HEADER_PRIVATE = "X-Merx-Private";

export interface ResourceInfo {
  url: string;
  description?: string;
  mimeType?: string;
}

export interface PaymentRequirements {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  extra?: Record<string, unknown>;
}

export interface PaymentRequired {
  x402Version: number;
  error?: string;
  resource: ResourceInfo;
  accepts: PaymentRequirements[];
  extensions?: Record<string, unknown>;
}

export interface Eip3009Authorization {
  from: Address;
  to: Address;
  value: string;
  validAfter: string;
  validBefore: string;
  nonce: Hex;
}

export interface ExactEvmPayload {
  signature: Hex;
  authorization: Eip3009Authorization;
}

export interface PaymentPayload {
  x402Version: number;
  resource?: ResourceInfo;
  accepted: PaymentRequirements;
  payload: ExactEvmPayload;
  extensions?: Record<string, unknown>;
}

/** The payer address of either payload kind: EIP-3009 or Permit2. Null when the payload has neither. */
export function payerOf(payload: unknown): Address | null {
  const p = (payload as { payload?: { authorization?: { from?: unknown }; permit2Authorization?: { from?: unknown } } } | null)?.payload;
  const from = p?.authorization?.from ?? p?.permit2Authorization?.from;
  return typeof from === "string" && /^0x[0-9a-fA-F]{40}$/.test(from) ? (from as Address) : null;
}

/** What makes one payment unique for its payer: the EIP-3009 or Permit2 nonce. */
export function paymentNonceOf(payload: unknown): string | null {
  const p = (payload as { payload?: { authorization?: { nonce?: unknown }; permit2Authorization?: { nonce?: unknown } } } | null)?.payload;
  const nonce = p?.authorization?.nonce ?? p?.permit2Authorization?.nonce;
  return typeof nonce === "string" ? nonce.toLowerCase() : null;
}

export interface VerifyResponse {
  isValid: boolean;
  invalidReason?: string;
  payer?: string;
}

export interface SettleResponse {
  success: boolean;
  errorReason?: string;
  payer?: string;
  transaction: string;
  network: string;
  amount?: string;
}

export interface SupportedKind {
  x402Version: number;
  scheme: string;
  network: string;
  extra?: Record<string, unknown>;
}

export interface SupportedResponse {
  kinds: SupportedKind[];
  extensions: string[];
  signers: Record<string, string[]>;
}

/** Standard error codes from the x402 v2 specification, section 9. */
export type X402ErrorCode =
  | "insufficient_funds"
  | "invalid_exact_evm_payload_authorization_valid_after"
  | "invalid_exact_evm_payload_authorization_valid_before"
  | "invalid_exact_evm_payload_authorization_value_mismatch"
  | "invalid_exact_evm_payload_signature"
  | "invalid_exact_evm_payload_undeployed_smart_wallet"
  | "invalid_exact_evm_payload_recipient_mismatch"
  | "invalid_network"
  | "invalid_payload"
  | "invalid_payment_requirements"
  | "invalid_scheme"
  | "unsupported_scheme"
  | "invalid_x402_version"
  | "invalid_transaction_state"
  | "unexpected_verify_error"
  | "unexpected_settle_error";
