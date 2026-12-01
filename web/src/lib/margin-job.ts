// Server-only: the Margin part of the 10-minute job. Refreshes the list of Morpho-listed stock markets, then checks
// every watched address and sends what is due.

import { collateralMarkets, checkPositions, type Reader } from "./live/margin.ts";
import { getRuntime } from "./live/runtime.ts";
import { loadMarkets, refreshMarkets } from "./margin-listed.ts";
import { runWatches } from "./margin-watch.ts";
import type { ListedMarket } from "./live/margin-markets.ts";

export async function marginJob() {
  const { client, context } = getRuntime();
  const reader = client as unknown as Reader;
  let added: ListedMarket[] = [];
  let marketsError: string | null = null;
  try {
    added = (await refreshMarkets({ fetch, client: reader })).added;
  } catch (e) {
    marketsError = (e as Error).message;
  }
  const listed = await loadMarkets();
  const watches = await runWatches({
    fetch,
    newMarkets: added,
    marketsOf: (address) => collateralMarkets(reader, address),
    positionsOf: async (address, marketIds) => (await checkPositions(reader, address, context.network, { listed, marketIds })).positions,
  });
  return { markets: { count: listed.length, added: added.map((m) => `${m.symbol} ${m.id}`), error: marketsError }, watches };
}
