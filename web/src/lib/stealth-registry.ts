// Publishing a seller's stealth meta-address in the standard ERC-6538 registry, without the seller paying gas: the
// wallet signs the registry's own EIP-712 entry and the Merx relayer submits it with registerKeysOnBehalf. The
// registry checks the signature itself, so the relayer can only ever publish what the wallet signed.

import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";
import { metaAddressBytes, registryEntryTypedData } from "../../sdk/src/private.ts";
import { parseStealthMetaAddress } from "../../sdk/src/stealth.ts";
import { envCount } from "./live/ai.ts";
import { TrialLimiter } from "./live/trial.ts";

export interface RegistryDeps {
  chainId: number;
  /** What the registry holds for the wallet now ("st:eth:0x…" or null) and its signature nonce. */
  read(registrant: Address): Promise<{ metaAddress: string | null; nonce: bigint }>;
  verify(registrant: Address, typed: ReturnType<typeof registryEntryTypedData>, signature: Hex): Promise<boolean>;
  /** Simulates, sends registerKeysOnBehalf and waits for it; returns the transaction hash. */
  write(registrant: Address, signature: Hex, metaAddress: Hex): Promise<Hex>;
  limiter: Pick<TrialLimiter, "take" | "refund">;
}

export type PublishResult =
  | { ok: true; transaction: Hex | null; metaAddress: string; alreadyPublished: boolean }
  | { ok: false; status: number; error: string; detail: string };

const refuse = (status: number, error: string, detail: string): PublishResult => ({ ok: false, status, error, detail });

export async function publishMetaAddress(body: unknown, deps: RegistryDeps): Promise<PublishResult> {
  const b = body as { registrant?: unknown; metaAddress?: unknown; signature?: unknown } | null;
  if (typeof b?.registrant !== "string" || !isAddress(b.registrant)) return refuse(400, "invalid_registrant", "Send the 0x address of the wallet that signed.");
  const meta = typeof b.metaAddress === "string" ? parseStealthMetaAddress(b.metaAddress) : null;
  if (!meta) return refuse(400, "invalid_meta_address", "Send a stealth meta-address (st:eth:0x…).");
  if (typeof b.signature !== "string" || !isHex(b.signature) || b.signature.length < 132) return refuse(400, "invalid_signature", "Send the wallet's EIP-712 signature.");
  const registrant = getAddress(b.registrant);
  const metaAddress = `st:eth:${metaAddressBytes(meta)}`;

  const current = await deps.read(registrant);
  if (current.metaAddress === metaAddress) return { ok: true, transaction: null, metaAddress, alreadyPublished: true };

  const typed = registryEntryTypedData(meta, current.nonce, deps.chainId);
  if (!(await deps.verify(registrant, typed, b.signature).catch(() => false))) {
    return refuse(400, "invalid_signature", "The signature does not match this wallet and meta-address. Sign again and resend.");
  }
  if (deps.limiter.take(registrant.toLowerCase()) === null) return refuse(429, "daily_limit", "Too many registry updates today. Try again tomorrow.");
  try {
    const transaction = await deps.write(registrant, b.signature, metaAddressBytes(meta));
    return { ok: true, transaction, metaAddress, alreadyPublished: false };
  } catch {
    deps.limiter.refund(registrant.toLowerCase());
    return refuse(502, "registry_write_failed", "The registry did not accept the update. Nothing was changed.");
  }
}

/** Registry updates per wallet and overall per UTC day; the relayer pays the gas. */
export const registryLimiter = () => new TrialLimiter(3, envCount(process.env.MERX_REGISTRY_DAILY, 200));
