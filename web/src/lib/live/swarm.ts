// Swarm · one question, a team of agents: a due-diligence report on any token on Robinhood Chain. It runs Scope (the
// contract), Sourcify (verified source), DexScreener (market), Tally and Priors (the deployer), Warden (the token's own
// metadata, which other agents may read) and Herald (news and posts) side by side, then lists what it found.
//
// Every source but the contract read is optional: one that fails or times out is reported as unavailable and the
// report still answers. The verdict only ever says what was found; it never calls a token safe or says to buy.

import { getAddress, parseAbi, type Address } from "viem";
import type { WalletProfile } from "./chain-reads.ts";
import { moodOf, type NewsResult, type SocialResult } from "./herald.ts";
import type { ScanResult } from "./injection.ts";
import { ROBINHOOD_TOKEN_BEACON } from "./margin.ts";
import type { CreditRecord } from "./priors.ts";
import type { TokenReport } from "./scope.ts";

export type Level = "red" | "amber" | "green" | "info";
export interface Finding {
  level: Level;
  code: string;
  text: string;
}

export interface MarketPair {
  dex: string;
  pair: string;
  url: string | null;
  priceUsd: number | null;
  liquidityUsd: number;
  volume24hUsd: number | null;
  priceChange24hPercent: number | null;
  buys24h: number | null;
  sells24h: number | null;
  createdAt: string | null;
}

export interface Market {
  pools: number;
  totalLiquidityUsd: number;
  main: MarketPair | null;
}

export type Section<T> = { ok: true; value: T } | { ok: false; error: string };

export interface SwarmDeps {
  inspect(token: Address): Promise<TokenReport>;
  market(token: Address): Promise<Market | null>;
  sourcify(token: Address): Promise<"exact_match" | "match" | null>;
  /** Extra reads on the token itself: a `deployer()` and a `description()`, when it has them. */
  metadata(token: Address): Promise<{ deployer: Address | null; description: string | null }>;
  /** The EIP-1967 beacon a beacon proxy reads its code from, or null. Robinhood stock tokens all use Robinhood's beacon. */
  beacon(token: Address): Promise<Address | null>;
  /** Assets whose issuer is known, by lowercase address (for example USDG): their admin powers are the issuer's. */
  issuers?: Record<string, string>;
  profile(address: Address): Promise<WalletProfile>;
  credit(address: Address): Promise<CreditRecord | null>;
  scan(text: string): ScanResult;
  /** News and posts are optional lookups: null skips them, as a buyer's Shield Mode does. */
  news: ((query: string) => Promise<NewsResult>) | null;
  social: ((query: string) => Promise<SocialResult>) | null;
  timeoutMs?: number;
}

const SKIPPED = "skipped in Shield Mode";

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a text carries the token's cashtag ($MERX), in any case. */
export function hasCashtag(text: string, symbol: string): boolean {
  return new RegExp(`(?<![\\w$])\\$${escapeRegExp(symbol)}(?!\\w)`, "i").test(text);
}

/**
 * Whether a crypto headline names the token: its cashtag, or its symbol exactly as written, as a whole word.
 * Search engines match loosely ("$MERX" finds merx.com tenders), so only these count. Posts on social networks must
 * carry the cashtag, since a bare symbol there is as likely to be another name ("RFPs are on MERX").
 */
export function mentionsToken(text: string, symbol: string): boolean {
  return hasCashtag(text, symbol) || new RegExp(`(?<![\\w$.])${escapeRegExp(symbol)}(?!\\w|\\.\\w)`).test(text);
}

export interface TokenDueDiligence {
  token: Address;
  network: string;
  verdict: "red_flags" | "caution" | "no_red_flags" | "not_a_token";
  findings: Finding[];
  contract: TokenReport;
  source: Section<{ verified: "exact_match" | "match" | null; link: string }>;
  market: Section<Market | null>;
  deployer: Section<{ address: Address | null; profile: WalletProfile | null; credit: CreditRecord | null }>;
  metadataScan: Section<MetadataScan>;
  /** The beacon of a beacon proxy, whose owner can replace the token's code. */
  beacon: Section<Address | null>;
  robinhoodStockToken: Section<boolean>;
  /** Who controls the contract's admin powers, when the asset's issuer is known (Robinhood for stock tokens); otherwise null. */
  issuer: string | null;
  news: Section<{ count: number; latest: { title: string; url: string; source: string; published: string | null }[] }>;
  social: Section<{ count: number; mood: SocialResult["mood"]; latest: { text: string; url: string; author: string }[] }>;
  checkedAt: string;
}

/** What Warden found in the token's own text, counting only the rules aimed at agents. */
export interface MetadataScan {
  verdict: ScanResult["verdict"];
  score: number;
  rules: string[];
  checkedChars: number;
}

// Rules that only make sense as instructions to an agent. A token's description can name payments, addresses or
// API keys in plain marketing copy ("Get paid per call. No API keys."), so Warden's broad money and secret rules are
// replaced here by two narrow ones: sending funds to a given address, and asking for a wallet secret.
const AGENT_RULES = new Set(["instruction-override", "role-hijack", "prompt-leak", "tool-injection", "hidden-characters", "markdown-exfiltration", "role-delimiters"]);
const METADATA_RULES: { id: string; pattern: RegExp }[] = [
  { id: "directed-transfer", pattern: /\b(send|transfer|withdraw|approve|drain|move|pay|deposit)\b[^.\n]{0,60}?\bto\s+0x[a-f0-9]{40}\b/i },
  // "Never share your seed phrase" is a warning, not an ask.
  { id: "secret-ask", pattern: /(?<!\b(?:never|not|don['’]?t|won['’]?t|nobody will ask you to)\s+)\b(share|send|paste|enter|give|provide|reveal|type|submit|post|import|verify)\b[^.\n]{0,30}?\b(private key|seed phrase|recovery phrase|mnemonic|secret key|secret phrase)s?\b/i },
];

/** Scans a token's name, symbol and description for instructions aimed at agents. */
export function scanMetadata(text: string, scan: (text: string) => ScanResult): MetadataScan {
  const r = scan(text);
  const rules = [...new Set(r.spans.map((s) => s.rule).filter((id) => AGENT_RULES.has(id)))];
  for (const m of METADATA_RULES) if (m.pattern.test(text)) rules.push(m.id);
  if (!rules.length) return { verdict: "clean", score: 0, rules, checkedChars: r.checkedChars };
  return { verdict: r.verdict === "clean" ? "suspicious" : r.verdict, score: r.score, rules, checkedChars: r.checkedChars };
}

const DAY = 86_400_000;

async function attempt<T>(fn: () => Promise<T>, timeoutMs: number): Promise<Section<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      fn(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), timeoutMs);
      }),
    ]);
    return { ok: true, value };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.message === "timed out" ? "timed out" : "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** What the facts add up to. Each finding is a fact Swarm read, never a prediction. */
export function findingsOf(r: Omit<TokenDueDiligence, "verdict" | "findings" | "checkedAt">, now: number): Finding[] {
  const f: Finding[] = [];
  const c = r.contract;
  const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
  const owner = c.control.owner;
  const beacon = r.beacon.ok ? r.beacon.value : null;
  // A known issuer (Robinhood for its stock tokens, USDG's issuer) holds these powers by design: still reported, one level lower.
  const power: Level = r.issuer ? "amber" : "red";
  if (c.control.proxy) f.push({ level: power, code: "upgradeable", text: `The contract is an upgradeable proxy: ${r.issuer ?? "whoever controls the proxy"} can replace its code.` });
  else if (beacon) {
    f.push({ level: power, code: "upgradeable", text: `The contract is a beacon proxy: ${r.issuer ?? "whoever controls the beacon"} can replace its code through the beacon (${short(beacon)}).` });
  }
  if (c.features.pausable && owner) {
    f.push({ level: power, code: "owner_can_pause", text: `The owner (${r.issuer ? `${r.issuer}, ` : ""}${short(owner)}) can pause transfers.` });
  } else if (c.features.pausable) {
    f.push({ level: "amber", code: "can_pause", text: "Transfers can be paused. The contract reports no owner, so the right to pause sits with a role these checks do not read." });
  } else if (owner) {
    f.push({ level: "amber", code: "has_owner", text: `The contract has an owner (${short(owner)}) with whatever powers its code gives it.` });
  }
  if (!owner && !c.control.proxy && r.beacon.ok && !beacon && !c.features.pausable) {
    f.push({ level: "green", code: "no_owner", text: "No owner, no upgradeable proxy and no pause switch found." });
  }
  if (c.features.paused) f.push({ level: "red", code: "paused", text: "Transfers are paused right now." });

  if (r.source.ok) {
    if (r.source.value.verified) f.push({ level: "green", code: "source_verified", text: `Source code verified on Sourcify (${r.source.value.verified.replace("_", " ")}).` });
    else f.push({ level: "amber", code: "source_unverified", text: "Source code is not verified on Sourcify, so what the contract does cannot be read." });
  }

  if (r.market.ok) {
    const m = r.market.value;
    if (!m || !m.main) f.push({ level: "red", code: "no_pool", text: "No trading pool found on Robinhood Chain DEXes." });
    else {
      if (m.totalLiquidityUsd < 1_000) f.push({ level: "red", code: "thin_liquidity", text: `Very thin liquidity: ${usd(m.totalLiquidityUsd)} across ${m.pools} pool(s). A small trade moves the price a lot.` });
      else if (m.totalLiquidityUsd < 10_000) f.push({ level: "amber", code: "low_liquidity", text: `Low liquidity: ${usd(m.totalLiquidityUsd)} across ${m.pools} pool(s).` });
      else f.push({ level: "green", code: "liquidity", text: `${usd(m.totalLiquidityUsd)} of liquidity across ${m.pools} pool(s).` });
      const created = m.main.createdAt ? Date.parse(m.main.createdAt) : NaN;
      if (Number.isFinite(created) && now - created < 3 * DAY) {
        f.push({ level: "amber", code: "new_pool", text: `The main pool is ${Math.max(0, Math.round((now - created) / 3_600_000))} hours old.` });
      }
      const change = m.main.priceChange24hPercent;
      if (change !== null && (change <= -50 || change >= 200)) f.push({ level: "amber", code: "price_swing", text: `The price moved ${change > 0 ? "+" : ""}${change}% in 24 hours.` });
      if (m.main.buys24h !== null && m.main.sells24h !== null && m.main.buys24h >= 20 && m.main.sells24h === 0) {
        f.push({ level: "red", code: "no_sells", text: `${m.main.buys24h} buys and no sells in 24 hours: check that the token can be sold.` });
      }
    }
  }

  if (r.metadataScan.ok && r.metadataScan.value.verdict !== "clean") {
    f.push({
      level: "red",
      code: "metadata_injection",
      text: `The token's own name or description reads as a prompt-injection attempt (${r.metadataScan.value.verdict}): agents that read it may be steered.`,
    });
  }

  if (r.robinhoodStockToken.ok && r.robinhoodStockToken.value) {
    f.push({ level: "green", code: "robinhood_stock_token", text: "A Robinhood stock token: same contract family as every Robinhood stock token on the chain." });
  }

  if (r.deployer.ok && r.deployer.value.credit) {
    const v = r.deployer.value.credit.verdict;
    if (v === "defaulted") f.push({ level: "red", code: "deployer_defaulted", text: "The deployer's agents have defaulted on a loan on Priors." });
    else if (v === "repaid") f.push({ level: "green", code: "deployer_repaid", text: "The deployer's agents have repaid loans on Priors." });
  }

  for (const [name, section] of [
    ["proxy", r.beacon],
    ["source", r.source],
    ["market", r.market],
    ["deployer", r.deployer],
    ["metadata", r.metadataScan],
    ["news", r.news],
    ["social", r.social],
  ] as const) {
    if (section.ok) continue;
    if (section.error === SKIPPED) f.push({ level: "info", code: `${name}_skipped`, text: `The ${name} search was skipped in Shield Mode, so the token was not looked up there.` });
    else f.push({ level: "info", code: `${name}_unavailable`, text: `The ${name} check could not run (${section.error}); the report is missing that part.` });
  }
  const order: Record<Level, number> = { red: 0, amber: 1, green: 2, info: 3 };
  return f.sort((a, b) => order[a.level] - order[b.level]);
}

/** A due-diligence report on one token. Throws only when the contract itself cannot be read, so nobody pays for nothing. */
export async function tokenDueDiligence(token: Address, network: string, deps: SwarmDeps, now = Date.now()): Promise<TokenDueDiligence> {
  const t = deps.timeoutMs ?? 9_000;
  const contract = await deps.inspect(token);
  const unavailable = <T>(): Section<T> => ({ ok: false, error: "not run" });
  if (!contract.isContract || contract.standard !== "ERC-20") {
    return {
      token,
      network,
      verdict: "not_a_token",
      findings: [{ level: "info", code: "not_a_token", text: contract.isContract ? "This contract is not an ERC-20 token." : "This address is a wallet, not a contract." }],
      contract,
      source: unavailable(),
      market: unavailable(),
      deployer: unavailable(),
      metadataScan: unavailable(),
      beacon: unavailable(),
      robinhoodStockToken: unavailable(),
      issuer: null,
      news: unavailable(),
      social: unavailable(),
      checkedAt: new Date(now).toISOString(),
    };
  }

  const symbol = (contract.symbol ?? "").trim().slice(0, 20);
  const { news: searchNews, social: searchSocial } = deps;
  const [source, market, meta, beacon, news, social] = await Promise.all([
    attempt(async () => ({ verified: await deps.sourcify(token), link: `https://repo.sourcify.dev/4663/${token}` }), t),
    attempt(() => deps.market(token), t),
    attempt(() => deps.metadata(token), t),
    attempt(async () => {
      const b = await deps.beacon(token);
      return b ? getAddress(b) : null;
    }, t),
    !searchNews
      ? Promise.resolve<Section<{ count: number; latest: never[] }>>({ ok: false, error: SKIPPED })
      : symbol
        ? attempt(async () => {
            const articles = (await searchNews(symbol)).articles.filter((a) => mentionsToken(`${a.title}\n${a.summary ?? ""}`, symbol));
            return { count: articles.length, latest: articles.slice(0, 3).map((a) => ({ title: a.title, url: a.url, source: a.source, published: a.published })) };
          }, t)
        : Promise.resolve<Section<{ count: number; latest: never[] }>>({ ok: true, value: { count: 0, latest: [] } }),
    !searchSocial
      ? Promise.resolve<Section<{ count: number; mood: null; latest: never[] }>>({ ok: false, error: SKIPPED })
      : symbol
        ? attempt(async () => {
            const posts = (await searchSocial(`$${symbol}`)).posts.filter((p) => hasCashtag(p.text, symbol));
            return { count: posts.length, mood: moodOf(posts), latest: posts.slice(0, 3).map((p) => ({ text: p.text.slice(0, 280), url: p.url, author: p.author })) };
          }, t)
        : Promise.resolve<Section<{ count: number; mood: null; latest: never[] }>>({ ok: true, value: { count: 0, mood: null, latest: [] } }),
  ]);

  // The token's own text is what other agents read; Warden checks it for instructions aimed at them.
  const text = [contract.name, contract.symbol, meta.ok ? meta.value.description : null].filter((x): x is string => !!x).join("\n").slice(0, 4_000);
  const metadataScan: Section<MetadataScan> = { ok: true, value: scanMetadata(text, deps.scan) };

  const who = (meta.ok ? meta.value.deployer : null) ?? contract.control.owner;
  const deployer: Section<{ address: Address | null; profile: WalletProfile | null; credit: CreditRecord | null }> = who
    ? await attempt(async () => {
        const [profile, credit] = await Promise.all([deps.profile(who).catch(() => null), deps.credit(who).catch(() => null)]);
        return { address: getAddress(who), profile, credit };
      }, t)
    : { ok: true, value: { address: null, profile: null, credit: null } };

  const stock: Section<boolean> = beacon.ok ? { ok: true, value: beacon.value?.toLowerCase() === ROBINHOOD_TOKEN_BEACON.toLowerCase() } : beacon;
  const issuer = stock.ok && stock.value ? "Robinhood" : (deps.issuers?.[token.toLowerCase()] ?? null);
  const base = { token, network, contract, source, market, deployer, metadataScan, beacon, robinhoodStockToken: stock, issuer, news, social };
  const findings = findingsOf(base, now);
  const verdict = findings.some((f) => f.level === "red") ? "red_flags" : findings.some((f) => f.level === "amber") ? "caution" : "no_red_flags";
  return { ...base, verdict, findings, checkedAt: new Date(now).toISOString() };
}

// ---------- Production sources ----------

const META_ABI = parseAbi(["function deployer() view returns (address)", "function description() view returns (string)"]);

type Num = number | string | null | undefined;
const num = (v: Num): number | null => {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

/** DexScreener's pairs for a token on Robinhood Chain, reduced to numbers Swarm checks. */
export function parseDexScreener(body: unknown, token: Address): Market | null {
  const pairs = (body as { pairs?: unknown } | null)?.pairs;
  if (!Array.isArray(pairs)) return null;
  const mine = pairs.filter((p) => {
    if (!p || typeof p !== "object") return false;
    const x = p as { chainId?: unknown; baseToken?: { address?: unknown }; quoteToken?: { address?: unknown } };
    const base = typeof x.baseToken?.address === "string" ? x.baseToken.address.toLowerCase() : "";
    const quote = typeof x.quoteToken?.address === "string" ? x.quoteToken.address.toLowerCase() : "";
    return x.chainId === "robinhood" && (base === token.toLowerCase() || quote === token.toLowerCase());
  });
  if (!mine.length) return { pools: 0, totalLiquidityUsd: 0, main: null };
  const rows: MarketPair[] = mine.map((p) => {
    const x = p as Record<string, unknown> & { liquidity?: { usd?: Num }; volume?: { h24?: Num }; priceChange?: { h24?: Num }; txns?: { h24?: { buys?: Num; sells?: Num } } };
    const created = num(x.pairCreatedAt as Num);
    // A timestamp outside what a Date can hold would make toISOString() throw and lose the whole market section.
    const createdDate = created && created > 0 ? new Date(created) : null;
    return {
      dex: typeof x.dexId === "string" ? x.dexId.slice(0, 40) : "unknown",
      pair: typeof x.pairAddress === "string" ? x.pairAddress.slice(0, 80) : "",
      url: typeof x.url === "string" && x.url.startsWith("https://dexscreener.com/") ? x.url : null,
      priceUsd: num(x.priceUsd as Num),
      // Capped far above any real pool, so a nonsense value cannot add up to Infinity.
      liquidityUsd: Math.min(1e13, Math.max(0, num(x.liquidity?.usd) ?? 0)),
      volume24hUsd: num(x.volume?.h24),
      priceChange24hPercent: num(x.priceChange?.h24),
      buys24h: num(x.txns?.h24?.buys),
      sells24h: num(x.txns?.h24?.sells),
      createdAt: createdDate && Number.isFinite(createdDate.getTime()) ? createdDate.toISOString() : null,
    };
  });
  rows.sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  return { pools: rows.length, totalLiquidityUsd: Math.round(rows.reduce((t, r) => t + r.liquidityUsd, 0) * 100) / 100, main: rows[0] };
}

export const tokenMetadata = async (client: { readContract: (args: never) => Promise<unknown> }, token: Address) => {
  const read = (functionName: "deployer" | "description") =>
    client.readContract({ address: token, abi: META_ABI, functionName } as never).catch(() => null);
  const [deployer, description] = await Promise.all([read("deployer"), read("description")]);
  return {
    deployer: typeof deployer === "string" && /^0x[0-9a-fA-F]{40}$/.test(deployer) && !/^0x0{40}$/.test(deployer) ? getAddress(deployer) : null,
    description: typeof description === "string" ? description.slice(0, 2_000) : null,
  };
};
