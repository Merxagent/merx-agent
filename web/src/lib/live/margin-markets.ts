// The Morpho markets Margin works with: USDG loans against Robinhood stock tokens that Morpho lists in its app. New ones
// are picked up as Morpho lists them. Anyone can create a Morpho market on chain, with any oracle, so a market counts
// only when Morpho's own API marks it listed AND the chain confirms it: USDG is the loan token, the collateral is the
// token Morpho named, and that token reads its code from Robinhood's stock-token beacon.

import { getAddress, parseAbi, type Address, type Hex } from "viem";
import { MORPHO_BLUE, ROBINHOOD_TOKEN_BEACON, STOCK_MARKETS, USDG, beaconOf, type Reader } from "./margin.ts";

export interface StockMarket {
  symbol: string;
  name: string;
  collateral: Address;
  id: Hex;
}

export interface ListedMarket extends StockMarket {
  /** When Merx first saw Morpho list it (ISO). Markets on the original list carry the day the list was made. */
  firstSeen: string;
}

export const MORPHO_API = "https://api.morpho.org/graphql";
export const ORIGINAL_LIST_DATE = "2026-11-30T00:00:00.000Z";
const PARAMS_ABI = parseAbi(["function idToMarketParams(bytes32) view returns (address loanToken, address collateralToken, address oracle, address irm, uint256 lltv)"]);

/** "NVIDIA • Robinhood Token" → "NVIDIA". */
export const plainName = (name: string) => name.replace(/\s*[•·-]\s*Robinhood Token\s*$/i, "").trim().slice(0, 80) || name.slice(0, 80);

/** The candidates in a Morpho API answer: listed, on Robinhood Chain, lending USDG, with a well-formed collateral. */
export function listedCandidates(body: unknown): StockMarket[] {
  const items = (body as { data?: { markets?: { items?: unknown } } } | null)?.data?.markets?.items;
  if (!Array.isArray(items)) throw new Error("Morpho's API answered without a market list");
  const out: StockMarket[] = [];
  for (const raw of items) {
    const m = raw as { marketId?: unknown; listed?: unknown; collateralAsset?: { symbol?: unknown; address?: unknown; name?: unknown } | null; loanAsset?: { address?: unknown } | null };
    if (m?.listed !== true || typeof m.marketId !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(m.marketId)) continue;
    if (typeof m.loanAsset?.address !== "string" || m.loanAsset.address.toLowerCase() !== USDG.toLowerCase()) continue;
    const c = m.collateralAsset;
    if (!c || typeof c.address !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(c.address)) continue;
    if (typeof c.symbol !== "string" || !/^[A-Za-z0-9.]{1,12}$/.test(c.symbol)) continue;
    out.push({ symbol: c.symbol.toUpperCase(), name: plainName(typeof c.name === "string" ? c.name : c.symbol), collateral: getAddress(c.address), id: m.marketId.toLowerCase() as Hex });
  }
  return out;
}

/** Keeps the candidates the chain confirms: the market exists with USDG as loan, this collateral, and a Robinhood stock token. */
export async function confirmOnChain(client: Pick<Reader, "multicall" | "getStorageAt">, candidates: StockMarket[]): Promise<StockMarket[]> {
  if (!candidates.length) return [];
  const params = (await client.multicall({
    contracts: candidates.map((c) => ({ address: MORPHO_BLUE, abi: PARAMS_ABI, functionName: "idToMarketParams", args: [c.id] })) as never,
    allowFailure: true,
    multicallAddress: "0xcA11bde05977b3631167028862bE2a173976CA11",
  })) as { status: string; result?: readonly [Address, Address, Address, Address, bigint] }[];
  const tokens = [...new Set(candidates.map((c) => c.collateral.toLowerCase()))] as Address[];
  const beacons = new Map(await Promise.all(tokens.map(async (t) => [t, await beaconOf(client, t).catch(() => null)] as const)));
  return candidates.filter((c, i) => {
    const p = params[i];
    if (p?.status !== "success" || !p.result) return false;
    const [loan, collateral] = p.result;
    const beacon = beacons.get(c.collateral.toLowerCase() as Address);
    return getAddress(loan) === getAddress(USDG) && getAddress(collateral) === c.collateral && !!beacon && beacon.toLowerCase() === ROBINHOOD_TOKEN_BEACON.toLowerCase();
  });
}

/** Merges a fresh, confirmed list into the previous one: keeps first-seen dates, returns the markets that are new. */
export function mergeListed(previous: ListedMarket[], fresh: StockMarket[], now: number): { markets: ListedMarket[]; added: ListedMarket[] } {
  const seen = new Map(previous.map((m) => [m.id, m.firstSeen]));
  const markets = fresh
    .map((m) => ({ ...m, firstSeen: seen.get(m.id) ?? new Date(now).toISOString() }))
    .sort((a, b) => a.symbol.localeCompare(b.symbol) || a.id.localeCompare(b.id));
  return { markets, added: markets.filter((m) => !seen.has(m.id)) };
}

export const originalList = (): ListedMarket[] => STOCK_MARKETS.map((m) => ({ ...m, firstSeen: ORIGINAL_LIST_DATE }));
