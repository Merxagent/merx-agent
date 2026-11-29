// Settlement of private payouts for sellers on their own servers (the SDK's privatePayee). The quote pays a fresh
// one-time address and carries its announcement in `extra.stealth`; Merx's shared relayer settles it and publishes
// the announcement, so neither transaction names the seller's wallet.
//
// The relayer pays the gas, so only payments that look like real private sales are accepted: a valid announcement,
// an address that has never sent a transaction, holds no code and has not been paid this way before, the dust floor
// of the public facilitator, and daily caps per buyer and overall.

import { secp256k1 } from "@noble/curves/secp256k1";
import { formatUnits, getAddress, isAddress, type Address, type Hex } from "viem";
import type { PaymentPayload, PaymentRequirements, SettleResponse } from "../../sdk/src/types.ts";
import type { StealthAnnouncement } from "../../sdk/src/stealth.ts";
import { envCount } from "./live/ai.ts";
import { TrialLimiter } from "./live/trial.ts";
import { announce, findAnnouncement } from "./private-sales.ts";

/** The announcement a private quote carries, or null when `extra.stealth` is missing or malformed. */
export function stealthFromExtra(extra: unknown): Omit<StealthAnnouncement, "stealthAddress"> | null {
  const s = (extra as { stealth?: { ephemeralPublicKey?: unknown; viewTag?: unknown } } | undefined)?.stealth;
  if (!s || typeof s.ephemeralPublicKey !== "string" || !/^0x0[23][0-9a-fA-F]{64}$/.test(s.ephemeralPublicKey)) return null;
  if (typeof s.viewTag !== "number" || !Number.isInteger(s.viewTag) || s.viewTag < 0 || s.viewTag > 255) return null;
  try {
    secp256k1.ProjectivePoint.fromHex(s.ephemeralPublicKey.slice(2));
  } catch {
    return null;
  }
  return { ephemeralPublicKey: s.ephemeralPublicKey.toLowerCase() as Hex, viewTag: s.viewTag };
}

export interface PrivateSettleDeps {
  /** Whether the address has never sent a transaction and holds no code. */
  isFresh(address: Address): Promise<boolean>;
  verify(payload: PaymentPayload, requirements: PaymentRequirements): Promise<{ isValid: boolean; invalidReason?: string }>;
  settle(payload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse>;
  limiter: Pick<TrialLimiter, "take" | "refund">;
  decimals: number;
}

const fail = (requirements: PaymentRequirements, errorReason: string): SettleResponse => ({ success: false, errorReason, transaction: "", network: requirements.network });

export async function settlePrivatePayout(payload: PaymentPayload, requirements: PaymentRequirements, deps: PrivateSettleDeps): Promise<SettleResponse> {
  const stealth = stealthFromExtra(requirements.extra);
  if (!stealth || !isAddress(requirements.payTo)) return fail(requirements, "invalid_stealth_announcement");
  const stealthAddress = getAddress(requirements.payTo);

  const existing = await findAnnouncement(stealthAddress);
  if (existing?.transaction) return fail(requirements, "address_already_paid");
  if (existing && (existing.ephemeralPublicKey.toLowerCase() !== stealth.ephemeralPublicKey || existing.viewTag !== stealth.viewTag)) {
    return fail(requirements, "invalid_stealth_announcement");
  }
  if (!(await deps.isFresh(stealthAddress).catch(() => false))) return fail(requirements, "payee_not_one_time_address");

  // Verify before anything is written, so a payload that cannot settle never leaves an announcement behind.
  const check = await deps.verify(payload, requirements);
  if (!check.isValid) return fail(requirements, check.invalidReason ?? "invalid_payload");

  const payer = String(payload.payload?.authorization?.from ?? "").toLowerCase();
  if (deps.limiter.take(payer) === null) return fail(requirements, "private_settlement_limit");

  // Announced before settlement, so a payment can never land on an address its seller has no announcement for.
  await announce({ stealthAddress, ...stealth });
  const settlement = await deps.settle(payload, requirements);
  if (!settlement.success) {
    deps.limiter.refund(payer);
    return settlement;
  }
  await announce({ stealthAddress, ...stealth }, settlement.transaction, Date.now(), formatUnits(BigInt(requirements.amount), deps.decimals)).catch(() => undefined);
  return settlement;
}

/** Private payouts per buyer and overall per UTC day. */
export const privateSettleLimiter = () =>
  new TrialLimiter(envCount(process.env.MERX_PRIVATE_SETTLE_PER_BUYER, 100), envCount(process.env.MERX_PRIVATE_SETTLE_DAILY, 1_000));
