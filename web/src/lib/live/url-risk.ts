// URL risk check: scores a link for phishing signs without visiting it. Every signal is listed with its weight,
// so an agent can see why a link was flagged instead of trusting a bare score.

import { domainToUnicode } from "node:url";
import { cached, fetchJson, levenshtein } from "./net.ts";

export const MAX_URL_CHARS = 2_048;

export interface UrlSignal {
  signal: string;
  weight: number;
  detail: string;
}

export interface UrlRisk {
  url: string;
  host: string;
  verdict: "low" | "medium" | "high";
  score: number;
  imitates: string | null;
  signals: UrlSignal[];
}

// Domains often imitated in wallet and account phishing.
const BRANDS = [
  "metamask.io", "uniswap.org", "coinbase.com", "binance.com", "kraken.com", "robinhood.com", "opensea.io", "etherscan.io",
  "phantom.app", "rabby.io", "ledger.com", "trezor.io", "walletconnect.com", "reown.com", "rainbow.me", "safe.global",
  "aave.com", "lido.fi", "curve.fi", "1inch.io", "arbitrum.io", "optimism.io", "base.org", "circle.com", "paypal.com",
  "google.com", "apple.com", "microsoft.com", "github.com", "x.com", "twitter.com", "discord.com", "telegram.org",
  "anthropic.com", "openai.com", "merxagent.com",
];
const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly", "rb.gy", "shorturl.at", "tiny.cc", "s.id"]);
const RISKY_TLDS = new Set(["zip", "mov", "top", "xyz", "click", "country", "kim", "gq", "tk", "ml", "cf", "ga", "work", "rest", "cam", "lol", "quest", "support", "buzz"]);
const RISKY_WORDS = ["login", "signin", "verify", "wallet", "connect", "claim", "airdrop", "seed", "recover", "unlock", "bonus", "giveaway", "reward", "secure", "update", "validate", "restore", "sync"];
const TWO_PART_SUFFIXES = new Set(["co.uk", "com.au", "co.id", "or.id", "go.id", "ac.id", "co.jp", "com.br", "com.sg", "co.in"]);
// Free hosting where anyone gets a subdomain; each subdomain is its own site, and a favourite for throwaway phishing pages.
const HOSTING_SUFFIXES = new Set([
  "netlify.app", "pages.dev", "vercel.app", "github.io", "gitlab.io", "web.app", "firebaseapp.com", "herokuapp.com", "workers.dev",
  "onrender.com", "glitch.me", "repl.co", "surge.sh", "fly.dev", "azurewebsites.net", "blogspot.com", "wixsite.com", "weebly.com",
  "webflow.io", "framer.app", "framer.website", "ngrok.io", "ngrok-free.app", "arweave.net", "4everland.app", "fleek.co", "on.fleek.co",
  "replit.app", "web3.storage", "ipfs.dweb.link", "translate.goog",
]);

/** Maps look-alike characters to the letters they imitate. */
const unconfuse = (s: string) =>
  s
    .replace(/rn/g, "m")
    .replace(/vv/g, "w")
    .replace(/0/g, "o")
    .replace(/[1|]/g, "l")
    .replace(/3/g, "e")
    .replace(/5/g, "s");

function registrable(host: string): string {
  const parts = host.split(".");
  const lastTwo = parts.slice(-2).join(".");
  return (TWO_PART_SUFFIXES.has(lastTwo) || HOSTING_SUFFIXES.has(lastTwo)) && parts.length > 2 ? parts.slice(-3).join(".") : lastTwo;
}

export function parseCheckedUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
}

export function analyzeUrl(raw: string): UrlRisk | null {
  const url = parseCheckedUrl(raw);
  if (!url) return null;
  const signals: UrlSignal[] = [];
  const add = (signal: string, weight: number, detail: string) => signals.push({ signal, weight, detail });
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  let imitates: string | null = null;

  if (["javascript:", "data:", "file:", "vbscript:"].includes(url.protocol)) add("dangerous-scheme", 1, `${url.protocol} links run code or open local content`);
  else if (url.protocol === "http:") add("no-https", 0.15, "Not encrypted; anything typed can be read or altered");
  else if (url.protocol !== "https:") add("unusual-scheme", 0.3, `Uses ${url.protocol}`);

  if (url.username || url.password) add("userinfo", 0.5, "Text before @ disguises the real destination host");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) add("ip-host", 0.35, "Points at a raw IP address instead of a domain");
  if (url.port) add("custom-port", 0.15, `Uses port ${url.port}`);

  if (host && !host.startsWith("[")) {
    const unicode = domainToUnicode(host);
    if (host.split(".").some((l) => l.startsWith("xn--"))) {
      const scripts = new Set(
        [...unicode.replace(/[.\-0-9]/g, "")].map((ch) => (/[a-z]/i.test(ch) ? "latin" : /[Ѐ-ӿ]/.test(ch) ? "cyrillic" : /[Ͱ-Ͽ]/.test(ch) ? "greek" : "other")),
      );
      add(
        scripts.size > 1 ? "mixed-script" : "punycode",
        scripts.size > 1 ? 0.6 : 0.3,
        scripts.size > 1 ? `Mixes alphabets (${[...scripts].join(", ")}) to look like another name: ${unicode}` : `Internationalized name shown as ${unicode}`,
      );
    }

    const site = registrable(unicode);
    const official = BRANDS.find((b) => host === b || host.endsWith(`.${b}`));
    if (official) {
      add("official-domain", -0.4, `Belongs to ${official}`);
    } else {
      const name = site.split(".")[0];
      for (const brand of BRANDS) {
        const brandName = brand.split(".")[0];
        if (brandName.length < 4) continue;
        const near = name !== brandName && (levenshtein(name, brandName) <= (brandName.length >= 8 ? 2 : 1) || unconfuse(name) === brandName);
        const embedded = host.includes(brandName) && site !== brand;
        if (near || embedded) {
          imitates = brand;
          add("lookalike", near ? 0.6 : 0.5, near ? `"${site}" is one or two characters away from ${brand}` : `Uses the name "${brandName}" on a domain that is not ${brand}`);
          break;
        }
      }
    }

    if (SHORTENERS.has(host)) add("shortener", 0.25, "A link shortener hides the final destination");
    const hosting = [...HOSTING_SUFFIXES].find((h) => host.endsWith(`.${h}`));
    if (hosting) add("free-hosting", 0.15, `Hosted on a free ${hosting} subdomain, common for short-lived phishing pages`);
    const tld = host.split(".").pop() ?? "";
    if (RISKY_TLDS.has(tld)) add("risky-tld", 0.2, `.${tld} domains are cheap and common in abuse`);
    if (host.split(".").length >= 5) add("deep-subdomain", 0.15, "Many subdomain levels, often used to bury the real domain");
    if ((site.match(/-/g) ?? []).length >= 2) add("hyphenated", 0.1, "Several hyphens in the domain name");
  }

  const words = RISKY_WORDS.filter((w) => `${host}${url.pathname}${url.search}`.toLowerCase().includes(w));
  if (words.length) add("bait-words", Math.min(0.1 * words.length, 0.3), `Contains ${words.map((w) => `"${w}"`).join(", ")}`);
  if (url.href.length > 200) add("long-url", 0.1, `${url.href.length} characters long`);
  if (/[?&](?:redirect|url|next|return|goto|dest)=https?/i.test(url.search)) add("open-redirect", 0.2, "Passes another URL to redirect to");

  const score = Math.round(Math.min(1, Math.max(0, signals.reduce((s, x) => s + x.weight, 0))) * 100) / 100;
  return {
    url: url.href,
    host,
    verdict: score >= 0.6 ? "high" : score >= 0.25 ? "medium" : "low",
    score,
    imitates,
    signals: signals.sort((a, b) => b.weight - a.weight),
  };
}

// ---------- Live intelligence: community phishing lists, domain age and DNS ----------

interface Lists {
  deny: Map<string, string[]>; // domain → lists that report it
  allow: Set<string>;
  brands: string[];
  checked: string[];
}

const LIST_SOURCES = {
  metamask: "https://raw.githubusercontent.com/MetaMask/eth-phishing-detect/main/src/config.json",
  polkadot: "https://raw.githubusercontent.com/polkadot-js/phishing/master/all.json",
  scamsniffer: "https://raw.githubusercontent.com/scamsniffer/scam-database/main/blacklist/domains.json",
};

const lists = () =>
  cached("phishing-lists", 6 * 3600_000, async (): Promise<Lists> => {
    const opts = { maxBytes: 20_000_000, timeoutMs: 15_000 };
    const [mm, pd, ss] = await Promise.allSettled([
      fetchJson<{ fuzzylist: string[]; whitelist: string[]; blacklist: string[] }>(LIST_SOURCES.metamask, opts),
      fetchJson<{ allow: string[]; deny: string[] }>(LIST_SOURCES.polkadot, opts),
      fetchJson<string[]>(LIST_SOURCES.scamsniffer, opts),
    ]);
    const deny = new Map<string, string[]>();
    const add = (domains: string[] | undefined, source: string) => {
      for (const d of domains ?? []) {
        const k = d.toLowerCase();
        const cur = deny.get(k);
        if (cur) cur.push(source);
        else deny.set(k, [source]);
      }
    };
    const checked: string[] = [];
    const allow = new Set<string>();
    const brands = [...BRANDS];
    if (mm.status === "fulfilled" && mm.value) {
      add(mm.value.blacklist, "MetaMask phishing list");
      mm.value.whitelist.forEach((d) => allow.add(d.toLowerCase()));
      brands.push(...mm.value.fuzzylist.filter((b) => !brands.includes(b)));
      checked.push("MetaMask phishing list");
    }
    if (pd.status === "fulfilled" && pd.value) {
      add(pd.value.deny, "Polkadot phishing list");
      pd.value.allow.forEach((d) => allow.add(d.toLowerCase()));
      checked.push("Polkadot phishing list");
    }
    if (ss.status === "fulfilled" && Array.isArray(ss.value)) {
      add(ss.value, "ScamSniffer database");
      checked.push("ScamSniffer database");
    }
    // Without any list the check would silently miss known phishing; fail so the call is not charged.
    if (!checked.length) throw new Error("Phishing lists are unavailable right now");
    return { deny, allow, brands, checked };
  });

/** The host and each parent domain down to the registrable one: a.b.evil.com → a.b.evil.com, b.evil.com, evil.com. */
function suffixes(host: string): string[] {
  const parts = host.split(".");
  const min = registrable(host).split(".").length;
  return Array.from({ length: Math.max(1, parts.length - min + 1) }, (_, i) => parts.slice(i).join("."));
}

async function domainAge(domain: string): Promise<{ registered: string | null; ageDays: number | null }> {
  type Rdap = { events?: { eventAction: string; eventDate: string }[] };
  const r = await fetchJson<Rdap>(`https://rdap.org/domain/${encodeURIComponent(domain)}`, {
    allow404: true,
    timeoutMs: 6_000,
    headers: { accept: "application/rdap+json" },
  }).catch(() => null);
  const date = r?.events?.find((e) => e.eventAction === "registration")?.eventDate ?? null;
  return { registered: date, ageDays: date ? Math.floor((Date.now() - Date.parse(date)) / 86_400_000) : null };
}

async function resolves(host: string): Promise<boolean | null> {
  type Doh = { Status: number };
  const r = await fetchJson<Doh>(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`, {
    headers: { accept: "application/dns-json" },
    timeoutMs: 4_000,
  }).catch(() => null);
  if (!r) return null;
  if (r.Status === 3) return false; // NXDOMAIN
  return r.Status === 0 ? true : null;
}

export interface UrlCheck extends UrlRisk {
  blocklists: { listed: boolean; matches: { domain: string; lists: string[] }[]; checked: string[] };
  domain: { registrable: string | null; resolves: boolean | null; registered: string | null; ageDays: number | null };
}

/** The heuristic analysis plus community phishing lists, registration age (RDAP) and DNS. */
export async function checkUrl(raw: string): Promise<UrlCheck | null> {
  const base = analyzeUrl(raw);
  if (!base) return null;
  const host = base.host;
  const isDomain = !!host && !/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && !host.startsWith("[") && host.includes(".");
  const site = isDomain ? registrable(host) : null;
  const [intel, age, dns] = await Promise.all([
    lists(),
    site ? domainAge(site) : Promise.resolve({ registered: null, ageDays: null }),
    isDomain ? resolves(host) : Promise.resolve(null),
  ]);

  const signals = [...base.signals];
  let imitates = base.imitates;
  const add = (signal: string, weight: number, detail: string) => signals.push({ signal, weight, detail });

  const matches = isDomain ? suffixes(host).flatMap((d) => (intel.deny.has(d) ? [{ domain: d, lists: intel.deny.get(d)! }] : [])) : [];
  const official = signals.some((s) => s.signal === "official-domain");
  const allowed = isDomain && suffixes(host).some((d) => intel.allow.has(d));
  if (matches.length) add("blocklisted", 1, `Reported as phishing: ${matches[0].domain} is on ${[...new Set(matches.flatMap((m) => m.lists))].join(", ")}`);
  else if (allowed && !official) add("allowlisted", -0.5, "On a curated allowlist of legitimate crypto sites");

  // Look-alikes of the wider crypto brand list, unless already caught.
  if (!imitates && site && !matches.length && !allowed && !official) {
    const name = site.split(".")[0];
    const hit = intel.brands.find((b) => {
      const n = registrable(b).split(".")[0];
      return n.length >= 5 && n !== name && (levenshtein(name, n) <= 1 || host.includes(n));
    });
    if (hit) {
      imitates = hit;
      add("lookalike", 0.5, `Resembles ${hit}, a frequently imitated crypto site`);
    }
  }

  if (age.ageDays !== null) {
    if (age.ageDays < 30) add("new-domain", 0.4, `Registered ${age.ageDays} days ago`);
    else if (age.ageDays < 180) add("young-domain", 0.15, `Registered ${age.ageDays} days ago`);
    else if (age.ageDays > 730 && !matches.length) add("established-domain", -0.1, `Registered ${Math.floor(age.ageDays / 365)} years ago`);
  }
  if (dns === false) add("no-dns", 0.3, "The domain does not exist (no DNS record)");

  const score = Math.round(Math.min(1, Math.max(0, signals.reduce((s, x) => s + x.weight, 0))) * 100) / 100;
  return {
    ...base,
    imitates,
    score,
    verdict: matches.length || score >= 0.6 ? "high" : score >= 0.25 ? "medium" : "low",
    signals: signals.sort((a, b) => b.weight - a.weight),
    blocklists: { listed: matches.length > 0, matches, checked: intel.checked },
    domain: { registrable: site, resolves: dns, registered: age.registered, ageDays: age.ageDays },
  };
}
