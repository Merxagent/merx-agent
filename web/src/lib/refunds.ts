// Sales a self-funding agent has refunded, so each sale is refunded at most once. Kept by transaction hash.

import type { Hex } from "viem";
import { updateDoc } from "./store.ts";

const DOC = "refunds/claimed.json";
const KEEP = 20_000;

export async function claimRefund(sale: Hex): Promise<boolean> {
  let claimed = false;
  await updateDoc<{ sales: string[] }>(DOC, { sales: [] }, (doc) => {
    const key = sale.toLowerCase();
    if (doc.sales.includes(key)) return null;
    claimed = true;
    return { sales: [...doc.sales, key].slice(-KEEP) };
  });
  return claimed;
}

/** Frees a claim whose refund did not settle, so it can be tried again. */
export async function releaseRefund(sale: Hex): Promise<void> {
  await updateDoc<{ sales: string[] }>(DOC, { sales: [] }, (doc) => {
    const key = sale.toLowerCase();
    return doc.sales.includes(key) ? { sales: doc.sales.filter((s) => s !== key) } : null;
  });
}
