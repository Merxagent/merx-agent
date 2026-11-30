// Paying for Merx's own skills in $MERX, at a discount on the USDG price. The MERX amount comes from the token's main
// Uniswap v4 pool (MERX/ETH) and the 30-minute average of the deepest ETH/USDG pool, and is paid through Permit2 and
// the canonical x402 proxy, which can only send it to Merx's treasury.
//
// A thin pool can be pushed for a moment. A higher MERX price would make a call cheaper in MERX, so the price used is
// the lower of the current one and the median of the last 15 minutes: pushing the price up buys nothing.

import { createHmac } from "node:crypto";
import { encodeAbiParameters, getAddress, keccak256, parseAbi, type Address, type Hex, type PublicClient } from "viem";
import type { PaymentRequirements } from "../../sdk/src/types.ts";
import { MERX_TERMS } from "./merx-terms.ts";

export const MERX_POOL = {
  /** Uniswap v4 PoolManager on Robinhood Chain. */
  poolManager: "0x8366a39cc670b4001a1121b8f6a443a643e40951" as Address,
  /** The MERX/ETH pool with the most liquidity; ETH is currency0, MERX currency1. */
  poolId: "0x28d43dc02193ee20fdc805b2349057881b54ea11c34df6eafb26402ee4d0077c" as Hex,
  /** Uniswap v3 WETH/USDG, the deepest ETH market on the chain; token0 WETH (18 decimals), token1 USDG (6). */
  ethUsdg: "0x52e65B17fB6E5BA00Ed806f37Afcd2DaA50271Ca" as Address,
};

const V4 = parseAbi(["function extsload(bytes32 slot) view returns (bytes32)"]);
const V3 = parseAbi(["function observe(uint32[] secondsAgos) view returns (int56[] tickCumulatives, uint160[] secondsPerLiquidityCumulativeX128s)"]);
const POOLS_SLOT = BigInt(6);
const TWAP_SECONDS = 1_800;
const WINDOW_MS = 15 * 60_000;
const QUOTE_SECONDS = 600;

export type PriceReader = Pick<PublicClient, "readContract">;

/** MERX per ETH from the v4 pool's current price. */
async function merxPerEth(client: PriceReader): Promise<number> {
  const slot = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "uint256" }], [MERX_POOL.poolId, POOLS_SLOT]));
  const word = await client.readContract({ address: MERX_POOL.poolManager, abi: V4, functionName: "extsload", args: [slot] });
  const sqrtPriceX96 = BigInt(word) & ((BigInt(1) << BigInt(160)) - BigInt(1));
  if (sqrtPriceX96 === BigInt(0)) throw new Error("MERX pool not initialised");
  const ratio = Number(sqrtPriceX96) / 2 ** 96;
  return ratio * ratio; // currency1 per currency0, both 18 decimals
}

/** USDG per ETH, averaged over the last 30 minutes. */
async function ethUsdg(client: PriceReader): Promise<number> {
  const [ticks] = await client.readContract({ address: MERX_POOL.ethUsdg, abi: V3, functionName: "observe", args: [[TWAP_SECONDS, 0]] });
  const tick = Number(ticks[1] - ticks[0]) / TWAP_SECONDS;
  return 1.0001 ** tick * 1e12; // token1 per token0, adjusted for 6 vs 18 decimals
}

const samples: { at: number; usd: number }[] = [];
let cached: { at: number; usd: number } | null = null;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** The USD price of one MERX used for quotes, or null when the pools cannot be read. Cached for 30 seconds. */
export async function merxUsdPrice(client: PriceReader, now = Date.now()): Promise<number | null> {
  if (cached && now - cached.at < 30_000) return cached.usd;
  try {
    const [perEth, eth] = await Promise.all([merxPerEth(client), ethUsdg(client)]);
    const current = eth / perEth;
    if (!(current > 0) || !Number.isFinite(current)) return null;
    samples.push({ at: now, usd: current });
    while (samples.length && samples[0].at < now - WINDOW_MS) samples.shift();
    const usd = Math.min(current, median(samples.map((s) => s.usd)));
    cached = { at: now, usd };
    return usd;
  } catch {
    return null;
  }
}

export interface MerxQuote {
  /** MERX in base units (18 decimals). */
  amount: string;
  /** The USDG price this quote discounts. */
  usdg: string;
  discountPercent: number;
  merxUsd: number;
  /** Unix seconds after which the quote is no longer honoured. */
  expires: number;
  mac: string;
}

/** The server secret that signs quotes. Without it MERX payments stay off, so no quote can be forged. */
const quoteKey = (): string | null => {
  const s = process.env.MERX_STEALTH_SECRET?.trim();
  return s && s.length >= 32 ? s : null;
};

const macOf = (key: string, skill: string, q: Omit<MerxQuote, "mac">) =>
  createHmac("sha256", `merx-quote:${key}`).update(`${skill}|${q.amount}|${q.usdg}|${q.discountPercent}|${q.expires}`).digest("hex");

/** A quote this server issued for this skill and price, still valid. Anything else is ignored and a new one is made. */
function honoured(key: string, skill: string, usdg: string, raw: unknown, now: number): MerxQuote | null {
  const q = raw as Partial<MerxQuote> | null;
  if (!q || typeof q.amount !== "string" || !/^\d{1,40}$/.test(q.amount) || q.usdg !== usdg || q.discountPercent !== MERX_TERMS.discountPercent) return null;
  if (typeof q.expires !== "number" || q.expires < now || q.expires > now + QUOTE_SECONDS || typeof q.mac !== "string" || typeof q.merxUsd !== "number") return null;
  const expected = macOf(key, skill, q as Omit<MerxQuote, "mac">);
  return expected === q.mac ? (q as MerxQuote) : null;
}

/** The MERX amount for a USDG price, with the discount, rounded up to whole base units. */
export function merxAmount(usdg: string, merxUsd: number): bigint {
  const usd = Number(usdg) * (1 - MERX_TERMS.discountPercent / 100);
  // Work in 1e-6 MERX steps to stay within floating-point precision, then scale to 18 decimals.
  // Rounded to 1e-9 first, so floating-point noise does not add a step.
  const micro = Math.ceil(Math.round((usd / merxUsd) * 1e9) / 1e3);
  return BigInt(micro) * BigInt(1e12);
}

/**
 * The Permit2 way to pay for a Merx skill in MERX, or null when the price cannot be read. On the paid retry the buyer's
 * echoed quote is honoured, so the amount signed is the amount verified.
 */
export async function merxRequirement(
  opts: { skill: string; usdg: string; payTo: Address; token: Address; network: string; client: PriceReader; payload?: unknown },
  now = Date.now(),
): Promise<PaymentRequirements | null> {
  const key = quoteKey();
  if (!key) return null;
  const seconds = Math.floor(now / 1000);
  const echoed = (opts.payload as { accepted?: { extra?: { merxQuote?: unknown } } } | null)?.accepted?.extra?.merxQuote;
  let quote = honoured(key, opts.skill, opts.usdg, echoed, seconds);
  if (!quote) {
    const usd = await merxUsdPrice(opts.client, now);
    if (usd === null) return null;
    const base = { amount: merxAmount(opts.usdg, usd).toString(), usdg: opts.usdg, discountPercent: MERX_TERMS.discountPercent, merxUsd: usd, expires: seconds + QUOTE_SECONDS };
    quote = { ...base, mac: macOf(key, opts.skill, base) };
  }
  return {
    scheme: "exact",
    network: opts.network,
    amount: quote.amount,
    asset: getAddress(opts.token),
    payTo: getAddress(opts.payTo),
    maxTimeoutSeconds: QUOTE_SECONDS,
    extra: { assetTransferMethod: "permit2", merxQuote: quote },
  };
}

/** For tests. */
export function resetMerxPrice() {
  samples.length = 0;
  cached = null;
}
