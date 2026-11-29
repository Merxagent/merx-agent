// What holding MERX gives, in one place: the token page shows these numbers and the market enforces them.

// Thresholds are in whole tokens against a supply of 1,000,000,000 MERX: 500,000 is 0.05% of supply.
export const MERX_TERMS = {
  /** Percent off the USDG price of Merx's own skills when paid in MERX. */
  discountPercent: 10,
  /** Free AI calls a day for every `aiStep` MERX held, up to `aiMax`. */
  aiPerStep: 3,
  aiStep: 500_000,
  aiMax: 30,
} as const;

/** 500000 → "500K", 5000000 → "5M". */
export const compactTokens = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("en-US")}M` : n >= 1_000 ? `${(n / 1_000).toLocaleString("en-US")}K` : n.toLocaleString("en-US");

export type SellerTierId = "none" | "holder" | "pro";

export interface SellerTier {
  id: SellerTierId;
  label: string;
  /** Whole MERX held by the wallet that owns the listing. */
  minHeld: number;
  /** Calls a day for agents Merx hosts for this seller. */
  hostedPerDay: number;
  /** Percent off the skills cost Merx keeps from each sale of a hosted agent. */
  feeDiscountPercent: number;
  perks: string;
}

export const SELLER_TIERS: SellerTier[] = [
  { id: "none", label: "Standard", minHeld: 0, hostedPerDay: 2_000, feeDiscountPercent: 0, perks: "Listed on the market; hosted agents take up to 2,000 calls a day" },
  { id: "holder", label: "Holder", minHeld: 1_000_000, hostedPerDay: 5_000, feeDiscountPercent: 10, perks: "10% off the skills cost of every sale, holder badge, ranked above other listings, up to 5,000 calls a day" },
  { id: "pro", label: "Holder Pro", minHeld: 5_000_000, hostedPerDay: 20_000, feeDiscountPercent: 25, perks: "25% off the skills cost of every sale, featured at the top of the market, ranked first, up to 20,000 calls a day" },
];

/** A hosted agent must leave its seller at least this much per call, in USDG, after the skills cost. */
export const MIN_SELLER_MARGIN = 0.001;

/** The skills cost Merx keeps from one sale, in USDG base units (6 decimals), after the seller's tier discount. */
export function hostedFeeUnits(skillsCost: number, tier: SellerTier): bigint {
  const units = Math.round(skillsCost * 1_000_000);
  return BigInt(Math.max(0, Math.round((units * (100 - tier.feeDiscountPercent)) / 100)));
}

/** Free AI calls a day for a holding of `held` whole tokens. */
export function aiAllowance(held: number): number {
  if (!(held > 0)) return 0;
  return Math.min(MERX_TERMS.aiMax, Math.floor(held / MERX_TERMS.aiStep) * MERX_TERMS.aiPerStep);
}

/** The seller tier for a holding of `held` whole tokens. */
export function sellerTier(held: number): SellerTier {
  return [...SELLER_TIERS].reverse().find((t) => held >= t.minHeld) ?? SELLER_TIERS[0];
}

export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

/** The message a holder signs once a day so the market can check their MERX balance. `address` is checksummed. */
export function holderPassMessage(address: string, day: string) {
  return `Merx Agent holder pass\nAddress: ${address}\nDay: ${day}\n\nSigning proves you own this wallet. It moves no funds.`;
}
