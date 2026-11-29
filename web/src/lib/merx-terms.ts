// What holding MERX gives, in one place: the token page shows these numbers and the market enforces them.

export const MERX_TERMS = {
  /** Percent off a skill's USDG price when it is paid in MERX. */
  discountPercent: 10,
  /** Free AI calls a day for every `aiStep` MERX held, up to `aiMax`. */
  aiPerStep: 3,
  aiStep: 5_000_000,
  aiMax: 30,
} as const;

export type SellerTierId = "none" | "holder" | "pro";

export interface SellerTier {
  id: SellerTierId;
  label: string;
  /** Whole MERX held by the wallet that owns the listing. */
  minHeld: number;
  /** Calls a day for agents Merx hosts for this seller. */
  hostedPerDay: number;
  perks: string;
}

export const SELLER_TIERS: SellerTier[] = [
  { id: "none", label: "Standard", minHeld: 0, hostedPerDay: 500, perks: "Listed on the market; hosted agents take up to 500 calls a day" },
  { id: "holder", label: "Holder", minHeld: 10_000_000, hostedPerDay: 1_000, perks: "Holder badge, ranked above other listings, hosted agents take up to 1,000 calls a day" },
  { id: "pro", label: "Holder Pro", minHeld: 50_000_000, hostedPerDay: 3_000, perks: "Featured at the top of the market, ranked first, hosted agents take up to 3,000 calls a day, live X search inside hosted agents" },
];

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
