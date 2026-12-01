// The current list of Morpho-listed stock-token markets, refreshed by the scheduled job and kept in the store, so a
// restart or an unreachable Morpho API never loses it. Until the first refresh, the list made on 2026-11-30 is used.

import { confirmOnChain, listedCandidates, mergeListed, MORPHO_API, originalList, type ListedMarket } from "./live/margin-markets.ts";
import type { Reader } from "./live/margin.ts";
import { readJson, updateDoc } from "./store.ts";

export const MARKETS_DOC = "margin/markets.json";
const MEMORY_MS = 5 * 60_000;
const PAGE = 1000;
const MAX_PAGES = 5;

interface Doc {
  markets: ListedMarket[];
  refreshedAt: number | null;
}

let memory: { markets: ListedMarket[]; at: number } | null = null;

/** The list as last loaded in this process, or the original list. Synchronous, for input checks before payment. */
export function currentMarkets(): ListedMarket[] {
  // The first check after a restart starts loading the stored list, so later checks see markets added since.
  if (!memory) void loadMarkets().catch(() => {});
  return memory?.markets ?? originalList();
}

/** The stored list, at most five minutes old in memory. */
export async function loadMarkets(now = Date.now()): Promise<ListedMarket[]> {
  if (memory && now - memory.at < MEMORY_MS) return memory.markets;
  const doc = await readJson<Doc>(MARKETS_DOC, { markets: [], refreshedAt: null });
  const markets = doc.markets.length ? doc.markets : originalList();
  memory = { markets, at: now };
  return markets;
}

export interface RefreshDeps {
  fetch: typeof fetch;
  client: Pick<Reader, "multicall" | "getStorageAt">;
  now?: number;
}

const marketsQuery = (skip: number) =>
  `{ markets(first: ${PAGE}, skip: ${skip}, where: { chainId_in: [4663] }) { items { marketId listed collateralAsset { symbol address name } loanAsset { address } } } }`;

/** Every market on Robinhood Chain from Morpho's API, a page at a time. */
async function morphoMarkets(f: typeof fetch): Promise<unknown[]> {
  const items: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const query = { query: marketsQuery(page * PAGE) };
    const res = await f(MORPHO_API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(query), signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Morpho's API answered HTTP ${res.status}`);
    const body = (await res.json()) as { data?: { markets?: { items?: unknown[] } } };
    const pageItems = body?.data?.markets?.items;
    if (!Array.isArray(pageItems)) throw new Error("Morpho's API answered without a market list");
    items.push(...pageItems);
    if (pageItems.length < PAGE) return items;
  }
  throw new Error(`Morpho's API returned more than ${MAX_PAGES * PAGE} markets; the list was kept as it was`);
}

/**
 * Reads Morpho's listed markets, keeps the ones the chain confirms, and stores the list. Returns the markets that are
 * new since the last list. Throws, leaving the stored list as it was, when Morpho or the chain cannot be read or the
 * answer would empty the list.
 */
export async function refreshMarkets(deps: RefreshDeps): Promise<{ markets: ListedMarket[]; added: ListedMarket[] }> {
  const now = deps.now ?? Date.now();
  const candidates = listedCandidates({ data: { markets: { items: await morphoMarkets(deps.fetch) } } });
  const confirmed = await confirmOnChain(deps.client, candidates);
  if (!confirmed.length) throw new Error("No listed stock-token market was confirmed; the list was kept as it was");
  let result: { markets: ListedMarket[]; added: ListedMarket[] } = { markets: [], added: [] };
  await updateDoc<Doc>(MARKETS_DOC, { markets: [], refreshedAt: null }, (doc) => {
    result = mergeListed(doc.markets.length ? doc.markets : originalList(), confirmed, now);
    return { markets: result.markets, refreshedAt: now };
  });
  memory = { markets: result.markets, at: now };
  return result;
}

/** For tests. */
export function resetMarketsMemory() {
  memory = null;
}
