// Independent sellers can list their own paid skills. A listing is accepted only when:
//  - the endpoint is a public HTTPS URL that answers an unpaid request with a valid x402 quote in USDG on chain 4663,
//  - the quote pays the submitted address, and
//  - that address signed the listing (so only the wallet that gets paid can list or remove it).
// Listed endpoints are re-checked by the scheduled health job; ones that keep failing are hidden.

import { isIP } from "node:net";
import { lookup } from "node:dns/promises";
import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";
import { signedBy, type MessageVerifier } from "./wallet-signature.ts";
import { decodeHeader } from "../../sdk/src/encoding.ts";
import { listingMessage, removalMessage } from "./listing-message.ts";
import { MERX_SPLITTER } from "./contracts.ts";
import { trimDecimalZeros } from "./decimal.ts";
import { addSample, EMPTY_SUMMARY, type HealthSummary } from "./health.ts";
import { hostedSeller } from "./private-sales.ts";
import { readJson, updateDoc } from "./store.ts";

export const LISTINGS_DOC = "listings/index.json";
/** Daily up/down tallies of every listing's re-checks, by listing id: the uptime in a seller's reputation score. */
export const LISTING_HEALTH_DOC = "listings/uptime.json";
const USDG = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
const MAX_PRICE_UNITS = BigInt(10_000_000); // 10 USDG
const MAX_LISTINGS = 200;
const MAX_PER_OWNER = 10;
export const HIDE_AFTER_FAILURES = 3;
const SIGNATURE_WINDOW_MS = 15 * 60_000;

export interface Listing {
  id: string;
  agentName: string;
  name: string;
  summary: string;
  category: string;
  endpoint: string;
  price: string; // USDG, from the endpoint's own quote
  payTo: Address;
  input: Record<string, string>;
  output: Record<string, string>;
  sampleInput: Record<string, unknown>;
  createdAt: number;
  checkedAt: number;
  failures: number;
}

export interface Submission {
  agentName: string;
  name: string;
  summary: string;
  category: string;
  endpoint: string;
  payTo: string;
  input: Record<string, string>;
  output: Record<string, string>;
  sampleInput: Record<string, unknown>;
  issued: string; // ISO time the seller signed
  signature: string;
}

export { listingMessage, removalMessage } from "./listing-message.ts";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : "");

function schema(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const entries = Object.entries(v as Record<string, unknown>);
  if (!entries.length || entries.length > 20) return null;
  const out: Record<string, string> = {};
  for (const [k, t] of entries) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,40}$/.test(k) || typeof t !== "string" || !t.trim() || t.length > 120) return null;
    out[k] = t.trim();
  }
  return out;
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "skill";
}

// ── Network safety: only public HTTPS hosts on the default port ──

function privateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return privateIp(v.slice(7));
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
}

export type Resolver = (host: string) => Promise<string[]>;
const defaultResolver: Resolver = async (host) => (await lookup(host, { all: true })).map((r) => r.address);

export async function publicHttpsUrl(raw: string, resolve: Resolver = defaultResolver): Promise<URL | string> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Endpoint must be a full URL";
  }
  if (url.protocol !== "https:") return "Endpoint must use https://";
  if (url.port && url.port !== "443") return "Endpoint must use the default HTTPS port";
  if (url.username || url.password) return "Endpoint must not contain credentials";
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return "Endpoint must use a public domain name";
  let addresses: string[];
  try {
    addresses = await resolve(host);
  } catch {
    return "Endpoint's domain does not resolve";
  }
  if (!addresses.length || addresses.some(privateIp)) return "Endpoint must resolve to public addresses only";
  return url;
}

// ── Probe: the endpoint must quote a valid x402 payment ──

export type Probe = (url: string, body: string) => Promise<{ status: number; paymentRequired: string | null }>;
export const defaultProbe: Probe = async (url, body) => {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, redirect: "manual", signal: AbortSignal.timeout(10_000) });
  await res.body?.cancel().catch(() => {});
  return { status: res.status, paymentRequired: res.headers.get("PAYMENT-REQUIRED") };
};

export async function checkQuote(endpoint: string, sampleInput: unknown, payTo: Address, probe: Probe): Promise<{ ok: true; priceUnits: bigint } | { ok: false; error: string }> {
  let r;
  try {
    r = await probe(endpoint, JSON.stringify(sampleInput));
  } catch {
    return { ok: false, error: "Endpoint did not answer within 10 seconds" };
  }
  if (r.status !== 402) return { ok: false, error: `Endpoint answered ${r.status}; an unpaid request must get 402 Payment Required` };
  if (!r.paymentRequired) return { ok: false, error: "402 response has no PAYMENT-REQUIRED header" };
  let quote: { x402Version?: number; accepts?: { scheme?: string; network?: string; asset?: string; amount?: string; payTo?: string; extra?: { assetTransferMethod?: string; stealth?: { nonce?: unknown } } }[] };
  try {
    quote = decodeHeader(r.paymentRequired);
  } catch {
    return { ok: false, error: "PAYMENT-REQUIRED header is not valid base64 JSON" };
  }
  if (quote.x402Version !== 2) return { ok: false, error: "Quote must use x402 version 2" };
  const option = quote.accepts?.find((a) => a.scheme === "exact" && a.network === "eip155:4663" && a.asset?.toLowerCase() === USDG);
  if (!option) return { ok: false, error: "Quote must offer the exact scheme in USDG on eip155:4663" };
  if (!option.amount || !/^\d+$/.test(option.amount) || BigInt(option.amount) <= BigInt(0)) return { ok: false, error: "Quote amount is invalid" };
  if (BigInt(option.amount) > MAX_PRICE_UNITS) return { ok: false, error: "Price per call can be at most 10 USDG" };
  if (!option.payTo || !isAddress(option.payTo)) return { ok: false, error: "Quote has no valid pay-to address" };
  // An agent hosted by Merx is paid to MerxSplitter, which forwards the seller's share. Its URL names the seller: the
  // listing's own wallet, or a stealth meta-address for private sales.
  const hosted = hostedSeller(endpoint);
  if (hosted) {
    if (getAddress(option.payTo) !== MERX_SPLITTER) return { ok: false, error: "A Merx-hosted agent must be paid through MerxSplitter" };
    if (hosted.kind === "wallet" && hosted.address !== payTo) return { ok: false, error: "This hosted agent pays a different wallet than the one you submitted" };
  } else if (getAddress(option.payTo) !== payTo) {
    return { ok: false, error: "Quote pays a different address than the one you submitted" };
  }
  return { ok: true, priceUnits: BigInt(option.amount) };
}

const units = (u: bigint) => {
  const s = u.toString().padStart(7, "0");
  return trimDecimalZeros(`${s.slice(0, -6)}.${s.slice(-6)}`);
};

export interface ListingDeps {
  resolve?: Resolver;
  probe?: Probe;
  now?: () => number;
  /** Checks contract wallet signatures (EIP-1271, ERC-6492). Without it, only key signatures are accepted. */
  verifier?: MessageVerifier | null;
}

/** Validates, verifies ownership and probes the endpoint. Returns the stored listing or a precise error. */
export async function submitListing(raw: Submission, deps: ListingDeps = {}): Promise<{ ok: true; listing: Listing } | { ok: false; error: string }> {
  const now = deps.now?.() ?? Date.now();
  const agentName = text(raw.agentName, 40);
  const name = text(raw.name, 60);
  const summary = text(raw.summary, 200);
  const category = text(raw.category, 30) || "Other";
  if (agentName.length < 2 || name.length < 2) return { ok: false, error: "Agent and skill names need at least 2 characters" };
  if (summary.length < 10) return { ok: false, error: "Summary needs at least 10 characters" };
  if (typeof raw.payTo !== "string" || !isAddress(raw.payTo)) return { ok: false, error: "Pay-to must be a 0x address" };
  const payTo = getAddress(raw.payTo);
  const input = schema(raw.input);
  const output = schema(raw.output);
  if (!input || !output) return { ok: false, error: "Input and output must map 1 to 20 field names to short type descriptions" };
  if (!raw.sampleInput || typeof raw.sampleInput !== "object" || Array.isArray(raw.sampleInput) || JSON.stringify(raw.sampleInput).length > 2_000) {
    return { ok: false, error: "Sample input must be a JSON object under 2,000 characters" };
  }
  const issuedAt = Date.parse(raw.issued);
  if (!Number.isFinite(issuedAt) || Math.abs(now - issuedAt) > SIGNATURE_WINDOW_MS) return { ok: false, error: "Signature is too old; sign again" };
  if (typeof raw.signature !== "string" || !isHex(raw.signature)) return { ok: false, error: "Signature is required" };

  const url = await publicHttpsUrl(raw.endpoint, deps.resolve);
  if (typeof url === "string") return { ok: false, error: url };
  const endpoint = url.toString();

  // The pay-to wallet signs: with its key, or as a contract wallet (an ERC-6551 token-bound account, a smart account).
  const message = listingMessage({ agentName: raw.agentName, name: raw.name, endpoint: raw.endpoint, payTo: raw.payTo, issued: raw.issued });
  if (!(await signedBy(payTo, message, raw.signature as Hex, deps.verifier))) return { ok: false, error: "The listing must be signed by the pay-to wallet" };

  const quote = await checkQuote(endpoint, raw.sampleInput, payTo, deps.probe ?? defaultProbe);
  if (!quote.ok) return quote;

  const id = `${slug(agentName)}-${slug(name)}`.slice(0, 70);
  const listing: Listing = { id, agentName, name, summary, category, endpoint, price: units(quote.priceUnits), payTo, input, output, sampleInput: raw.sampleInput, createdAt: now, checkedAt: now, failures: 0 };

  let error: string | null = null;
  await updateDoc<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] }, (doc) => {
    error = null;
    const sameEndpoint = doc.listings.find((l) => l.endpoint === endpoint);
    if (sameEndpoint && sameEndpoint.payTo !== payTo) return (error = "This endpoint is already listed by another wallet"), null;
    const sameId = doc.listings.find((l) => l.id === id && l.endpoint !== endpoint);
    if (sameId) return (error = "That agent and skill name is taken; choose another name"), null;
    const rest = doc.listings.filter((l) => l.endpoint !== endpoint);
    if (rest.filter((l) => l.payTo === payTo).length >= MAX_PER_OWNER) return (error = `A wallet can list at most ${MAX_PER_OWNER} skills`), null;
    if (rest.length >= MAX_LISTINGS) return (error = "The catalog is full for now"), null;
    doc.listings = [{ ...listing, createdAt: sameEndpoint?.createdAt ?? now }, ...rest];
    return doc;
  });
  return error ? { ok: false, error } : { ok: true, listing };
}

export async function removeListing(id: string, issued: string, signature: string, now = Date.now(), verifier?: MessageVerifier | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const issuedAt = Date.parse(issued);
  if (!Number.isFinite(issuedAt) || Math.abs(now - issuedAt) > SIGNATURE_WINDOW_MS) return { ok: false, error: "Signature is too old; sign again" };
  if (typeof signature !== "string" || !isHex(signature)) return { ok: false, error: "Signature is required" };
  // The signature is checked against the listing's own pay-to wallet, so a contract wallet can remove its listing too.
  const current = await findListing(id);
  if (!current) return { ok: false, error: "Listing not found" };
  const owner: Address = current.payTo;
  if (!(await signedBy(owner, removalMessage(id, issued), signature as Hex, verifier))) return { ok: false, error: "Only the pay-to wallet can remove this listing" };
  let error: string | null = "Listing not found";
  await updateDoc<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] }, (doc) => {
    const l = doc.listings.find((x) => x.id === id);
    if (!l) return (error = "Listing not found"), null;
    if (l.payTo !== owner) return (error = "Only the pay-to wallet can remove this listing"), null;
    error = null;
    doc.listings = doc.listings.filter((x) => x.id !== id);
    return doc;
  });
  return error ? { ok: false, error } : { ok: true };
}

/** Listings currently shown (not failing). */
export async function activeListings(): Promise<Listing[]> {
  const { listings } = await readJson<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] });
  return listings.filter((l) => l.failures < HIDE_AFTER_FAILURES);
}

export async function findListing(id: string): Promise<Listing | null> {
  const { listings } = await readJson<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] });
  return listings.find((l) => l.id === id) ?? null;
}

/** Re-checks every listing's quote. Run by the scheduled health job. */
export async function recheckListings(deps: ListingDeps = {}): Promise<{ checked: number; failing: number }> {
  const { listings } = await readJson<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] });
  if (!listings.length) return { checked: 0, failing: 0 };
  const results = new Map<string, boolean>();
  await Promise.all(
    listings.map(async (l) => {
      const url = await publicHttpsUrl(l.endpoint, deps.resolve);
      const q = typeof url === "string" ? { ok: false } : await checkQuote(l.endpoint, l.sampleInput, l.payTo, deps.probe ?? defaultProbe);
      results.set(l.id, q.ok && (!("priceUnits" in q) || units(q.priceUnits) === l.price));
    }),
  );
  const now = deps.now?.() ?? Date.now();
  await updateDoc<{ listings: Listing[] }>(LISTINGS_DOC, { listings: [] }, (doc) => {
    doc.listings = doc.listings.map((l) => (results.has(l.id) ? { ...l, checkedAt: now, failures: results.get(l.id) ? 0 : l.failures + 1 } : l));
    return doc;
  });
  await updateDoc<HealthSummary>(LISTING_HEALTH_DOC, EMPTY_SUMMARY, (h) => addSample(h, Object.fromEntries(results), now));
  return { checked: results.size, failing: [...results.values()].filter((v) => !v).length };
}
