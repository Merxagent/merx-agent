import { ROBINHOOD, type PaymentPayload, type PaymentRequirements } from "@merxagent/sdk/seller";
import { getAddress, isAddress } from "viem";
import { getRuntime } from "@/lib/live/runtime";
import { TrialLimiter } from "@/lib/live/trial";
import { isAnnounced } from "@/lib/private-sales";
import { corsJson } from "@/lib/http";

// Gasless withdrawal from a private-sale address. The seller signs a USDG transfer from the one-time address in their
// browser; the relayer submits it. Only addresses Merx announced qualify, so the relayer cannot be used for others.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MIN_UNITS = BigInt(1_000); // 0.001 USDG
const perAddress = new TrialLimiter(5, 1_000);

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { payload?: PaymentPayload } | null;
  const payload = body?.payload;
  const auth = payload?.payload?.authorization;
  if (!payload || !auth || typeof payload.payload.signature !== "string" || !isAddress(auth.from ?? "") || !isAddress(auth.to ?? "") || !/^\d+$/.test(auth.value ?? "")) {
    return corsJson(400, { error: "invalid_withdrawal", detail: "Send { payload } with a signed USDG transfer authorization." });
  }
  const from = getAddress(auth.from);
  const to = getAddress(auth.to);
  if (from === to) return corsJson(400, { error: "invalid_withdrawal", detail: "Withdraw to a different address." });
  if (BigInt(auth.value) < MIN_UNITS) return corsJson(400, { error: "amount_too_small", detail: "Withdrawals start at 0.001 USDG." });
  if (!(await isAnnounced(from))) return corsJson(403, { error: "not_a_private_sale_address", detail: "Only one-time addresses of Merx private sales can withdraw here." });
  if (perAddress.take(from.toLowerCase()) === null) return corsJson(429, { error: "daily_limit", detail: "Too many withdrawals from this address today." });

  const requirements: PaymentRequirements = {
    scheme: "exact",
    network: ROBINHOOD.caip2,
    amount: auth.value,
    asset: ROBINHOOD.usdg.address,
    payTo: to,
    maxTimeoutSeconds: 900,
    extra: { assetTransferMethod: "eip3009", name: ROBINHOOD.usdg.name, version: ROBINHOOD.usdg.version },
  };
  const signed: PaymentPayload = { ...payload, accepted: requirements };
  const { facilitator, status } = getRuntime();
  if (!status.enabled) return corsJson(503, { error: "settlement_unavailable", detail: "Withdrawals are paused right now. Nothing was moved." });
  const verification = await facilitator.verify(signed, requirements);
  if (!verification.isValid) {
    perAddress.refund(from.toLowerCase());
    return corsJson(400, { error: verification.invalidReason ?? "invalid_withdrawal" });
  }
  const settlement = await facilitator.settle(signed, requirements);
  if (!settlement.success) perAddress.refund(from.toLowerCase());
  return corsJson(settlement.success ? 200 : 502, settlement);
}
