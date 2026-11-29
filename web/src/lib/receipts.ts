// Payment receipts kept in this browser only, so a person can find calls they paid for from the site.
// The chain is the source of truth: every receipt links to its settlement transaction.

export interface Receipt {
  skill: string;
  amount: string; // USDG, human-readable
  transaction: string;
  payer: string;
  at: number; // epoch ms
}

const KEY = "merx:receipts";
const MAX = 200;

export function loadReceipts(): Receipt[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((r) => r && typeof r.transaction === "string" && /^0x[0-9a-fA-F]{64}$/.test(r.transaction)) : [];
  } catch {
    return [];
  }
}

export function saveReceipt(receipt: Receipt) {
  try {
    const all = [receipt, ...loadReceipts().filter((r) => r.transaction !== receipt.transaction)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the receipt still has its on-chain record.
  }
}

export function clearReceipts() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
