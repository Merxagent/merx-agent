// Margin alerts: a paid watch on an address's Morpho loans. Every 10 minutes the scheduled job reads the loans and posts
// to the buyer's webhook when one gets close to liquidation, again if it gets worse, a reminder while it stays critical,
// and once when it recovers. Watchers who ask for it also hear about new stock markets as Morpho lists them.
//
// Every event is signed: X-Merx-Signature is "sha256=" and the HMAC-SHA256 of the raw body, keyed with the watch's
// secret (given once, when the watch is bought). Events also carry "text" and "content", so a Slack or Discord webhook
// URL shows them as messages with no code in between.

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Address, Hex } from "viem";
import { publicHttpsUrl, type Resolver } from "./listings.ts";
import type { ListedMarket } from "./live/margin-markets.ts";
import type { BorrowPosition } from "./live/margin.ts";
import { readJson, updateDoc } from "./store.ts";

export const WATCHES_DOC = "margin/watches.json";
export const WATCH_DAYS = 30;
export const MAX_WATCHES = 200;
/** A critical loan is re-announced this often while it stays critical. */
export const REMIND_MS = 6 * 3_600_000;
/** Markets an address uses are re-read from Morpho's logs this often (the slow part); positions are read every run. */
export const MARKETS_REFRESH_MS = 3_600_000;
/** A watch whose webhook keeps failing is paused after this many runs in a row (a day at one run per 10 minutes). */
export const MAX_FAILURES = 144;

export type AlertAt = "watch" | "at_risk";
export const RANK: Record<BorrowPosition["status"], number> = { no_debt: 0, safe: 0, unknown: -1, watch: 1, at_risk: 2, liquidatable: 3 };
const THRESHOLD: Record<AlertAt, number> = { watch: 1, at_risk: 2 };

export interface Watch {
  id: string;
  address: Address;
  webhook: string;
  alertAt: AlertAt;
  newMarkets: boolean;
  createdAt: number;
  expiresAt: number;
  marketIds: Hex[];
  marketIdsAt: number;
  /** Per market: the rank last announced and when. */
  notified: Record<string, { rank: number; at: number }>;
  failures: number;
  paused: boolean;
}

export type EventType = "margin.watch_started" | "margin.alert" | "margin.recovered" | "margin.new_market";

export interface WatchEvent {
  type: EventType;
  watchId: string;
  address: Address;
  at: string;
  expiresAt: string;
  text: string;
  content: string;
  [k: string]: unknown;
}

// ── Secrets and signatures ──

/** The watch's signing secret, derived from the server secret so it is never stored. */
export function watchSecret(id: string, serverSecret = process.env.MERX_STEALTH_SECRET?.trim()): string {
  if (!serverSecret) throw new Error("MERX_STEALTH_SECRET is not set, so watches cannot be signed");
  return createHmac("sha256", serverSecret).update(`merx-margin-watch:${id}`).digest("hex");
}

export const signBody = (secret: string, body: string) => `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

/** Checks a secret against a watch id in constant time. */
export function secretMatches(id: string, given: string, serverSecret?: string): boolean {
  const expected = Buffer.from(watchSecret(id, serverSecret));
  const got = Buffer.from(given);
  return got.length === expected.length && timingSafeEqual(got, expected);
}

// ── What to announce ──

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const STATUS_WORDS: Record<string, string> = { watch: "getting close to liquidation", at_risk: "close to liquidation", liquidatable: "past the liquidation limit: anyone can liquidate it now" };

function describe(p: BorrowPosition, address: Address): string {
  const sym = p.market.collateral.symbol;
  const parts = [`Margin: the ${sym} loan of ${short(address)} on Morpho is ${STATUS_WORDS[p.status] ?? p.status}.`];
  if (p.liquidationPriceUsdg !== null && p.market.priceUsdg !== null) parts.push(`Liquidation at ${p.liquidationPriceUsdg} USDG per ${sym}; the price is ${p.market.priceUsdg}.`);
  if (p.dropToLiquidationPercent !== null && p.status !== "liquidatable") parts.push(`It can fall ${p.dropToLiquidationPercent}% more before liquidation.`);
  parts.push(`Debt ${p.debtUsdg} USDG, loan-to-value ${p.ltvPercent}% (limit ${Math.round(p.market.lltv * 1000) / 10}%).`);
  if (p.market.oracle.stale) parts.push(`The oracle price is ${p.market.oracle.ageHours} hours old, so the real price may have moved.`);
  return parts.join(" ");
}

function positionFields(p: BorrowPosition) {
  return {
    status: p.status,
    market: { id: p.market.id, symbol: p.market.collateral.symbol, link: p.market.link, lltvPercent: Math.round(p.market.lltv * 10_000) / 100 },
    debtUsdg: p.debtUsdg,
    collateralAmount: p.collateralAmount,
    ltvPercent: p.ltvPercent,
    priceUsdg: p.market.priceUsdg,
    liquidationPriceUsdg: p.liquidationPriceUsdg,
    dropToLiquidationPercent: p.dropToLiquidationPercent,
    oracleStale: p.market.oracle.stale,
  };
}

export function event(watch: Pick<Watch, "id" | "address" | "expiresAt">, type: EventType, text: string, now: number, extra: Record<string, unknown> = {}): WatchEvent {
  return { type, watchId: watch.id, address: watch.address, at: new Date(now).toISOString(), expiresAt: new Date(watch.expiresAt).toISOString(), ...extra, text, content: text.slice(0, 1900) };
}

/**
 * The events a run should send for one watch, and the notified state to keep if they are delivered. A loan is
 * announced when it reaches the watch's level, again when it gets worse, every six hours while it is at risk or past
 * the limit, and once when it drops back below the level (or is repaid). A loan whose price cannot be read is left as
 * it was until it can.
 */
export interface Due {
  event: WatchEvent;
  /** The state to remember for this market once the event is delivered; none for events about no single loan. */
  market?: string;
  state?: { rank: number; at: number };
}

export function decide(watch: Watch, positions: BorrowPosition[], now: number): { due: Due[]; quiet: Watch["notified"] } {
  const level = THRESHOLD[watch.alertAt];
  const due: Due[] = [];
  // State changes that need no message.
  const quiet: Watch["notified"] = {};
  const seen = new Set<string>();
  for (const p of positions) {
    const id = p.market.id.toLowerCase();
    seen.add(id);
    const rank = RANK[p.status];
    if (rank < 0) continue;
    const prev = watch.notified[id];
    const prevRank = prev?.rank ?? 0;
    if (rank >= level && (rank > prevRank || (rank >= 2 && rank === prevRank && now - prev!.at >= REMIND_MS))) {
      due.push({ event: event(watch, "margin.alert", describe(p, watch.address), now, { reminder: rank === prevRank, ...positionFields(p) }), market: id, state: { rank, at: now } });
    } else if (rank < level && prevRank >= level) {
      const text = `Margin: the ${p.market.collateral.symbol} loan of ${short(watch.address)} is back below the alert level (${p.status === "no_debt" ? "repaid" : `loan-to-value ${p.ltvPercent}%`}).`;
      due.push({ event: event(watch, "margin.recovered", text, now, positionFields(p)), market: id, state: { rank, at: now } });
    } else if (rank < prevRank && rank >= level) {
      // Better but still at or above the level: remember it, so getting worse again is announced.
      quiet[id] = { rank, at: prev!.at };
    }
  }
  // A loan that is gone entirely (repaid and collateral withdrawn) counts as recovered.
  for (const [id, prev] of Object.entries(watch.notified)) {
    if (seen.has(id) || prev.rank < level) continue;
    due.push({ event: event(watch, "margin.recovered", `Margin: a loan of ${short(watch.address)} that was announced is closed.`, now, { status: "closed", market: { id } }), market: id, state: { rank: 0, at: now } });
  }
  return { due, quiet };
}

export function newMarketEvent(watch: Watch, m: ListedMarket, now: number): WatchEvent {
  return event(watch, "margin.new_market", `Margin: Morpho now lists a USDG market for ${m.name} (${m.symbol}) as collateral. Market ${m.id}.`, now, {
    market: { id: m.id, symbol: m.symbol, name: m.name, collateral: m.collateral, link: `https://app.morpho.org/robinhood/market/${m.id}` },
  });
}

// ── Delivery ──

export interface DeliveryDeps {
  fetch: typeof fetch;
  resolve?: Resolver;
  serverSecret?: string;
}

/** Posts one signed event. True only for a 2xx answer; the URL is re-checked against private addresses each time. */
export async function deliver(webhook: string, e: WatchEvent, deps: DeliveryDeps): Promise<boolean> {
  const url = await publicHttpsUrl(webhook, deps.resolve);
  if (typeof url === "string") return false;
  const body = JSON.stringify(e);
  try {
    const res = await deps.fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "MerxAgent-Margin/1", "x-merx-event": e.type, "x-merx-signature": signBody(watchSecret(e.watchId, deps.serverSecret), body) },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    await res.body?.cancel().catch(() => {});
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}

// ── Starting and stopping ──

export const newWatchId = () => randomBytes(12).toString("hex");
export const activeWatches = (watches: Watch[], now: number) => watches.filter((w) => w.expiresAt > now && !w.paused);

/**
 * Starts a watch, or extends the one this address already has with this webhook. The webhook must accept a signed
 * "margin.watch_started" event first, so nobody pays for a watch that could never reach them.
 */
export async function startWatch(
  input: { address: Address; webhook: string; alertAt: AlertAt; newMarkets: boolean },
  positions: BorrowPosition[],
  marketIds: Hex[],
  deps: DeliveryDeps & { now?: number },
): Promise<{ watch: Watch; renewed: boolean }> {
  const now = deps.now ?? Date.now();
  const { watches } = await readJson<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] });
  const existing = watches.find((w) => w.address === input.address && w.webhook === input.webhook);
  if (!existing && activeWatches(watches, now).length >= MAX_WATCHES) throw new Error("Margin is watching as many addresses as it can right now");
  const id = existing?.id ?? newWatchId();
  const expiresAt = Math.max(now, existing?.expiresAt ?? 0) + WATCH_DAYS * 86_400_000;
  const watch: Watch = {
    id,
    address: input.address,
    webhook: input.webhook,
    alertAt: input.alertAt,
    newMarkets: input.newMarkets,
    createdAt: existing?.createdAt ?? now,
    expiresAt,
    marketIds,
    marketIdsAt: now,
    notified: existing?.notified ?? {},
    failures: 0,
    paused: false,
  };
  const summary = positions.filter((p) => p.status !== "no_debt").map(positionFields);
  const started = event(
    watch,
    "margin.watch_started",
    `Margin is watching the Morpho loans of ${short(input.address)} until ${new Date(expiresAt).toISOString().slice(0, 10)}: ${summary.length} open loan${summary.length === 1 ? "" : "s"} now. You will hear when one gets ${input.alertAt === "watch" ? "close to" : "very close to"} liquidation.`,
    now,
    { positions: summary },
  );
  if (!(await deliver(input.webhook, started, deps))) throw new Error("The webhook did not accept the first event (it must answer 2xx). Nothing was charged.");
  await updateDoc<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] }, (doc) => {
    // Expired watches are dropped a week after they end.
    const keep = doc.watches.filter((w) => w.id !== id && w.expiresAt > now - 7 * 86_400_000);
    return { watches: [...keep, watch] };
  });
  return { watch, renewed: !!existing };
}

export async function stopWatch(id: string, secret: string, serverSecret?: string): Promise<boolean> {
  if (!/^[0-9a-f]{24}$/.test(id) || !secretMatches(id, secret, serverSecret)) return false;
  let found = false;
  await updateDoc<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] }, (doc) => {
    found = doc.watches.some((w) => w.id === id);
    return found ? { watches: doc.watches.filter((w) => w.id !== id) } : null;
  });
  return found;
}

// ── The scheduled run ──

export interface RunDeps extends DeliveryDeps {
  now?: number;
  /** Markets the address has used, from Morpho's logs. */
  marketsOf(address: Address): Promise<Hex[]>;
  positionsOf(address: Address, marketIds: Hex[]): Promise<BorrowPosition[]>;
  /** Markets Morpho listed since the last run. */
  newMarkets: ListedMarket[];
}

/** Checks every active watch once and sends what is due. Returns counts for the job log. */
export async function runWatches(deps: RunDeps): Promise<{ watches: number; sent: number; failed: number }> {
  const now = deps.now ?? Date.now();
  const { watches } = await readJson<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] });
  const active = activeWatches(watches, now);
  const updates = new Map<string, Partial<Watch>>();
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < active.length; i += 4) {
    await Promise.all(
      active.slice(i, i + 4).map(async (w) => {
        try {
          const fresh = now - w.marketIdsAt >= MARKETS_REFRESH_MS;
          const marketIds = fresh ? await deps.marketsOf(w.address) : w.marketIds;
          const positions = await deps.positionsOf(w.address, marketIds);
          const { due, quiet } = decide(w, positions, now);
          if (w.newMarkets) for (const m of deps.newMarkets) due.push({ event: newMarketEvent(w, m, now) });
          const notified = { ...w.notified, ...quiet };
          let ok = true;
          for (const d of due) {
            if (await deliver(w.webhook, d.event, deps)) {
              sent++;
              if (d.market && d.state) notified[d.market] = d.state;
            } else {
              // What was not delivered is not remembered as sent, so it goes out on the next run.
              ok = false;
              failed++;
              break;
            }
          }
          const failures = ok ? 0 : w.failures + 1;
          updates.set(w.id, { notified, failures, paused: failures >= MAX_FAILURES, ...(fresh ? { marketIds, marketIdsAt: now } : {}) });
        } catch {
          // The chain could not be read for this address; try again next run without counting it against the webhook.
        }
      }),
    );
  }
  if (updates.size) {
    await updateDoc<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] }, (doc) => ({ watches: doc.watches.map((w) => (updates.has(w.id) ? { ...w, ...updates.get(w.id) } : w)) }));
  }
  return { watches: active.length, sent, failed };
}

export const parseWebhook = (v: unknown): string | null => {
  if (typeof v !== "string" || v.length > 500) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
};
