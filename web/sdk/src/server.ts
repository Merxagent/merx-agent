import { getAddress, parseUnits } from "viem";
import { decodeHeader, encodeHeader } from "./encoding.ts";
import type { Facilitator } from "./facilitator.ts";
import type { Network } from "./networks.ts";
import { isPrivatePayee, privateQuote, stealthExtra, type PrivatePayee } from "./private.ts";
import type { Address, PaymentPayload, PaymentRequired, PaymentRequirements, ResourceInfo, SettleResponse } from "./types.ts";
import { HEADER_PAYMENT_REQUIRED, HEADER_PAYMENT_RESPONSE, HEADER_PAYMENT_SIGNATURE, HEADER_PRIVATE, X402_VERSION } from "./types.ts";

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

export interface PaidSkill<I, O> {
  /**
   * Price in token units, e.g. "0.002" USDG, or a function of the validated input
   * (for example per 1,000 characters). It must return the same price for the same input.
   */
  price: string | ((input: I) => string);
  /** A wallet address, or `privatePayee(...)` to be paid at a fresh one-time address on every call. */
  payTo: Address | PrivatePayee;
  network: Network;
  resource: ResourceInfo;
  facilitator: Facilitator;
  validate(input: unknown): Validation<I>;
  handler(input: I): Promise<O>;
  maxTimeoutSeconds?: number;
  maxBodyBytes?: number;
  /** Extra fields for the quote's `extra`, such as stealth payment details. Never overrides the token's name and version. */
  extra?: Record<string, unknown>;
}

export const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": `content-type, ${HEADER_PAYMENT_SIGNATURE.toLowerCase()}, ${HEADER_PRIVATE.toLowerCase()}`,
  "access-control-expose-headers": `${HEADER_PAYMENT_REQUIRED}, ${HEADER_PAYMENT_RESPONSE}, ${HEADER_PRIVATE}`,
};

export interface QuoteParams {
  price: string;
  payTo: Address;
  network: Network;
  maxTimeoutSeconds?: number;
  extra?: Record<string, unknown>;
}

export function buildRequirements(skill: QuoteParams): PaymentRequirements {
  const amount = parseUnits(skill.price, skill.network.usdg.decimals);
  if (amount <= BigInt(0)) throw new Error("Price must be greater than zero");
  return {
    scheme: "exact",
    network: skill.network.caip2,
    amount: amount.toString(),
    asset: skill.network.usdg.address,
    payTo: getAddress(skill.payTo),
    maxTimeoutSeconds: skill.maxTimeoutSeconds ?? 120,
    extra: { ...skill.extra, assetTransferMethod: "eip3009", name: skill.network.usdg.name, version: skill.network.usdg.version },
  };
}

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS_HEADERS, ...headers },
  });
}

function paymentRequired(resource: ResourceInfo, requirements: PaymentRequirements, error: string) {
  const body: PaymentRequired = { x402Version: X402_VERSION, error, resource, accepts: [requirements] };
  return json(402, body, { [HEADER_PAYMENT_REQUIRED]: encodeHeader(body) });
}

// Payments currently being processed by this instance; blocks concurrent reuse of one authorization.
const inFlight = new Set<string>();

/**
 * Handles one paid call: validate input, quote, verify, run, settle, then release the result.
 * The buyer is never charged for invalid input or a failed run, and never served without settlement.
 */
export async function handlePaidRequest<I, O>(request: Request, skill: PaidSkill<I, O>): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (request.method !== "POST") return json(405, { error: "method_not_allowed", allow: "POST" }, { allow: "POST, OPTIONS" });

  const raw = await request.text();
  if (raw.length > (skill.maxBodyBytes ?? 32_768)) return json(413, { error: "body_too_large" });
  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return json(400, { error: "invalid_json" });
  }
  const input = skill.validate(body);
  if (!input.ok) return json(400, { error: "invalid_input", detail: input.error });

  const header = request.headers.get(HEADER_PAYMENT_SIGNATURE);
  let payload: PaymentPayload | null = null;
  let malformed = false;
  if (header) {
    try {
      payload = decodeHeader<PaymentPayload>(header);
    } catch {
      malformed = true;
    }
  }

  let requirements: PaymentRequirements;
  try {
    const price = typeof skill.price === "function" ? skill.price(input.value) : skill.price;
    // A private quote's address is recomputed from the nonce the buyer echoes back, so quote and payment agree.
    const quote = isPrivatePayee(skill.payTo)
      ? privateQuote(skill.payTo.meta, skill.payTo.secret, (payload?.accepted?.extra?.stealth as { nonce?: unknown } | undefined)?.nonce)
      : null;
    requirements = buildRequirements({
      price,
      payTo: quote ? quote.stealthAddress : (skill.payTo as Address),
      network: skill.network,
      maxTimeoutSeconds: skill.maxTimeoutSeconds,
      extra: quote ? { ...skill.extra, stealth: stealthExtra(quote) } : skill.extra,
    });
  } catch {
    return json(500, { error: "pricing_failed", detail: "The seller could not price this request. You were not charged." });
  }
  if (malformed) {
    return json(400, { error: "invalid_payload" }, { [HEADER_PAYMENT_REQUIRED]: encodeHeader({ x402Version: X402_VERSION, error: "invalid_payload", resource: skill.resource, accepts: [requirements] }) });
  }
  if (!payload) return paymentRequired(skill.resource, requirements, `${HEADER_PAYMENT_SIGNATURE} header is required`);

  const auth = payload?.payload?.authorization;
  const claim = typeof auth?.from === "string" && typeof auth?.nonce === "string" ? `${auth.from.toLowerCase()}:${auth.nonce.toLowerCase()}` : null;
  if (claim && inFlight.has(claim)) return paymentRequired(skill.resource, requirements, "payment_already_in_use");
  if (claim) inFlight.add(claim);

  try {
    const verification = await skill.facilitator.verify(payload, requirements);
    if (!verification.isValid) return paymentRequired(skill.resource, requirements, verification.invalidReason ?? "invalid_payload");

    let output: O;
    try {
      output = await skill.handler(input.value);
    } catch {
      return json(500, { error: "skill_failed", detail: "The skill failed before payment was settled. You were not charged." });
    }

    let settlement: SettleResponse;
    try {
      settlement = await skill.facilitator.settle(payload, requirements);
    } catch {
      settlement = { success: false, errorReason: "unexpected_settle_error", transaction: "", network: requirements.network };
    }
    if (!settlement.success) {
      return json(402, { error: settlement.errorReason ?? "settlement_failed" }, { [HEADER_PAYMENT_RESPONSE]: encodeHeader(settlement) });
    }
    return json(200, output, { [HEADER_PAYMENT_RESPONSE]: encodeHeader(settlement) });
  } finally {
    if (claim) inFlight.delete(claim);
  }
}
