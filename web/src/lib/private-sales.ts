// Private sales: hosted Studio agents can be paid to a stealth meta-address instead of a wallet. Every quote gets its
// own one-time address; the seller finds their payments by scanning the public announcements with their viewing key,
// and withdraws without holding ETH because the relayer submits the signed USDG transfer.
//
// The one-time address of a quote is derived from MERX_STEALTH_SECRET and a nonce carried in the quote, so the paid
// retry recomputes the same address without any stored state, and nobody can make Merx pay to an address of their own.

import { privateQuote as sdkPrivateQuote, type PrivateQuote } from "../../sdk/src/private.ts";
import { parseStealthMetaAddress, type StealthAnnouncement, type StealthMeta } from "../../sdk/src/stealth.ts";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { SITE_URL } from "./site.ts";
import { readJson, updateDoc } from "./store.ts";

const MONTH = /^\d{4}-\d{2}$/;

export type { PrivateQuote };

export interface StoredAnnouncement extends StealthAnnouncement {
  at: number;
  transaction: string;
  /** The transaction that published this announcement through the standard ERC-5564 Announcer, once sent. */
  onchainTx?: string;
  /** What the buyer paid, in USDG, once settled. Only totals across all sellers are ever shown. */
  amount?: string;
}

function secret(): Hex | null {
  const s = process.env.MERX_STEALTH_SECRET?.trim();
  return s && /^0x[0-9a-fA-F]{64}$/.test(s) ? (s as Hex) : null;
}

export const privateSalesEnabled = () => secret() !== null;

/** Parses the seller part of a hosted endpoint path when it is a stealth meta-address. */
export function metaFromPath(segment: string): StealthMeta | null {
  return parseStealthMetaAddress(decodeURIComponent(segment));
}

/**
 * The seller of a Merx-hosted agent endpoint (…/api/studio/x402/{id}/{seller}): a wallet address, or a stealth
 * meta-address for private sales. Null for any URL that is not a hosted agent on this site.
 */
export function hostedSeller(endpoint: string): { kind: "wallet"; address: Address } | { kind: "private"; meta: StealthMeta } | null {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return null;
  }
  if (url.origin !== new URL(SITE_URL).origin) return null;
  const m = url.pathname.match(/^\/api\/studio\/x402\/[a-z0-9]{10}\/([^/]+)$/);
  if (!m) return null;
  if (isAddress(m[1])) return { kind: "wallet", address: getAddress(m[1]) };
  const meta = metaFromPath(m[1]);
  return meta ? { kind: "private", meta } : null;
}

/** The meta-address of a Merx-hosted private endpoint (…/api/studio/x402/{id}/st:eth:0x…), or null for any other URL. */
export function privateEndpointMeta(endpoint: string): StealthMeta | null {
  const seller = hostedSeller(endpoint);
  return seller?.kind === "private" ? seller.meta : null;
}

export const metaKey = (meta: StealthMeta) => `${meta.spendingPublicKey}${meta.viewingPublicKey.slice(2)}`;

/** The one-time payment address for a quote. A missing or malformed nonce starts a new quote. */
export function privateQuote(meta: StealthMeta, nonce?: unknown): PrivateQuote {
  const key = secret();
  if (!key) throw new Error("Private sales are not configured");
  return sdkPrivateQuote(meta, key, nonce);
}

const monthOf = (at: number) => new Date(at).toISOString().slice(0, 7);
const monthDoc = (month: string) => `private/announcements/${month}.json`;
const INDEX_DOC = "private/index.json";

/**
 * Records a private payment address. It is written before settlement, so a payment can never land on an address the
 * seller has no announcement for; the transaction is filled in once settled. Announcements are public by design:
 * only the seller's viewing key links them to the seller.
 */
export async function announce(a: StealthAnnouncement, transaction = "", at = Date.now(), amount?: string) {
  const address = a.stealthAddress.toLowerCase();
  const index = await readJson<Record<string, string>>(INDEX_DOC, {});
  const month = index[address] ?? monthOf(at);
  await updateDoc<{ items: StoredAnnouncement[] }>(monthDoc(month), { items: [] }, (doc) => {
    const existing = doc.items.find((x) => x.stealthAddress.toLowerCase() === address);
    if (existing) {
      if (!transaction || existing.transaction) return null;
      existing.transaction = transaction;
      if (amount) existing.amount = amount;
      return doc;
    }
    doc.items.push({ stealthAddress: a.stealthAddress, ephemeralPublicKey: a.ephemeralPublicKey, viewTag: a.viewTag, at, transaction, ...(amount ? { amount } : {}) });
    return doc;
  });
  if (!index[address]) await updateDoc<Record<string, string>>(INDEX_DOC, {}, (i) => (i[address] ? null : { ...i, [address]: month }));
}

/** Announcements from a month onwards (default: the last twelve months), oldest first. */
export async function listAnnouncements(from?: string, now = Date.now()): Promise<StoredAnnouncement[]> {
  const start = from && MONTH.test(from) ? from : monthOf(now - 365 * 86_400_000);
  const months: string[] = [];
  for (let d = new Date(`${start}-01T00:00:00Z`); monthOf(d.getTime()) <= monthOf(now) && months.length < 36; d.setUTCMonth(d.getUTCMonth() + 1)) {
    months.push(monthOf(d.getTime()));
  }
  const docs = await Promise.all(months.map((m) => readJson<{ items: StoredAnnouncement[] }>(monthDoc(m), { items: [] })));
  return docs.flatMap((d) => d.items);
}

/**
 * Totals across every seller's private sales: how many settled and what buyers paid. The market stays verifiable
 * while no single seller's earnings are shown. Sales from before amounts were recorded count toward `sales` only.
 */
export async function privateTotals(): Promise<{ sales: number; volume: string }> {
  const settled = (await listAnnouncements()).filter((a) => a.transaction);
  const units = settled.reduce((n, a) => n + Math.round(Number(a.amount ?? 0) * 1_000_000), 0);
  return { sales: settled.length, volume: (units / 1_000_000).toFixed(3) };
}

/** Notes that an announcement is now published on-chain, so it is not sent again. */
export async function markAnnouncedOnchain(stealthAddress: string, onchainTx: string) {
  const address = stealthAddress.toLowerCase();
  const month = (await readJson<Record<string, string>>(INDEX_DOC, {}))[address];
  if (!month) return;
  await updateDoc<{ items: StoredAnnouncement[] }>(monthDoc(month), { items: [] }, (doc) => {
    const item = doc.items.find((x) => x.stealthAddress.toLowerCase() === address);
    if (!item || item.onchainTx) return null;
    item.onchainTx = onchainTx;
    return doc;
  });
}

/** Whether an address is one of the one-time addresses Merx announced. Only those can withdraw through the relayer. */
export async function isAnnounced(address: Address): Promise<boolean> {
  const index = await readJson<Record<string, string>>(INDEX_DOC, {});
  return !!index[address.toLowerCase()];
}

type BalanceReader = (address: Address) => Promise<bigint | null>;

const BALANCES_TTL_MS = 30_000;
const BALANCE_BATCH = 20;
let balancesCache: { at: number; value: Promise<Record<string, string | null>> } | null = null;

/**
 * USDG balances of every announced one-time address, for browsers that cannot reach the chain's RPC. The same list
 * goes to everyone and each browser picks out its own addresses with the viewing key, so Merx never learns which
 * addresses belong to the same seller. Cached briefly so a burst of visitors costs one round of reads.
 */
export function announcedBalances(read: BalanceReader, now = Date.now()): Promise<Record<string, string | null>> {
  if (balancesCache && now - balancesCache.at < BALANCES_TTL_MS) return balancesCache.value;
  const value = (async () => {
    const addresses = [...new Set((await listAnnouncements()).map((a) => getAddress(a.stealthAddress)))];
    const balances: Record<string, string | null> = {};
    for (let i = 0; i < addresses.length; i += BALANCE_BATCH) {
      await Promise.all(
        addresses.slice(i, i + BALANCE_BATCH).map(async (address) => {
          const v = await read(address).catch(() => null);
          balances[address] = v === null ? null : v.toString();
        }),
      );
    }
    return balances;
  })();
  balancesCache = { at: now, value };
  // A failed round is not kept, so the next visitor retries.
  value.catch(() => {
    if (balancesCache?.value === value) balancesCache = null;
  });
  return value;
}

/** For tests. */
export function resetBalancesCache() {
  balancesCache = null;
}

/** The stored announcement of a one-time address, or null when it was never announced. */
export async function findAnnouncement(address: string): Promise<StoredAnnouncement | null> {
  const lower = address.toLowerCase();
  const month = (await readJson<Record<string, string>>(INDEX_DOC, {}))[lower];
  if (!month) return null;
  const { items } = await readJson<{ items: StoredAnnouncement[] }>(monthDoc(month), { items: [] });
  return items.find((x) => x.stealthAddress.toLowerCase() === lower) ?? null;
}
