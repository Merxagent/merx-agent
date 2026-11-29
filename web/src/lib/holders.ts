// Server side of the MERX holder benefits. Everything here is inert until NEXT_PUBLIC_MERX_TOKEN_ADDRESS is set:
// balances read as zero, nobody gets a holder allowance and every seller is on the standard tier.

import { formatUnits, getAddress, isAddress, parseAbi, recoverMessageAddress, type Address, type Hex } from "viem";
import { aiAllowance, holderPassMessage, sellerTier, utcDay, type SellerTier } from "./merx-terms.ts";

const ERC20 = parseAbi(["function balanceOf(address) view returns (uint256)", "function decimals() view returns (uint8)"]);
const CACHE_MS = 60_000;

export function merxToken(): Address | null {
  const raw = process.env.NEXT_PUBLIC_MERX_TOKEN_ADDRESS?.trim();
  return raw && isAddress(raw) ? getAddress(raw) : null;
}

/** Reads a wallet's MERX balance in base units. Injected in tests; production reads the chain. */
export type BalanceReader = (token: Address, holder: Address) => Promise<{ balance: bigint; decimals: number }>;

let defaultReader: BalanceReader | null = null;
let decimalsCache: number | null = null;

async function chainReader(): Promise<BalanceReader> {
  if (defaultReader) return defaultReader;
  const { getRuntime } = await import("./live/runtime.ts");
  const client = getRuntime().client;
  defaultReader = async (token, holder) => {
    decimalsCache ??= Number(await client.readContract({ address: token, abi: ERC20, functionName: "decimals" }));
    const balance = await client.readContract({ address: token, abi: ERC20, functionName: "balanceOf", args: [holder] });
    return { balance, decimals: decimalsCache };
  };
  return defaultReader;
}

const held = new Map<string, { at: number; value: number }>();

/** Whole MERX held by an address (cached for a minute). Zero before launch or when the chain cannot be read. */
export async function merxHeld(address: Address, read?: BalanceReader, now = Date.now()): Promise<number> {
  const token = merxToken();
  if (!token) return 0;
  const key = address.toLowerCase();
  const hit = held.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.value;
  try {
    const { balance, decimals } = await (read ?? (await chainReader()))(token, getAddress(address));
    const value = Math.floor(Number(formatUnits(balance, decimals)));
    held.set(key, { at: now, value });
    return value;
  } catch {
    return hit?.value ?? 0;
  }
}

export const holderAllowance = async (address: Address, read?: BalanceReader) => aiAllowance(await merxHeld(address, read));
export const sellerTierOf = async (address: Address, read?: BalanceReader): Promise<SellerTier> => sellerTier(await merxHeld(address, read));

// ---------- Holder pass: one signature a day proves which wallet is asking ----------

export { holderPassMessage, utcDay };

export interface HolderPass {
  address: string;
  day: string;
  signature: string;
}

/** The wallet a pass proves, or null when it is malformed, for another day, or signed by someone else. */
export async function verifyHolderPass(raw: string | null, now = Date.now()): Promise<Address | null> {
  if (!raw) return null;
  let pass: HolderPass;
  try {
    pass = JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
  } catch {
    return null;
  }
  if (!pass || typeof pass.address !== "string" || !isAddress(pass.address) || pass.day !== utcDay(now) || typeof pass.signature !== "string") return null;
  try {
    const signer = await recoverMessageAddress({ message: holderPassMessage(getAddress(pass.address), pass.day), signature: pass.signature as Hex });
    return signer === getAddress(pass.address) ? signer : null;
  } catch {
    return null;
  }
}

// ---------- Daily counters with a limit that can differ per key ----------

/** Counts uses per key per UTC day against a limit given at each call (a holder's allowance, a seller's tier). */
export class DailyCounter {
  private day = "";
  private used = new Map<string, number>();
  private readonly now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private roll() {
    const day = utcDay(this.now());
    if (day !== this.day) {
      this.day = day;
      this.used.clear();
    }
  }

  remaining(key: string, limit: number): number {
    this.roll();
    return Math.max(0, limit - (this.used.get(key) ?? 0));
  }

  /** Takes one use. Returns the uses left after it, or null when the limit was already reached. */
  take(key: string, limit: number): number | null {
    this.roll();
    const n = this.used.get(key) ?? 0;
    if (n >= limit) return null;
    this.used.set(key, n + 1);
    return limit - n - 1;
  }

  refund(key: string) {
    this.roll();
    const n = this.used.get(key) ?? 0;
    if (n > 0) this.used.set(key, n - 1);
  }
}
