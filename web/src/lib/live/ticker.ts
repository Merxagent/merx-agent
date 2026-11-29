// Ticker · market data for agents from DeFiLlama's open APIs: token prices with 24-hour and 7-day change, and TVL for
// DeFi protocols and chains. Numbers are what the source reports at call time; nothing is estimated here.

import { cached, fetchJson, levenshtein } from "./net.ts";

export const MAX_TOKENS = 20;

// Symbols resolved to CoinGecko ids (each verified against the price source).
const SYMBOLS: Record<string, string> = {
  BTC: "bitcoin", ETH: "ethereum", USDT: "tether", USDC: "usd-coin", BNB: "binancecoin", SOL: "solana", XRP: "ripple", DOGE: "dogecoin",
  ADA: "cardano", TRX: "tron", TON: "the-open-network", AVAX: "avalanche-2", SHIB: "shiba-inu", DOT: "polkadot", LINK: "chainlink",
  BCH: "bitcoin-cash", NEAR: "near", POL: "polygon-ecosystem-token", MATIC: "polygon-ecosystem-token", LTC: "litecoin", UNI: "uniswap",
  ICP: "internet-computer", DAI: "dai", APT: "aptos", ETC: "ethereum-classic", ATOM: "cosmos", XLM: "stellar", FIL: "filecoin",
  ARB: "arbitrum", OP: "optimism", HBAR: "hedera-hashgraph", SUI: "sui", INJ: "injective-protocol", AAVE: "aave", MKR: "maker",
  LDO: "lido-dao", RENDER: "render-token", RNDR: "render-token", PEPE: "pepe", WIF: "dogwifcoin", CRV: "curve-dao-token",
  COMP: "compound-governance-token", SNX: "havven", GRT: "the-graph", IMX: "immutable-x", SEI: "sei-network", TIA: "celestia",
  JUP: "jupiter-exchange-solana", PYTH: "pyth-network", ENA: "ethena", PAXG: "pax-gold", XAUT: "tether-gold", WBTC: "wrapped-bitcoin",
  STETH: "staked-ether", HYPE: "hyperliquid", TAO: "bittensor", FET: "fetch-ai", KAS: "kaspa", XMR: "monero", ONDO: "ondo-finance",
  USDG: "global-dollar", USDS: "usds", USDE: "ethena-usde", FDUSD: "first-digital-usd", PYUSD: "paypal-usd", MNT: "mantle", BONK: "bonk",
  WLD: "worldcoin-wld", ALGO: "algorand", VET: "vechain", FTM: "fantom", S: "sonic-3", RUNE: "thorchain", GALA: "gala", SAND: "the-sandbox",
  MANA: "decentraland", AXS: "axie-infinity", APE: "apecoin", BLUR: "blur", PENDLE: "pendle", JTO: "jito-governance-token", RAY: "raydium",
  OKB: "okb", LEO: "leo-token", GUSD: "gemini-dollar",
};

export const SUPPORTED_SYMBOLS = Object.keys(SYMBOLS);

/** "ETH" → coingecko:ethereum; "coingecko:solana" and "ethereum:0x…" pass through. */
export function resolveToken(query: string): string | null {
  const q = query.trim();
  if (/^coingecko:[a-z0-9-]{2,60}$/.test(q)) return q;
  if (/^[a-z][a-z0-9_-]{1,30}:0x[0-9a-fA-F]{40}$/.test(q)) return q.toLowerCase();
  if (/^[a-z][a-z0-9_-]{1,30}:[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q)) return q; // base58 (e.g. solana:<mint>)
  const id = SYMBOLS[q.toUpperCase()];
  return id ? `coingecko:${id}` : null;
}

export interface PriceRow {
  query: string;
  id: string;
  symbol: string;
  price: number;
  change24h: number | null;
  change7d: number | null;
  confidence: number | null;
  updatedAt: string;
}

export interface PriceResult {
  prices: PriceRow[];
  notFound: string[];
  source: string;
}

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const sig = (n: number) => (n >= 1 ? round(n, 4) : Number(n.toPrecision(6)));

export async function tokenPrices(queries: string[]): Promise<PriceResult> {
  const resolved = queries.map((q) => ({ query: q, id: resolveToken(q) }));
  const ids = [...new Set(resolved.map((r) => r.id).filter((id): id is string => !!id))];
  const list = ids.join(",");
  type Prices = { coins: Record<string, { price: number; symbol: string; timestamp: number; confidence?: number }> };
  type Changes = { coins: Record<string, number> };
  const [now, day, week] = ids.length
    ? await Promise.all([
        fetchJson<Prices>(`https://coins.llama.fi/prices/current/${list}`),
        fetchJson<Changes>(`https://coins.llama.fi/percentage/${list}?period=24h`),
        fetchJson<Changes>(`https://coins.llama.fi/percentage/${list}?period=7d`),
      ])
    : ([{ coins: {} }, { coins: {} }, { coins: {} }] as [Prices, Changes, Changes]);
  const prices: PriceRow[] = [];
  const notFound: string[] = [];
  for (const r of resolved) {
    const c = r.id ? now!.coins[r.id] : undefined;
    if (!r.id || !c) {
      notFound.push(r.query);
      continue;
    }
    const d = day!.coins[r.id];
    const w = week!.coins[r.id];
    prices.push({
      query: r.query,
      id: r.id,
      symbol: c.symbol,
      price: sig(c.price),
      change24h: typeof d === "number" ? round(d) : null,
      change7d: typeof w === "number" ? round(w) : null,
      confidence: c.confidence ?? null,
      updatedAt: new Date(c.timestamp * 1000).toISOString(),
    });
  }
  return { prices, notFound, source: "DeFiLlama" };
}

interface LlamaProtocol {
  name: string;
  slug: string;
  category?: string;
  chains?: string[];
  tvl?: number | null;
  chainTvls?: Record<string, number>;
  change_1d?: number | null;
  change_7d?: number | null;
  mcap?: number | null;
  url?: string;
  twitter?: string | null;
  audits?: string | null;
  listedAt?: number;
  parentProtocol?: string;
  symbol?: string;
}

interface LlamaChain {
  name: string;
  tvl: number;
  tokenSymbol: string | null;
  chainId: number | null;
}

const protocols = () =>
  cached("llama:protocols", 10 * 60_000, async () => {
    const all = (await fetchJson<LlamaProtocol[]>("https://api.llama.fi/protocols", { maxBytes: 25_000_000, timeoutMs: 15_000 }))!;
    const ranked = all.filter((p) => typeof p.tvl === "number" && p.category !== "CEX").sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0));
    return { all, rank: new Map(ranked.map((p, i) => [p.slug, i + 1])) };
  });
const chains = () => cached("llama:chains", 10 * 60_000, async () => (await fetchJson<LlamaChain[]>("https://api.llama.fi/v2/chains", { maxBytes: 2_000_000 }))!);

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const usd = (n: number | null | undefined) => (typeof n === "number" ? Math.round(n) : null);

export type DefiResult =
  | {
      kind: "protocol";
      name: string;
      slug: string;
      category: string | null;
      tvlUsd: number | null;
      change1d: number | null;
      change7d: number | null;
      rankByTvl: number | null;
      mcapUsd: number | null;
      topChains: { chain: string; tvlUsd: number }[];
      chainCount: number;
      audited: boolean | null;
      listedSince: string | null;
      website: string | null;
      family: { tvlUsd: number; members: { name: string; tvlUsd: number }[] } | null;
      source: string;
    }
  | { kind: "chain"; name: string; tvlUsd: number; rankByTvl: number; tokenSymbol: string | null; chainId: number | null; source: string }
  | { kind: "not_found"; query: string; suggestions: string[]; source: string };

/** TVL for a protocol (by name or slug) or a chain. Close spellings are matched; otherwise suggestions are returned. */
export async function defiStats(query: string): Promise<DefiResult> {
  const q = key(query);
  const [{ all, rank }, chainList] = await Promise.all([protocols(), chains()]);
  const sortedChains = [...chainList].sort((a, b) => b.tvl - a.tvl);
  const chain = sortedChains.find((c) => key(c.name) === q);
  const exact = all.find((p) => key(p.slug) === q || key(p.name) === q);
  // Prefer the largest member of a family ("aave" → Aave V3) when the name is a prefix.
  const family = exact ? null : all.filter((p) => key(p.name).startsWith(q) || key(p.slug).startsWith(q)).sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0))[0];
  const p = exact ?? family;

  if (chain && (!p || (p.tvl ?? 0) < chain.tvl)) {
    return { kind: "chain", name: chain.name, tvlUsd: Math.round(chain.tvl), rankByTvl: sortedChains.indexOf(chain) + 1, tokenSymbol: chain.tokenSymbol, chainId: chain.chainId, source: "DeFiLlama" };
  }
  if (!p) {
    const near = [...all, ...chainList.map((c) => ({ name: c.name, slug: c.name, tvl: c.tvl }) as LlamaProtocol)]
      .map((x) => ({ name: x.name, d: Math.min(levenshtein(q, key(x.name)), levenshtein(q, key(x.slug)), levenshtein(q, key(x.name.split(" ")[0]))), tvl: x.tvl ?? 0 }))
      .filter((x) => x.d <= Math.max(2, Math.floor(q.length / 3)))
      .sort((a, b) => a.d - b.d || b.tvl - a.tvl)
      .slice(0, 5)
      .map((x) => x.name);
    return { kind: "not_found", query, suggestions: near, source: "DeFiLlama" };
  }
  const perChain = Object.entries(p.chainTvls ?? {})
    .filter(([c]) => !c.includes("-") && !["borrowed", "staking", "pool2", "vesting", "treasury"].includes(c.toLowerCase()))
    .sort((a, b) => b[1] - a[1]);
  return {
    kind: "protocol",
    name: p.name,
    slug: p.slug,
    category: p.category ?? null,
    tvlUsd: usd(p.tvl),
    change1d: typeof p.change_1d === "number" ? round(p.change_1d) : null,
    change7d: typeof p.change_7d === "number" ? round(p.change_7d) : null,
    rankByTvl: rank.get(p.slug) ?? null,
    mcapUsd: usd(p.mcap),
    topChains: perChain.slice(0, 6).map(([c, v]) => ({ chain: c, tvlUsd: Math.round(v) })),
    chainCount: p.chains?.length ?? perChain.length,
    audited: p.audits === undefined || p.audits === null ? null : Number(p.audits) > 0,
    listedSince: p.listedAt ? new Date(p.listedAt * 1000).toISOString().slice(0, 10) : null,
    website: p.url ?? null,
    family: familyOf(all, p),
    source: "DeFiLlama",
  };
}

/** Versions of the same protocol (Aave V2 and V3, …) summed, when the source groups them. */
function familyOf(all: LlamaProtocol[], p: LlamaProtocol): Extract<DefiResult, { kind: "protocol" }>["family"] {
  if (!p.parentProtocol) return null;
  const members = all.filter((x) => x.parentProtocol === p.parentProtocol && typeof x.tvl === "number").sort((a, b) => (b.tvl ?? 0) - (a.tvl ?? 0));
  if (members.length < 2) return null;
  return { tvlUsd: Math.round(members.reduce((t, m) => t + (m.tvl ?? 0), 0)), members: members.slice(0, 6).map((m) => ({ name: m.name, tvlUsd: Math.round(m.tvl ?? 0) })) };
}
