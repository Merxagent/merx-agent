// The paid skills Merx Agent runs on mainnet (chain 4663). Prices are in USDG.

import type { Address, Hex, PublicClient } from "viem";
import { priorsCredit, type CreditRecord } from "./priors.ts";
import { beaconOf, checkPositions, collateralMarkets, parseMarketId, parseOwner, planPosition, type Reader as MarginReader } from "./margin.ts";
import { currentMarkets, loadMarkets } from "../margin-listed.ts";
import { parseWebhook, startWatch, watchSecret, WATCH_DAYS, type AlertAt } from "../margin-watch.ts";
import { SITE_URL } from "../site.ts";
import { loadHealth, uptimePercent } from "../health.ts";
import { CRYPTO_MOOD, route, TOKEN_CHECK, type Task } from "./router.ts";
import { parseDexScreener, tokenDueDiligence, tokenMetadata } from "./swarm.ts";
import { fetchJson } from "./net.ts";
import { chainSnapshot, parseAddress, profileWallet, type ChainReads } from "./chain-reads.ts";
import { MAX_SCAN_CHARS, scanText } from "./injection.ts";
import { MAX_PII_CHARS, PII_TYPES, redactPii, type PiiType } from "./pii.ts";
import { explainTransaction, inspectToken } from "./scope.ts";
import { MAX_SECRET_CHARS, scanSecrets } from "./secrets.ts";
import { analyzeSentiment, MAX_SENTIMENT_CHARS } from "./sentiment.ts";
import { analyzeUrl, checkUrl, MAX_URL_CHARS } from "./url-risk.ts";
import { auditPackages, ECOSYSTEMS, MAX_PACKAGES, packagesFromManifest, packageTrust, type Ecosystem, type PackageRef } from "./patch.ts";
import { MAX_SUMMARY_CHARS, readPage, summarizeText, WIKI_LANGS, wikiLookup } from "./sage.ts";
import { defiStats, MAX_TOKENS, tokenPrices } from "./ticker.ts";
import type { AiTier } from "./ai.ts";
import { cryptoNews, hnSearch, socialSearch } from "./herald.ts";
import {
  hybridAudit,
  hybridInjection,
  hybridMarginCheck,
  hybridMarginPlan,
  hybridNews,
  hybridPage,
  hybridPii,
  hybridSecrets,
  hybridSentiment,
  hybridSocial,
  hybridSummary,
  hybridSwarm,
  hybridToken,
  hybridTrust,
  hybridTx,
  hybridUrl,
  hybridWallet,
  xPulse,
  type AiContext,
} from "./brain.ts";

export type Validation<T> = { ok: true; value: T } | { ok: false; error: string };

export interface LiveContext {
  client: Pick<
    PublicClient,
    "getBalance" | "getTransactionCount" | "getCode" | "readContract" | "getBlock" | "getTransaction" | "getTransactionReceipt" | "getStorageAt"
  >;
  reads: ChainReads;
  network: string;
  /** Claude for the hybrid skills. Absent or null means rules only. */
  ai?: AiContext | null;
  /** Reads an address's Priors credit record; tests pass a fake. Defaults to the live Priors check API. */
  credit?: (address: Address) => Promise<CreditRecord | null>;
  /** A buyer's Shield Mode: skills skip optional third-party lookups (lookups that are the skill itself still run). */
  private?: boolean;
}

export interface LiveSkill<I = unknown, O = unknown> {
  key: string;
  price: string;
  description: string;
  validate(input: unknown): Validation<I>;
  run(input: I, ctx: LiveContext): Promise<O>;
  /** Answered by an AI model with no rules fallback, so it cannot run in a buyer's private mode. */
  needsAi?: boolean;
  /** Sets up something that lasts (a subscription), so it only runs as a paid call: no free trial and no Studio step. */
  paidOnly?: boolean;
}

/** The same context with Claude on the free-call budget: trials and Studio test runs never spend the paid budget. */
export const asTrial = (ctx: LiveContext): LiveContext => asTier(ctx, "trial");

/** The same context with Claude and Grok drawing on another budget (for example a MERX holder's free calls). */
export const asTier = (ctx: LiveContext, tier: AiTier): LiveContext => (ctx.ai ? { ...ctx, ai: { ...ctx.ai, tier } } : ctx);

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function textField(input: unknown, field: string, max: number): Validation<string> {
  if (!isObject(input) || typeof input[field] !== "string") return { ok: false, error: `${field} must be a string` };
  const value = input[field] as string;
  if (!value.trim()) return { ok: false, error: `${field} must not be empty` };
  if (value.length > max) return { ok: false, error: `${field} must be at most ${max} characters` };
  return { ok: true, value };
}

const injectionScan: LiveSkill<{ text: string }> = {
  key: "warden/injection-scan",
  price: "0.002",
  description: "Flags instructions, secrets requests, transfers and hidden payloads in untrusted text.",
  validate(input) {
    const text = textField(input, "text", MAX_SCAN_CHARS);
    return text.ok ? { ok: true, value: { text: text.value } } : text;
  },
  async run({ text }, ctx) {
    return hybridInjection(text, scanText(text), ctx.ai);
  },
};

const textSentiment: LiveSkill<{ text: string }> = {
  key: "pulse/text-sentiment",
  price: "0.005",
  description: "Bullish, neutral or bearish score for market text, with the terms that drove it.",
  validate(input) {
    const text = textField(input, "text", MAX_SENTIMENT_CHARS);
    return text.ok ? { ok: true, value: { text: text.value } } : text;
  },
  async run({ text }, ctx) {
    return hybridSentiment(text, analyzeSentiment(text), ctx.ai);
  },
};

const walletProfiler: LiveSkill<{ address: `0x${string}` }> = {
  key: "tally/wallet-profiler",
  price: "0.01",
  description: "Live ETH and USDG balances, activity, contract check, ERC-8004 identities and Priors loan record for any address on chain 4663.",
  validate(input) {
    const address = isObject(input) ? parseAddress(input.address) : null;
    return address ? { ok: true, value: { address } } : { ok: false, error: "address must be a 0x address" };
  },
  async run({ address }, ctx) {
    // The credit record is an extra fact: when Priors cannot be reached the profile is still answered, with credit null.
    const [profile, credit] = await Promise.all([profileWallet(ctx.client, ctx.reads, address, ctx.network), (ctx.credit ?? priorsCredit)(address)]);
    if (credit?.verdict === "repaid") profile.labels.push("priors-repaid");
    if (credit?.verdict === "defaulted") profile.labels.push("priors-defaulted");
    return hybridWallet({ ...profile, credit }, ctx.ai);
  },
};

const chainSnapshotSkill: LiveSkill<{ blocks: number }> = {
  key: "tally/chain-snapshot",
  price: "0.001",
  description: "Latest block, base fee, gas usage and average block time on chain 4663.",
  validate(input) {
    if (input !== undefined && input !== null && !isObject(input)) return { ok: false, error: "input must be an object" };
    const raw = isObject(input) ? input.blocks : undefined;
    if (raw === undefined) return { ok: true, value: { blocks: 100 } };
    if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 1000) return { ok: false, error: "blocks must be an integer from 1 to 1000" };
    return { ok: true, value: { blocks: raw } };
  },
  async run({ blocks }, ctx) {
    return chainSnapshot(ctx.client, ctx.network, blocks);
  },
};

/** Optional `deep: true`: a Claude pass over the already-redacted text for secrets and personal data patterns miss. */
function deepField(input: unknown): Validation<boolean> {
  const deep = isObject(input) ? input.deep : undefined;
  if (deep === undefined || deep === null) return { ok: true, value: false };
  return typeof deep === "boolean" ? { ok: true, value: deep } : { ok: false, error: "deep must be true or false" };
}

const secretScan: LiveSkill<{ text: string; deep: boolean }> = {
  key: "bastion/secret-scan",
  price: "0.003",
  description: "Finds private keys, seed phrases, API keys and passwords in text and returns a redacted copy.",
  validate(input) {
    const text = textField(input, "text", MAX_SECRET_CHARS);
    if (!text.ok) return text;
    const deep = deepField(input);
    return deep.ok ? { ok: true, value: { text: text.value, deep: deep.value } } : deep;
  },
  async run({ text, deep }, ctx) {
    const rules = scanSecrets(text);
    return deep ? hybridSecrets(rules, ctx.ai) : { ...rules, engine: "rules" as const, ai: null };
  },
};

const urlRisk: LiveSkill<{ url: string }> = {
  key: "bastion/url-risk",
  price: "0.004",
  description:
    "Scores a link for phishing without visiting it: three community phishing lists, domain age, DNS, look-alike domains, mixed alphabets and hidden hosts.",
  validate(input) {
    const url = textField(input, "url", MAX_URL_CHARS);
    if (!url.ok) return url;
    return analyzeUrl(url.value) ? { ok: true, value: { url: url.value } } : { ok: false, error: "url is not a valid URL" };
  },
  async run({ url }, ctx) {
    return hybridUrl((await checkUrl(url))!, ctx.ai);
  },
};

const piiRedact: LiveSkill<{ text: string; types: PiiType[]; deep: boolean }> = {
  key: "bastion/pii-redact",
  price: "0.003",
  description: "Masks emails, phone numbers, card numbers, IBANs, IP addresses and national ID numbers in text.",
  validate(input) {
    const text = textField(input, "text", MAX_PII_CHARS);
    if (!text.ok) return text;
    const deep = deepField(input);
    if (!deep.ok) return deep;
    const raw = (input as Record<string, unknown>).types;
    if (raw === undefined) return { ok: true, value: { text: text.value, types: [...PII_TYPES], deep: deep.value } };
    if (!Array.isArray(raw) || !raw.length || raw.some((t) => !PII_TYPES.includes(t))) {
      return { ok: false, error: `types must be a non-empty list of: ${PII_TYPES.join(", ")}` };
    }
    return { ok: true, value: { text: text.value, types: raw as PiiType[], deep: deep.value } };
  },
  async run({ text, types, deep }, ctx) {
    const rules = redactPii(text, types);
    return deep ? hybridPii(rules, ctx.ai) : { ...rules, engine: "rules" as const, ai: null };
  },
};

const txExplainer: LiveSkill<{ hash: Hex }> = {
  key: "scope/tx-explainer",
  price: "0.004",
  description: "Explains any transaction on chain 4663 in plain sentences: payments, token moves, approvals, fees and risks.",
  validate(input) {
    const hash = isObject(input) ? input.hash : undefined;
    return typeof hash === "string" && /^0x[0-9a-fA-F]{64}$/.test(hash) ? { ok: true, value: { hash: hash.toLowerCase() as Hex } } : { ok: false, error: "hash must be a transaction hash" };
  },
  async run({ hash }, ctx) {
    return hybridTx(await explainTransaction(ctx.client, hash, ctx.network), ctx.ai);
  },
};

const tokenInspector: LiveSkill<{ token: `0x${string}`; holder: `0x${string}` | null }> = {
  key: "scope/token-inspector",
  price: "0.005",
  description: "Reads a token contract on chain 4663: supply, decimals, owner, upgradeability, pause and signature features, plus a holder balance.",
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    const token = parseAddress(input.token);
    if (!token) return { ok: false, error: "token must be a 0x address" };
    if (input.holder === undefined || input.holder === null) return { ok: true, value: { token, holder: null } };
    const holder = parseAddress(input.holder);
    return holder ? { ok: true, value: { token, holder } } : { ok: false, error: "holder must be a 0x address" };
  },
  async run({ token, holder }, ctx) {
    return hybridToken(await inspectToken(ctx.client, token, holder, ctx.network), ctx.ai);
  },
};

const dependencyAudit: LiveSkill<{ packages: PackageRef[] }> = {
  key: "patch/dependency-audit",
  price: "0.005",
  description: "Checks up to 50 packages (npm, PyPI, Go, crates.io, Maven and more) or a package.json against OSV.dev for known vulnerabilities and fixed versions.",
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    let packages: PackageRef[] = [];
    if (input.manifest !== undefined) {
      const parsed = packagesFromManifest(input.manifest);
      if (typeof parsed === "string") return { ok: false, error: parsed };
      packages = parsed;
    }
    if (input.packages !== undefined) {
      if (!Array.isArray(input.packages)) return { ok: false, error: "packages must be a list of { ecosystem, name, version }" };
      for (const p of input.packages) {
        if (!isObject(p) || typeof p.name !== "string" || !p.name.trim() || typeof p.version !== "string" || !p.version.trim()) {
          return { ok: false, error: "each package needs a name and a version" };
        }
        const ecosystem = (p.ecosystem ?? "npm") as Ecosystem;
        if (!ECOSYSTEMS.includes(ecosystem)) return { ok: false, error: `ecosystem must be one of: ${ECOSYSTEMS.join(", ")}` };
        packages.push({ ecosystem, name: p.name.trim().slice(0, 214), version: p.version.trim().replace(/^v/, "").slice(0, 64) });
      }
    }
    if (!packages.length) return { ok: false, error: "send packages: [{ ecosystem, name, version }] or a package.json as manifest" };
    if (packages.length > MAX_PACKAGES) return { ok: false, error: `at most ${MAX_PACKAGES} packages per call` };
    return { ok: true, value: { packages } };
  },
  async run({ packages }, ctx) {
    return hybridAudit(await auditPackages(packages), ctx.ai);
  },
};

const packageTrustSkill: LiveSkill<{ name: string; ecosystem: "npm" | "PyPI" }> = {
  key: "patch/package-trust",
  price: "0.004",
  description: "Decides whether an npm or PyPI package is safe to install: malware reports, typo-squatting, install scripts, age, downloads and known vulnerabilities.",
  validate(input) {
    if (!isObject(input) || typeof input.name !== "string" || !/^(@[a-z0-9][\w.-]*\/)?[A-Za-z0-9][\w.-]{0,213}$/.test(input.name.trim())) {
      return { ok: false, error: "name must be a package name" };
    }
    const ecosystem = input.ecosystem ?? "npm";
    if (ecosystem !== "npm" && ecosystem !== "PyPI") return { ok: false, error: "ecosystem must be npm or PyPI" };
    return { ok: true, value: { name: input.name.trim(), ecosystem } };
  },
  async run({ name, ecosystem }, ctx) {
    return hybridTrust(await packageTrust(ecosystem, name), ctx.ai);
  },
};

const tokenPrice: LiveSkill<{ tokens: string[] }> = {
  key: "ticker/token-price",
  price: "0.002",
  description: "Current USD prices with 24-hour and 7-day change for up to 20 tokens, by symbol or chain:address.",
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    const list = typeof input.token === "string" ? [input.token] : input.tokens;
    if (!Array.isArray(list) || !list.length || list.some((t) => typeof t !== "string" || !t.trim() || t.length > 120)) {
      return { ok: false, error: 'tokens must be a list such as ["ETH", "BTC", "ethereum:0x…"]' };
    }
    if (list.length > MAX_TOKENS) return { ok: false, error: `at most ${MAX_TOKENS} tokens per call` };
    return { ok: true, value: { tokens: list.map((t: string) => t.trim()) } };
  },
  async run({ tokens }) {
    return tokenPrices(tokens);
  },
};

const defiStatsSkill: LiveSkill<{ name: string }> = {
  key: "ticker/defi-stats",
  price: "0.003",
  description: "Total value locked, 1-day and 7-day change, rank and top chains for a DeFi protocol (with all its versions) or a chain.",
  validate(input) {
    const name = textField(input, "name", 80);
    return name.ok ? { ok: true, value: { name: name.value.trim() } } : name;
  },
  async run({ name }) {
    return defiStats(name);
  },
};

const pageReader: LiveSkill<{ url: string }> = {
  key: "sage/page-reader",
  price: "0.004",
  description: "Reads a public web page and returns its clean main text, title, author, date, headings, links and key points.",
  validate(input) {
    const url = textField(input, "url", 2_048);
    if (!url.ok) return url;
    return /^https:\/\//i.test(url.value.trim()) ? { ok: true, value: { url: url.value.trim() } } : { ok: false, error: "url must start with https://" };
  },
  async run({ url }, ctx) {
    return hybridPage(await readPage(url), ctx.ai);
  },
};

const summarize: LiveSkill<{ text?: string; url?: string; sentences: number }> = {
  key: "sage/summarize",
  price: "0.003",
  description: "Summarises a text or web page: the most central sentences quoted as written (TextRank), plus a Claude-written tl;dr and bullet points, key phrases, language and reading time.",
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    const n = input.sentences ?? 5;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 10) return { ok: false, error: "sentences must be an integer from 1 to 10" };
    if (typeof input.url === "string") {
      return /^https:\/\//i.test(input.url.trim()) ? { ok: true, value: { url: input.url.trim(), sentences: n } } : { ok: false, error: "url must start with https://" };
    }
    const text = textField(input, "text", MAX_SUMMARY_CHARS);
    return text.ok ? { ok: true, value: { text: text.value, sentences: n } } : { ok: false, error: "send text (up to 50,000 characters) or an https url" };
  },
  async run({ text, url, sentences }, ctx) {
    if (url) {
      const page = await readPage(url);
      return hybridSummary(page.text, sentences, { source: { url: page.finalUrl, title: page.title }, ...summarizeText(page.text, sentences) }, ctx.ai);
    }
    return hybridSummary(text!, sentences, summarizeText(text!, sentences), ctx.ai);
  },
};

const wiki: LiveSkill<{ query: string; lang: (typeof WIKI_LANGS)[number] }> = {
  key: "sage/wiki-lookup",
  price: "0.002",
  description: "Finds the best Wikipedia article for a topic in 17 languages and returns its summary, link, Wikidata id and close matches.",
  validate(input) {
    const query = textField(input, "query", 200);
    if (!query.ok) return query;
    const lang = (input as Record<string, unknown>).lang ?? "en";
    if (!WIKI_LANGS.includes(lang as never)) return { ok: false, error: `lang must be one of: ${WIKI_LANGS.join(", ")}` };
    return { ok: true, value: { query: query.value.trim(), lang: lang as (typeof WIKI_LANGS)[number] } };
  },
  async run({ query, lang }) {
    return wikiLookup(query, lang);
  },
};

/** An optional whole number in [min, max], or the default when absent. */
function intField(input: Record<string, unknown>, field: string, min: number, max: number, fallback: number): Validation<number> {
  const v = input[field];
  if (v === undefined || v === null) return { ok: true, value: fallback };
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) return { ok: false, error: `${field} must be a whole number from ${min} to ${max}` };
  return { ok: true, value: v };
}

function queryField(input: unknown, required: boolean): Validation<string | null> {
  const q = isObject(input) ? input.query : undefined;
  if (q === undefined || q === null || (typeof q === "string" && !q.trim())) {
    return required ? { ok: false, error: "query must be a search term" } : { ok: true, value: null };
  }
  if (typeof q !== "string" || q.trim().length < 2 || q.length > 200) return { ok: false, error: "query must be 2 to 200 characters" };
  return { ok: true, value: q.trim() };
}

const cryptoNewsSkill: LiveSkill<{ query: string | null; hours: number; limit: number }> = {
  key: "herald/crypto-news",
  price: "0.003",
  description: "Latest crypto headlines from CoinDesk, Cointelegraph, Decrypt, The Block and Bitcoin Magazine, filtered by keywords and deduplicated.",
  validate(input) {
    if (input !== undefined && input !== null && !isObject(input)) return { ok: false, error: "input must be an object" };
    const o = (input ?? {}) as Record<string, unknown>;
    const query = queryField(o, false);
    if (!query.ok) return query;
    const hours = intField(o, "hours", 1, 168, 24);
    if (!hours.ok) return hours;
    const limit = intField(o, "limit", 1, 30, 10);
    if (!limit.ok) return limit;
    return { ok: true, value: { query: query.value, hours: hours.value, limit: limit.value } };
  },
  async run({ query, hours, limit }, ctx) {
    return hybridNews(await cryptoNews(query, hours, limit), ctx.ai);
  },
};

const hnSearchSkill: LiveSkill<{ query: string; sort: "relevance" | "date"; days: number; minPoints: number; limit: number }> = {
  key: "herald/hn-search",
  price: "0.002",
  description: "Hacker News stories for a topic with points, comment counts and discussion links, by relevance or date.",
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    const query = queryField(input, true);
    if (!query.ok) return query;
    const sort = input.sort ?? "relevance";
    if (sort !== "relevance" && sort !== "date") return { ok: false, error: "sort must be relevance or date" };
    const days = intField(input, "days", 1, 3650, 30);
    if (!days.ok) return days;
    const minPoints = intField(input, "minPoints", 0, 10_000, 0);
    if (!minPoints.ok) return minPoints;
    const limit = intField(input, "limit", 1, 30, 10);
    if (!limit.ok) return limit;
    return { ok: true, value: { query: query.value!, sort, days: days.value, minPoints: minPoints.value, limit: limit.value } };
  },
  async run({ query, sort, days, minPoints, limit }) {
    return hnSearch(query, sort, days, minPoints, limit);
  },
};

const socialSearchSkill: LiveSkill<{ query: string; sort: "top" | "latest"; limit: number }> = {
  key: "herald/social-search",
  price: "0.003",
  description: "Public Bluesky posts about a topic with engagement counts, per-post sentiment and an overall reach-weighted mood.",
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    const query = queryField(input, true);
    if (!query.ok) return query;
    const sort = input.sort ?? "top";
    if (sort !== "top" && sort !== "latest") return { ok: false, error: "sort must be top or latest" };
    const limit = intField(input, "limit", 1, 25, 15);
    if (!limit.ok) return limit;
    return { ok: true, value: { query: query.value!, sort, limit: limit.value } };
  },
  async run({ query, sort, limit }, ctx) {
    return hybridSocial(await socialSearch(query, sort, limit), ctx.ai);
  },
};

const xPulseSkill: LiveSkill<{ query: string; days: number; handles: string[]; limit: number }> = {
  key: "herald/x-pulse",
  price: "0.05",
  needsAi: true,
  description: "Live crypto and web3 posts from X on a topic, read by Grok: mood, score, themes and the cited posts with their links.",
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    const query = queryField(input, true);
    if (!query.ok) return query;
    const days = intField(input, "days", 1, 7, 2);
    if (!days.ok) return days;
    const limit = intField(input, "limit", 1, 10, 8);
    if (!limit.ok) return limit;
    const raw = input.handles ?? [];
    if (!Array.isArray(raw) || raw.length > 10 || raw.some((h) => typeof h !== "string" || !/^@?[A-Za-z0-9_]{1,15}$/.test(h.trim()))) {
      return { ok: false, error: "handles must be a list of up to 10 X handles" };
    }
    return { ok: true, value: { query: query.value!, days: days.value, limit: limit.value, handles: raw.map((h: string) => h.trim().replace(/^@/, "")) } };
  },
  async run(input, ctx) {
    return xPulse(input, ctx.ai);
  },
};

const positionPlan: LiveSkill<{ collateral: string; amount: number; borrow?: number; market?: `0x${string}` }> = {
  key: "margin/position-plan",
  price: "0.01",
  description: "Plans a USDG loan against a Robinhood stock token on Morpho Blue: liquidation price, how far the stock can fall, interest, stress table and safe borrow limits.",
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    const market = input.market === undefined ? undefined : parseMarketId(input.market);
    if (market === null) return { ok: false, error: "market must be a 32-byte Morpho market id" };
    const collateral = typeof input.collateral === "string" ? input.collateral.trim().toUpperCase() : "";
    const symbols = [...new Set(currentMarkets().map((m) => m.symbol))];
    if (!market && !symbols.includes(collateral)) return { ok: false, error: `collateral must be one of ${symbols.join(", ")}, or pass a market id` };
    const amount = Number(input.amount);
    if (!(Number.isFinite(amount) && amount > 0 && amount <= 1e9)) return { ok: false, error: "amount must be the number of stock tokens, above 0" };
    const borrow = input.borrow === undefined ? undefined : Number(input.borrow);
    if (borrow !== undefined && !(Number.isFinite(borrow) && borrow >= 0 && borrow <= 1e12)) return { ok: false, error: "borrow must be a USDG amount, 0 or more" };
    return { ok: true, value: { collateral: collateral || "MARKET", amount, ...(borrow !== undefined ? { borrow } : {}), ...(market ? { market } : {}) } };
  },
  async run(input, ctx) {
    return hybridMarginPlan(await planPosition(ctx.client as unknown as MarginReader, input, ctx.network, await loadMarkets()), ctx.ai);
  },
};

const positionCheck: LiveSkill<{ address: `0x${string}` }> = {
  key: "margin/position-check",
  price: "0.01",
  description: "Reads every Morpho Blue borrow position of an address on chain 4663: debt with interest, loan-to-value, liquidation price and how close it is to liquidation.",
  validate(input) {
    const address = isObject(input) ? parseOwner(input.address) : null;
    return address ? { ok: true, value: { address } } : { ok: false, error: "address must be a 0x address" };
  },
  async run({ address }, ctx) {
    return hybridMarginCheck(await checkPositions(ctx.client as unknown as MarginReader, address, ctx.network, { listed: await loadMarkets() }), ctx.ai);
  },
};

const positionWatch: LiveSkill<{ address: `0x${string}`; webhook: string; alertAt: AlertAt; newMarkets: boolean }> = {
  key: "margin/position-watch",
  price: "0.05",
  paidOnly: true,
  description: `Watches an address's Morpho Blue loans for ${WATCH_DAYS} days and posts a signed alert to your webhook when one gets close to liquidation, gets worse, stays critical, or recovers; optionally also when Morpho lists a new stock market.`,
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    const address = parseOwner(input.address);
    if (!address) return { ok: false, error: "address must be a 0x address" };
    const webhook = parseWebhook(input.webhook);
    if (!webhook) return { ok: false, error: "webhook must be an https:// URL of at most 500 characters" };
    const alertAt = input.alertAt === undefined ? "at_risk" : input.alertAt;
    if (alertAt !== "watch" && alertAt !== "at_risk") return { ok: false, error: 'alertAt must be "watch" (75% of the way to liquidation) or "at_risk" (90%)' };
    if (input.newMarkets !== undefined && typeof input.newMarkets !== "boolean") return { ok: false, error: "newMarkets must be true or false" };
    return { ok: true, value: { address, webhook, alertAt, newMarkets: input.newMarkets === true } };
  },
  async run(input, ctx) {
    const client = ctx.client as unknown as MarginReader;
    // Fails before anything is stored when watches cannot be signed, so nobody pays for one that cannot work.
    watchSecret("check");
    const marketIds = await collateralMarkets(client, input.address);
    const check = await checkPositions(client, input.address, ctx.network, { listed: await loadMarkets(), marketIds });
    const { watch, renewed } = await startWatch(input, check.positions, marketIds, { fetch });
    return {
      watchId: watch.id,
      secret: watchSecret(watch.id),
      address: watch.address,
      webhook: watch.webhook,
      alertAt: watch.alertAt,
      newMarkets: watch.newMarkets,
      expiresAt: new Date(watch.expiresAt).toISOString(),
      renewed,
      positions: check.positions
        .filter((p) => p.status !== "no_debt")
        .map((p) => ({ symbol: p.market.collateral.symbol, market: p.market.id, status: p.status, debtUsdg: p.debtUsdg, ltvPercent: p.ltvPercent, liquidationPriceUsdg: p.liquidationPriceUsdg, dropToLiquidationPercent: p.dropToLiquidationPercent })),
      events: ["margin.watch_started (sent now)", "margin.alert", "margin.recovered", ...(watch.newMarkets ? ["margin.new_market"] : [])],
      signature: { header: "X-Merx-Signature", value: "sha256=<hex HMAC-SHA256 of the raw request body, keyed with secret>", sdk: "readMerxWebhook(request, secret) in @merxagent/sdk 0.10+" },
      stop: { method: "DELETE", url: `${SITE_URL}/api/margin/watch`, body: { watchId: watch.id, secret: "<secret>" } },
    };
  },
};

const tokenReport: LiveSkill<{ token: `0x${string}` }> = {
  key: "swarm/token-report",
  price: "0.02",
  description: "Due diligence on any token on Robinhood Chain by a team of agents: contract powers, verified source, liquidity and pools, deployer record, prompt-injection in its metadata, news and posts.",
  validate(input) {
    const token = isObject(input) ? parseAddress(input.token) : null;
    return token ? { ok: true, value: { token } } : { ok: false, error: "token must be a 0x address" };
  },
  async run({ token }, ctx) {
    const report = await tokenDueDiligence(token, ctx.network, {
      inspect: (t) => inspectToken(ctx.client, t, null, ctx.network),
      market: async (t) => parseDexScreener(await fetchJson(`https://api.dexscreener.com/latest/dex/tokens/${t}`, { timeoutMs: 8_000 }), t),
      sourcify: async (t) => {
        const r = await fetchJson<{ match?: unknown }>(`https://sourcify.dev/server/v2/contract/4663/${t}`, { allow404: true, timeoutMs: 8_000 });
        return r?.match === "exact_match" || r?.match === "match" ? r.match : null;
      },
      metadata: (t) => tokenMetadata(ctx.client as never, t),
      beacon: (t) => beaconOf(ctx.client, t),
      issuers: { [ctx.reads.usdg.toLowerCase()]: "USDG's issuer" },
      profile: (a) => profileWallet(ctx.client, ctx.reads, a, ctx.network),
      credit: (a) => (ctx.credit ?? priorsCredit)(a),
      scan: scanText,
      // News and posts are extras around the on-chain checks, so Shield Mode leaves them out.
      // Searches match loosely, so Swarm reads more than it reports and keeps only what names the token.
      news: ctx.private ? null : (q) => cryptoNews(q, 72, 25),
      social: ctx.private ? null : (q) => socialSearch(q, "latest", 25),
    });
    return hybridSwarm(report, ctx.ai);
  },
};

/** Runs a router task against the live skills, ordered by their uptime over the last 30 days. */
async function routed<I, A>(task: Task<I, A>, input: I, ctx: LiveContext) {
  const health = await loadHealth().catch(() => null);
  const r = await route(task, input, ctx, { skills: LIVE_SKILLS, uptime: (k) => (health ? uptimePercent(health, k, 30) : null) });
  return { task: r.task, ...r.answer, servedBy: r.servedBy, tried: r.tried, records: r.records, raw: r.raw };
}

const routerTokenCheck: LiveSkill<{ token: `0x${string}` }> = {
  key: "router/token-check",
  price: "0.02",
  description: "Checks a token on Robinhood Chain with the Merx skill that has the best record (Swarm, then Scope), moving to the next if one fails before you are charged. One answer shape: verdict, coverage and findings.",
  validate(input) {
    const token = isObject(input) ? parseAddress(input.token) : null;
    return token ? { ok: true, value: { token } } : { ok: false, error: "token must be a 0x address" };
  },
  run: (input, ctx) => routed(TOKEN_CHECK, input, ctx),
};

const routerCryptoMood: LiveSkill<{ query: string; days: number }> = {
  key: "router/crypto-mood",
  price: "0.05",
  description: "The mood toward a crypto or web3 topic from the Merx skill that has the best record (X read by Grok, then Bluesky), moving to the next if one fails before you are charged. One answer shape: mood, score, summary and posts.",
  validate(input) {
    if (!isObject(input)) return { ok: false, error: "input must be an object" };
    const query = queryField(input, true);
    if (!query.ok) return query;
    const days = intField(input, "days", 1, 7, 2);
    if (!days.ok) return days;
    return { ok: true, value: { query: query.value!, days: days.value } };
  },
  run: (input, ctx) => routed(CRYPTO_MOOD, input, ctx),
};

export const LIVE_SKILLS: Record<string, LiveSkill<never, unknown>> = Object.fromEntries(
  [
    injectionScan,
    textSentiment,
    walletProfiler,
    chainSnapshotSkill,
    secretScan,
    urlRisk,
    piiRedact,
    txExplainer,
    tokenInspector,
    dependencyAudit,
    packageTrustSkill,
    tokenPrice,
    defiStatsSkill,
    pageReader,
    summarize,
    wiki,
    cryptoNewsSkill,
    hnSearchSkill,
    socialSearchSkill,
    xPulseSkill,
    positionPlan,
    positionCheck,
    positionWatch,
    tokenReport,
    routerTokenCheck,
    routerCryptoMood,
  ].map((s) => [s.key, s as unknown as LiveSkill<never, unknown>]),
);

export const LIVE_SKILL_KEYS = Object.keys(LIVE_SKILLS);
