// Sales ledger behind the seller dashboard and the leaderboard. A sale is recorded only when the chain shows it: a successful
// transaction in which an EIP-3009 authorization (how x402 settles) moved the skill's exact price in USDG to its pay-to address.

import { decodeEventLog, erc20Abi, formatUnits, getAddress, parseUnits, toEventSelector, type Address, type Hex, type PublicClient } from "viem";
import { skillByKey } from "./data.ts";
import { findListing, HIDE_AFTER_FAILURES, LISTINGS_DOC, type Listing } from "./listings.ts";
import { MERX_SPLITTER, SPLITTER_ABI } from "./contracts.ts";
import { ONCHAIN_QUEUE_DOC, type OnchainQueue } from "./onchain-queue.ts";
import { readJson, updateDoc } from "./store.ts";

const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const AUTHORIZATION_USED = toEventSelector("AuthorizationUsed(address,bytes32)");
const DAY_MS = 86_400_000;

export const KEEP_SALES = 5_000;
export const KEEP_BUYERS = 1_000;
export const BOARD_DOC = "sales/board.json";
export const RECENT_DOC = "sales/recent.json";
export const KEEP_RECENT = 50;
export const salesPath = (payTo: string) => `sales/${payTo.toLowerCase()}.json`;

export interface Sale {
  id: string; // `${tx}:${logIndex}`, so a payment is never counted twice
  tx: Hex;
  skill: string; // a Merx Agent skill key ("warden/injection-scan") or an independent listing id
  payer: Address;
  amount: string; // USDG
  at: number; // block time, ms
}

/** What a sale is checked against: who must be paid, and how much. */
export interface SaleTarget {
  skill: string;
  name: string;
  seller: string;
  payTo: Address;
  price: string; // USDG
  href: string;
  kind: "merx" | "independent";
}

export interface BoardEntry extends Omit<SaleTarget, "price"> {
  calls: number;
  revenue: string; // USDG
  buyers: string[]; // lowercased payer addresses, capped
  last: number;
}

export interface Board {
  skills: Record<string, BoardEntry>;
}

export function merxTarget(key: string, payTo: Address | null): SaleTarget | null {
  const s = skillByKey[key];
  if (!s || !payTo) return null;
  return { skill: key, name: s.name, seller: s.agentName, payTo, price: String(s.price.amount), href: `/agents/${s.agentId}#${s.id}`, kind: "merx" };
}

export function listingTarget(l: Listing): SaleTarget {
  return { skill: l.id, name: l.name, seller: l.agentName, payTo: l.payTo, price: l.price, href: `/listing/${l.id}`, kind: "independent" };
}

export async function resolveTarget(skill: string, merxPayTo: Address | null, find = findListing): Promise<SaleTarget | null> {
  if (typeof skill !== "string" || skill.length > 120) return null;
  if (skill.includes("/")) return merxTarget(skill, merxPayTo);
  const listing = await find(skill);
  return listing ? listingTarget(listing) : null;
}

type Reader = Pick<PublicClient, "getTransactionReceipt" | "getBlock">;

export async function verifySale(target: SaleTarget, tx: string, client: Reader): Promise<{ ok: true; sale: Sale } | { ok: false; error: string }> {
  if (typeof tx !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(tx)) return { ok: false, error: "tx must be a transaction hash" };
  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash: tx as Hex });
  } catch {
    return { ok: false, error: "transaction_not_found" };
  }
  if (receipt.status !== "success") return { ok: false, error: "transaction_failed" };

  const usdgLogs = receipt.logs.filter((l) => l.address.toLowerCase() === USDG.toLowerCase());
  // Payers whose signed authorization was used in this transaction. A plain transfer does not count as a sale.
  const authorizers = new Set(
    usdgLogs.filter((l) => l.topics[0]?.toLowerCase() === AUTHORIZATION_USED && l.topics[1]).map((l) => `0x${l.topics[1]!.slice(26)}`.toLowerCase()),
  );
  const units = parseUnits(target.price, 6);
  // A hosted agent is paid to MerxSplitter, which forwards the seller's share in the same transaction. That payment
  // counts for this seller only when the splitter's own Split event in the transaction names them.
  const splitForSeller = receipt.logs.some((l) => {
    if (l.address.toLowerCase() !== MERX_SPLITTER.toLowerCase()) return false;
    try {
      const e = decodeEventLog({ abi: SPLITTER_ABI, data: l.data, topics: l.topics });
      return e.eventName === "Split" && getAddress(e.args.seller) === getAddress(target.payTo);
    } catch {
      return false;
    }
  });
  const paidTo = (to: Address) => getAddress(to) === getAddress(target.payTo) || (splitForSeller && getAddress(to) === MERX_SPLITTER);
  for (const log of usdgLogs) {
    let e;
    try {
      e = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics });
    } catch {
      continue;
    }
    if (e.eventName !== "Transfer") continue;
    if (!paidTo(e.args.to) || e.args.value !== units || !authorizers.has(e.args.from.toLowerCase())) continue;
    let at = Date.now();
    try {
      at = Number((await client.getBlock({ blockNumber: receipt.blockNumber })).timestamp) * 1000;
    } catch {
      // The receipt already proves the payment; fall back to the time it was recorded.
    }
    const hash = tx.toLowerCase() as Hex;
    return { ok: true, sale: { id: `${hash}:${log.logIndex}`, tx: hash, skill: target.skill, payer: getAddress(e.args.from), amount: formatUnits(units, 6), at } };
  }
  return { ok: false, error: "no_matching_payment" };
}

const addUnits = (a: string, b: string) => formatUnits(parseUnits(a, 6) + parseUnits(b, 6), 6);

/** Adds a verified sale to the seller's ledger and the leaderboard. Returns false when it was already recorded. */
/**
 * Wallets the operator uses to test the payment path (MERX_TEST_BUYERS, comma separated). Their purchases are real
 * settlements and are counted, and every public number that includes them says so.
 */
export function testBuyers(): Set<string> {
  return new Set(
    (process.env.MERX_TEST_BUYERS ?? "")
      .split(",")
      .map((a) => a.trim().toLowerCase())
      .filter(Boolean),
  );
}

export async function recordSale(target: SaleTarget, sale: Sale): Promise<boolean> {
  let added = false;
  await updateDoc<{ sales: Sale[] }>(salesPath(target.payTo), { sales: [] }, (doc) => {
    if (doc.sales.some((s) => s.id === sale.id)) return null;
    added = true;
    doc.sales = [...doc.sales, sale].sort((a, b) => b.at - a.at).slice(0, KEEP_SALES);
    return doc;
  });
  if (!added) return false;
  // Every verified public sale is also written to the on-chain MerxRegistry, in batches (see onchain.ts).
  await updateDoc<OnchainQueue>(ONCHAIN_QUEUE_DOC, { calls: [] }, (q) => {
    if (q.calls.some((c) => c.id === sale.id)) return null;
    q.calls.push({ id: sale.id, skill: target.skill, payer: sale.payer, payTo: target.payTo, amount: sale.amount, tx: sale.tx });
    return q;
  });
  await updateDoc<Board>(BOARD_DOC, { skills: {} }, (board) => {
    const info = { skill: target.skill, name: target.name, seller: target.seller, payTo: target.payTo, href: target.href, kind: target.kind };
    const e: BoardEntry = board.skills[target.skill] ?? { ...info, calls: 0, revenue: "0", buyers: [], last: 0 };
    const payer = sale.payer.toLowerCase();
    board.skills[target.skill] = {
      ...e,
      ...info,
      calls: e.calls + 1,
      revenue: addUnits(e.revenue, sale.amount),
      buyers: e.buyers.includes(payer) || e.buyers.length >= KEEP_BUYERS ? e.buyers : [...e.buyers, payer],
      last: Math.max(e.last, sale.at),
    };
    return board;
  });
  await updateDoc<{ sales: FeedItem[] }>(RECENT_DOC, { sales: [] }, (doc) => {
    if (doc.sales.some((x) => x.id === sale.id)) return null;
    const item: FeedItem = { ...sale, name: target.name, seller: target.seller, href: target.href, kind: target.kind };
    doc.sales = [item, ...doc.sales].sort((a, b) => b.at - a.at).slice(0, KEEP_RECENT);
    return doc;
  });
  return true;
}

// ---------- Public activity and leaderboard ----------

/** A verified sale with what the feed needs to show it. Buyer addresses are public on-chain already. */
export interface FeedItem extends Sale {
  name: string;
  seller: string;
  href: string;
  kind: "merx" | "independent";
}

export const loadRecent = async (limit = 20) => (await readJson<{ sales: FeedItem[] }>(RECENT_DOC, { sales: [] })).sales.slice(0, limit);

export interface SkillRank {
  rank: number;
  skill: string;
  name: string;
  seller: string;
  href: string;
  kind: "merx" | "independent";
  buyers: number;
  calls: number;
  revenue: string;
  last: number;
}

export interface SellerRank {
  rank: number;
  seller: string;
  payTo: Address;
  kind: "merx" | "independent";
  skills: number;
  buyers: number;
  calls: number;
  revenue: string;
  last: number;
}

/** Skills and sellers ranked by distinct paying buyers, then paid calls: breadth of demand beats one heavy user. */
export function rankBoard(board: Board): { skills: SkillRank[]; sellers: SellerRank[] } {
  const entries = Object.values(board.skills).filter((e) => e.calls > 0);
  const skills = entries
    .sort((a, b) => b.buyers.length - a.buyers.length || b.calls - a.calls || b.last - a.last)
    .map((e, i) => ({
      rank: i + 1,
      skill: e.skill,
      name: e.name,
      seller: e.seller,
      href: e.href,
      kind: e.kind,
      buyers: e.buyers.length,
      calls: e.calls,
      revenue: e.revenue,
      last: e.last,
    }));
  const groups = new Map<string, { seller: string; payTo: Address; kind: SellerRank["kind"]; skills: number; buyers: Set<string>; calls: number; units: bigint; last: number }>();
  for (const e of entries) {
    // Merx Agent's own agents share one pay-to address but are listed as separate sellers.
    const key = `${e.payTo.toLowerCase()}:${e.seller}`;
    const g = groups.get(key) ?? { seller: e.seller, payTo: e.payTo, kind: e.kind, skills: 0, buyers: new Set<string>(), calls: 0, units: BigInt(0), last: 0 };
    g.skills++;
    e.buyers.forEach((b) => g.buyers.add(b));
    g.calls += e.calls;
    g.units += parseUnits(e.revenue, 6);
    g.last = Math.max(g.last, e.last);
    groups.set(key, g);
  }
  const sellers = [...groups.values()]
    .sort((a, b) => b.buyers.size - a.buyers.size || b.calls - a.calls || b.last - a.last)
    .map((g, i) => ({
      rank: i + 1,
      seller: g.seller,
      payTo: g.payTo,
      kind: g.kind,
      skills: g.skills,
      buyers: g.buyers.size,
      calls: g.calls,
      revenue: formatUnits(g.units, 6),
      last: g.last,
    }));
  return { skills, sellers };
}

// ---------- Dashboard ----------

export interface SkillStats {
  skill: string;
  name: string;
  seller: string;
  href: string;
  kind: "merx" | "independent";
  price: string;
  calls: number;
  revenue: string;
  buyers: number;
  last: number | null;
  share: number; // of the seller's revenue, 0..1
  status: "live" | "failing" | "removed";
  rating: { average: number; count: number } | null;
}

export interface Dashboard {
  address: Address;
  totals: { revenue: string; calls: number; buyers: number; last7: string; prev7: string; average: string };
  daily: { day: string; revenue: string; calls: number }[];
  skills: SkillStats[];
  recent: (Sale & { name: string; href: string | null })[];
}

const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Pure aggregation over a seller's sales, so it can be tested without a store. */
export function summarize(
  address: Address,
  sales: Sale[],
  targets: (SaleTarget & { status: SkillStats["status"]; rating?: SkillStats["rating"] })[],
  now = Date.now(),
  days = 30,
): Dashboard {
  const sum = (list: Sale[]) => list.reduce((t, s) => t + parseUnits(s.amount, 6), BigInt(0));
  const total = sum(sales);
  const byTarget = new Map(targets.map((t) => [t.skill, t]));
  // Sales for listings that no longer exist still count; they are shown as removed.
  for (const s of sales) {
    if (!byTarget.has(s.skill)) byTarget.set(s.skill, { skill: s.skill, name: "Removed listing", seller: "", payTo: address, price: s.amount, href: "", kind: "independent", status: "removed" });
  }

  const skills: SkillStats[] = [...byTarget.values()].map((t) => {
    const own = sales.filter((s) => s.skill === t.skill);
    const revenue = sum(own);
    return {
      skill: t.skill,
      name: t.name,
      seller: t.seller,
      href: t.href,
      kind: t.kind,
      price: t.price,
      calls: own.length,
      revenue: formatUnits(revenue, 6),
      buyers: new Set(own.map((s) => s.payer.toLowerCase())).size,
      last: own.length ? Math.max(...own.map((s) => s.at)) : null,
      share: total > BigInt(0) ? Number((revenue * BigInt(10_000)) / total) / 10_000 : 0,
      status: t.status,
      rating: t.rating ?? null,
    };
  });
  skills.sort((a, b) => Number(parseUnits(b.revenue, 6) - parseUnits(a.revenue, 6)) || b.calls - a.calls || a.name.localeCompare(b.name));

  const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
  const daily = Array.from({ length: days }, (_, i) => {
    const day = dayKey(today - (days - 1 - i) * DAY_MS);
    const own = sales.filter((s) => dayKey(s.at) === day);
    return { day, revenue: formatUnits(sum(own), 6), calls: own.length };
  });
  const within = (from: number, to: number) => sales.filter((s) => s.at > now - from * DAY_MS && s.at <= now - to * DAY_MS);

  return {
    address,
    totals: {
      revenue: formatUnits(total, 6),
      calls: sales.length,
      buyers: new Set(sales.map((s) => s.payer.toLowerCase())).size,
      last7: formatUnits(sum(within(7, 0)), 6),
      prev7: formatUnits(sum(within(14, 7)), 6),
      average: sales.length ? formatUnits(total / BigInt(sales.length), 6) : "0",
    },
    daily,
    skills,
    recent: sales.slice(0, 25).map((s) => {
      const t = byTarget.get(s.skill);
      return { ...s, name: t?.name ?? s.skill, href: t?.href || null };
    }),
  };
}

/** Everything the dashboard shows for one pay-to address. */
export async function sellerDashboard(
  address: Address,
  opts: { merxPayTo: Address | null; ratings?: (skill: string) => Promise<SkillStats["rating"]>; now?: number },
): Promise<Dashboard> {
  const [{ sales }, { listings }] = await Promise.all([
    readJson<{ sales: Sale[] }>(salesPath(address), { sales: [] }),
    readJson<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] }),
  ]);
  const targets: Parameters<typeof summarize>[2] = [];
  if (opts.merxPayTo && getAddress(opts.merxPayTo) === getAddress(address)) {
    for (const key of Object.keys(skillByKey)) {
      const t = merxTarget(key, opts.merxPayTo)!;
      targets.push({ ...t, status: "live", rating: (await opts.ratings?.(key)) ?? null });
    }
  }
  for (const l of listings) {
    if (getAddress(l.payTo) !== getAddress(address)) continue;
    targets.push({ ...listingTarget(l), status: l.failures >= HIDE_AFTER_FAILURES ? "failing" : "live" });
  }
  return summarize(address, sales, targets, opts.now);
}

export const loadBoard = () => readJson<Board>(BOARD_DOC, { skills: {} });

// ---------- Usage per skill ----------

export interface Usage {
  buyers: number;
  calls: number;
  last: number | null;
}

/** Unique buyers, paid calls and the latest call per skill over the last `days` days. */
export function usageBySkill(sales: Sale[], days = 30, now = Date.now()): Record<string, Usage> {
  const since = now - days * DAY_MS;
  const out: Record<string, Usage & { payers: Set<string> }> = {};
  for (const s of sales) {
    if (s.at <= since || s.at > now) continue;
    const u = (out[s.skill] ??= { buyers: 0, calls: 0, last: null, payers: new Set() });
    u.calls++;
    u.payers.add(s.payer.toLowerCase());
    u.last = Math.max(u.last ?? 0, s.at);
  }
  return Object.fromEntries(Object.entries(out).map(([k, { payers, calls, last }]) => [k, { buyers: payers.size, calls, last }]));
}

export async function usageFor(payTo: Address | null, days = 30, now = Date.now()): Promise<Record<string, Usage>> {
  if (!payTo) return {};
  const { sales } = await readJson<{ sales: Sale[] }>(salesPath(payTo), { sales: [] });
  return usageBySkill(sales, days, now);
}
