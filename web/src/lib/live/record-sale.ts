// Server-only: checks a settlement on-chain and adds it to the sales ledger.

import { isPrivateCall } from "../buyer-privacy.ts";
import { recordSale, resolveTarget, verifySale } from "../sales.ts";
import { getRuntime } from "./runtime.ts";

export async function recordSettledSale(skill: string, tx: string): Promise<{ ok: true; added: boolean } | { ok: false; error: string }> {
  // A buyer's private call stays off the public record, whoever reports it.
  if (await isPrivateCall(tx)) return { ok: false, error: "private_call" };
  const { client, status } = getRuntime();
  const target = await resolveTarget(skill, status.payTo);
  if (!target) return { ok: false, error: "unknown_skill" };
  const verified = await verifySale(target, tx, client);
  if (!verified.ok) return verified;
  return { ok: true, added: await recordSale(target, verified.sale) };
}
