// Server-only: checks a settlement on-chain and adds it to the sales ledger.

import { recordSale, resolveTarget, verifySale } from "../sales.ts";
import { getRuntime } from "./runtime.ts";

export async function recordSettledSale(skill: string, tx: string): Promise<{ ok: true; added: boolean } | { ok: false; error: string }> {
  const { client, status } = getRuntime();
  const target = await resolveTarget(skill, status.payTo);
  if (!target) return { ok: false, error: "unknown_skill" };
  const verified = await verifySale(target, tx, client);
  if (!verified.ok) return verified;
  return { ok: true, added: await recordSale(target, verified.sale) };
}
