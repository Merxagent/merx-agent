// Sage · research skills: read a public web page, summarize text, look up a topic on Wikipedia.
// Summaries are extractive: Sage ranks the text's own sentences (TextRank over TF-IDF similarity) and returns the most
// central ones in their original order. It never writes new sentences, so it cannot state anything the text does not.

import { parse, type HTMLElement } from "node-html-parser";
import { publicHttpsUrl, type Resolver } from "../listings.ts";
import { cached, fetchJson } from "./net.ts";

export const MAX_SUMMARY_CHARS = 50_000;
const MAX_PAGE_BYTES = 3_000_000;
const MAX_PAGE_TEXT = 30_000;

// ---------- Language and words ----------

const STOP: Record<string, string[]> = {
  en: "a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your".split(" "),
  id: "ada adalah agar akan aku anda antara apa apakah atau bagi bahwa banyak beberapa belum bisa dalam dan dapat dari daripada dengan di dia hal hanya harus ia ini itu jadi jika juga kami kamu karena ke kepada ketika kita lagi lain lebih maka masih mereka namun oleh pada para saat saja sama sangat saya sebagai sebelum sedang sehingga sejak seperti serta setelah sudah tanpa telah tentang tetapi tidak untuk yaitu yang".split(" "),
  es: "a al como con de del el en es esta este fue la las lo los más no para pero por que se sin son su sus también un una y".split(" "),
  fr: "au aux avec ce ces dans de des du elle en est et il ils la le les leur mais ne nous on ou par pas pour qui que se son sont sur un une".split(" "),
  de: "auch auf aus bei das dem den der des die ein eine einen für hat ich im in ist mit nicht noch sich sie sind und von war wie wir zu zum zur".split(" "),
  pt: "ao aos as com como da das de do dos e é em foi mais mas na nas no nos o os para pela pelo por que se sem seu sua um uma".split(" "),
  nl: "aan als bij de dat die een en het hij in is met niet of om op te van voor was wat ze zijn".split(" "),
  it: "al alla anche che con da del della di e è gli il in la le nel non per più si sono su un una".split(" "),
};
const STOPWORDS = new Set(Object.values(STOP).flat());

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];

export function detectLanguage(text: string): { code: string; confidence: number } | null {
  const w = words(text.slice(0, 5_000));
  if (w.length < 5) return null;
  const scores = Object.entries(STOP).map(([code, list]) => {
    const set = new Set(list);
    return { code, hits: w.filter((x) => set.has(x)).length };
  });
  scores.sort((a, b) => b.hits - a.hits);
  const [best, second] = scores;
  if (!best.hits) return null;
  return { code: best.code, confidence: Math.round((best.hits / (best.hits + (second?.hits ?? 0))) * 100) / 100 };
}

const ABBREVIATIONS = /\b(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|e\.g|i\.e|u\.s|inc|ltd|co|no|fig|approx|dll|dsb|tsb|jl)\.$/i;

/** Splits text into sentences. Line breaks are hard boundaries, so headings and list items never merge into prose. */
export function splitSentences(text: string): string[] {
  return text.split(/\n+/).flatMap(splitLine);
}

function splitLine(line: string): string[] {
  const parts = line.replace(/\s+/g, " ").trim().split(/(?<=[.!?。！？])\s+(?=["“'(\[]?[\p{Lu}\p{N}])/u);
  const out: string[] = [];
  for (const p of parts) {
    if (out.length && ABBREVIATIONS.test(out[out.length - 1])) out[out.length - 1] += ` ${p}`;
    else out.push(p);
  }
  return out.map((s) => s.trim()).filter((s) => s.length > 1);
}

const stem = (w: string) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

// ---------- Extractive summary ----------

export interface Summary {
  summary: string[];
  keyPhrases: string[];
  language: { code: string; confidence: number } | null;
  stats: { sentences: number; words: number; readingMinutes: number };
  method: "extractive";
}

function textRank(sentences: string[]): number[] {
  const tokens = sentences.map((s) => words(s).filter((w) => !STOPWORDS.has(w) && w.length > 1).map(stem));
  const df = new Map<string, number>();
  for (const t of tokens) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1);
  const n = sentences.length;
  const vectors = tokens.map((t) => {
    const tf = new Map<string, number>();
    for (const w of t) tf.set(w, (tf.get(w) ?? 0) + 1);
    const v = new Map<string, number>();
    for (const [w, c] of tf) v.set(w, c * Math.log(1 + n / (df.get(w) ?? 1)));
    const norm = Math.sqrt([...v.values()].reduce((s, x) => s + x * x, 0)) || 1;
    for (const [w, x] of v) v.set(w, x / norm);
    return v;
  });
  const sim = vectors.map((a, i) =>
    vectors.map((b, j) => {
      if (i === j) return 0;
      let dot = 0;
      for (const [w, x] of a) dot += x * (b.get(w) ?? 0);
      return dot;
    }),
  );
  const out = sim.map((row) => row.reduce((s, x) => s + x, 0));
  let score = new Array(n).fill(1 / n);
  for (let iter = 0; iter < 40; iter++) {
    score = score.map((_, i) => 0.15 / n + 0.85 * sim.reduce((s, row, j) => s + (out[j] ? (row[i] / out[j]) * score[j] : 0), 0));
  }
  // A light lead bias: opening sentences usually state the topic.
  return score.map((s, i) => s * (1 + 0.15 / (1 + i)) * (tokens[i].length < 4 ? 0.5 : 1));
}

function keyPhrases(text: string, max = 8): string[] {
  const long = words(text).length > 300;
  const phrases: string[][] = [];
  for (const chunk of text.toLowerCase().split(/[.,;:!?()\[\]{}"“”'’\n\r\t—–]+/)) {
    let current: string[] = [];
    for (const w of words(chunk)) {
      if (STOPWORDS.has(w) || /^\d+$/.test(w) || w.length < 2) {
        if (current.length) phrases.push(current);
        current = [];
      } else current.push(w);
    }
    if (current.length) phrases.push(current);
  }
  const freq = new Map<string, number>();
  const degree = new Map<string, number>();
  for (const p of phrases) {
    if (p.length > 3) continue;
    for (const w of p) {
      freq.set(w, (freq.get(w) ?? 0) + 1);
      degree.set(w, (degree.get(w) ?? 0) + p.length - 1);
    }
  }
  const scored = new Map<string, number>();
  const counts = new Map<string, number>();
  for (const p of phrases) counts.set(p.join(" "), (counts.get(p.join(" ")) ?? 0) + 1);
  for (const p of phrases) {
    if (p.length > 3) continue;
    const key = p.join(" ");
    // In longer texts a phrase must recur to count as key.
    if (long && (counts.get(key) ?? 0) < 2) continue;
    const s = p.reduce((t, w) => t + ((degree.get(w) ?? 0) + (freq.get(w) ?? 0)) / (freq.get(w) ?? 1), 0) * (1 + Math.log(counts.get(key) ?? 1));
    scored.set(key, Math.max(scored.get(key) ?? 0, s));
  }
  const ranked = [...scored.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const out: string[] = [];
  for (const k of ranked) {
    if (out.some((o) => o.includes(k) || k.includes(o))) continue;
    out.push(k);
    if (out.length >= max) break;
  }
  return out;
}

export function summarizeText(text: string, sentences = 5): Summary {
  const all = splitSentences(text);
  const wordCount = words(text).length;
  const stats = { sentences: all.length, words: wordCount, readingMinutes: Math.max(1, Math.round(wordCount / 230)) };
  const language = detectLanguage(text);
  // Candidates are real sentences: headings, captions and fragments are left out.
  const candidates = all.filter((s) => words(s).length >= 6 && /[.!?。！？"”)]$/.test(s));
  const pool = (candidates.length >= sentences ? candidates : all).slice(0, 400);
  if (pool.length <= sentences) return { summary: pool, keyPhrases: keyPhrases(text), language, stats, method: "extractive" };
  const scores = textRank(pool);
  const chosen = scores
    .map((s, i) => ({ s, i }))
    .sort((a, b) => b.s - a.s)
    .slice(0, sentences)
    .sort((a, b) => a.i - b.i)
    .map((x) => pool[x.i]);
  return { summary: chosen, keyPhrases: keyPhrases(text), language, stats, method: "extractive" };
}

// ---------- Page reader ----------

export interface Page {
  url: string;
  finalUrl: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  author: string | null;
  published: string | null;
  language: string | null;
  headings: string[];
  text: string;
  truncated: boolean;
  links: { text: string; url: string }[];
  stats: { words: number; readingMinutes: number };
  keyPoints: string[];
}

const DROP = [
  "script,style,noscript,template,svg,iframe,form,nav,footer,header,aside,button,select,dialog,[hidden],[aria-hidden=true]",
  "[role=navigation],[role=banner],[role=contentinfo],.breadcrumb,.share,.social,.related,.comments,.cookie,.cookies,#cookie-banner,.advert,.ads",
  // Text only screen readers see.
  ".sr-only,.visually-hidden,.screen-reader-text,[class*=sr-only],[class*=visually-hidden]",
  // Reference lists, edit links and maintenance boxes (common on wikis).
  ".reflist,.references,.mw-references-wrap,ol.references,sup.reference,.mw-editsection,.navbox,.ambox,.metadata,.hatnote,.catlinks,.printfooter,.sidebar,#toc,.toc",
].join(",");
const CITATION = /\[(?:\d+|[a-z]|citation needed|note \d+|clarification needed|when\?|who\?)\]/gi;

/** Fetches a public https page, re-checking every redirect target so the reader cannot be pointed at private hosts. */
export async function fetchPublicPage(raw: string, resolve?: Resolver): Promise<{ finalUrl: string; html: string; contentType: string }> {
  let target = await publicHttpsUrl(raw, resolve);
  for (let hop = 0; hop < 4; hop++) {
    if (typeof target === "string") throw new Error(target);
    const res = await fetch(target, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "user-agent": "Mozilla/5.0 (compatible; MerxAgent/1.0; +https://merxagent.com)", accept: "text/html,application/xhtml+xml,text/plain;q=0.8" },
      cache: "no-store",
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel();
      target = await publicHttpsUrl(new URL(res.headers.get("location")!, target).href, resolve);
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`The page answered HTTP ${res.status}`);
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml|text\/plain/.test(contentType)) {
      await res.body?.cancel();
      throw new Error(`Not a web page (${contentType.split(";")[0] || "unknown type"})`);
    }
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PAGE_BYTES) {
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
    const html = new TextDecoder().decode(Buffer.concat(chunks));
    return { finalUrl: target.href, html, contentType };
  }
  throw new Error("Too many redirects");
}

// Collapses whitespace and drops invisible direction marks some sites put around names, and screen-reader link hints.
const clean = (s: string | undefined | null) =>
  (s
    ? s
        .replace(/[‎‏⁦-⁩]/g, "")
        .replace(/\(opens in a new (?:tab|window)\)/gi, "")
        .replace(/\s+/g, " ")
        .trim()
    : "") || null;

const BLOCK_TAGS = new Set([
  "p", "div", "section", "article", "main", "header", "footer", "aside", "nav", "ul", "ol", "li", "dl", "dt", "dd", "table", "tr", "td", "th",
  "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "figure", "figcaption", "br", "hr", "title", "body", "html",
]);

/** Text with a line break around every block element and the source's own spacing inside inline content. */
function blockText(node: HTMLElement | { nodeType: number; text: string }): string {
  if (node.nodeType === 3) return node.text.replace(/\s+/g, " ");
  const el = node as HTMLElement;
  const inner = el.childNodes.map((c) => blockText(c as HTMLElement)).join("");
  return BLOCK_TAGS.has((el.rawTagName ?? "").toLowerCase()) ? `\n${inner}\n` : inner;
}

export function readHtml(html: string, url: string): Omit<Page, "url" | "finalUrl" | "keyPoints"> {
  const root = parse(html, { blockTextElements: { script: false, style: false, noscript: false, pre: true } });
  const meta = (sel: string) => clean(root.querySelector(sel)?.getAttribute("content"));
  const title = meta('meta[property="og:title"]') ?? clean(root.querySelector("title")?.text);
  // Old or broken markup can leave the whole page inside a header or nav; never drop most of the text.
  const total = root.text.length || 1;
  for (const el of root.querySelectorAll(DROP)) if (el.text.length < total * 0.5) el.remove();
  const main = root.querySelector("article") ?? root.querySelector("main") ?? root.querySelector('[role="main"]') ?? root.querySelector("body") ?? root;
  const blocks: string[] = [];
  for (const el of (main as HTMLElement).querySelectorAll("h1,h2,h3,h4,p,li,blockquote,pre,td,figcaption")) {
    // Skip containers whose text is collected through their own block children.
    if (el.querySelector("p,li,h1,h2,h3,h4,blockquote,pre")) continue;
    const t = clean(el.text.replace(CITATION, ""));
    if (t && t.length > 1) blocks.push(t);
  }
  let text = blocks.join("\n");
  // Pages built from bare divs: fall back to all main text when paragraphs hold little of it.
  const whole = blockText(main as HTMLElement)
    .replace(CITATION, "")
    .split("\n")
    .map((l) => clean(l))
    .filter(Boolean)
    .join("\n");
  if (text.length < 200 && whole.length > text.length * 2) text = whole;
  const truncated = text.length > MAX_PAGE_TEXT;
  if (truncated) text = text.slice(0, MAX_PAGE_TEXT);
  const links: Page["links"] = [];
  const seen = new Set<string>();
  for (const a of main.querySelectorAll("a[href]")) {
    try {
      const href = new URL(a.getAttribute("href")!, url);
      if (!/^https?:$/.test(href.protocol) || seen.has(href.href)) continue;
      const label = clean(a.text);
      if (!label) continue;
      seen.add(href.href);
      links.push({ text: label.slice(0, 120), url: href.href });
      if (links.length >= 25) break;
    } catch {
      // Ignore malformed links.
    }
  }
  const wordCount = words(text).length;
  return {
    title,
    description: meta('meta[name="description"]') ?? meta('meta[property="og:description"]'),
    siteName: meta('meta[property="og:site_name"]'),
    author: meta('meta[name="author"]') ?? meta('meta[property="article:author"]'),
    published: meta('meta[property="article:published_time"]') ?? clean(root.querySelector("time[datetime]")?.getAttribute("datetime")),
    language: clean(root.querySelector("html")?.getAttribute("lang")) ?? detectLanguage(text)?.code ?? null,
    headings: (main as HTMLElement)
      .querySelectorAll("h1,h2,h3")
      .map((h) => clean(h.text))
      .filter((h): h is string => !!h)
      .slice(0, 20),
    text,
    truncated,
    links,
    stats: { words: wordCount, readingMinutes: Math.max(1, Math.round(wordCount / 230)) },
  };
}

export async function readPage(url: string, resolve?: Resolver): Promise<Page> {
  const { finalUrl, html, contentType } = await fetchPublicPage(url, resolve).catch((e: Error) => {
    throw new Error(e.message.replace(/^Endpoint/, "URL"));
  });
  const page = contentType.includes("text/plain")
    ? { title: null, description: null, siteName: null, author: null, published: null, language: detectLanguage(html)?.code ?? null, headings: [], text: html.slice(0, MAX_PAGE_TEXT), truncated: html.length > MAX_PAGE_TEXT, links: [], stats: { words: words(html).length, readingMinutes: Math.max(1, Math.round(words(html).length / 230)) } }
    : readHtml(html, finalUrl);
  return { url, finalUrl, ...page, keyPoints: page.text ? summarizeText(page.text, 4).summary : [] };
}

// ---------- Wikipedia ----------

export const WIKI_LANGS = ["en", "id", "es", "fr", "de", "pt", "it", "nl", "ja", "zh", "ko", "ru", "ar", "hi", "vi", "tr", "pl"] as const;

export interface WikiResult {
  found: boolean;
  title: string | null;
  description: string | null;
  extract: string | null;
  url: string | null;
  wikidata: string | null;
  thumbnail: string | null;
  lastEdited: string | null;
  disambiguation: boolean;
  alternatives: { title: string; description: string | null }[];
  source: "Wikipedia";
  license: "CC BY-SA 4.0";
}

export async function wikiLookup(query: string, lang: (typeof WIKI_LANGS)[number] = "en"): Promise<WikiResult> {
  const base = `https://${lang}.wikipedia.org`;
  type Search = { pages: { key: string; title: string; description: string | null }[] };
  const search = await cached(`wiki:s:${lang}:${query.toLowerCase()}`, 3600_000, async () =>
    (await fetchJson<Search>(`${base}/w/rest.php/v1/search/page?q=${encodeURIComponent(query)}&limit=6`))!,
  );
  const empty: WikiResult = { found: false, title: null, description: null, extract: null, url: null, wikidata: null, thumbnail: null, lastEdited: null, disambiguation: false, alternatives: [], source: "Wikipedia", license: "CC BY-SA 4.0" };
  const top = search.pages[0];
  if (!top) return empty;
  type Sum = { type: string; title: string; description?: string; extract?: string; wikibase_item?: string; thumbnail?: { source: string }; timestamp?: string; content_urls?: { desktop?: { page?: string } } };
  const s = await fetchJson<Sum>(`${base}/api/rest_v1/page/summary/${encodeURIComponent(top.key)}`, { allow404: true });
  if (!s) return { ...empty, alternatives: search.pages.map((p) => ({ title: p.title, description: p.description })) };
  return {
    found: true,
    title: s.title,
    description: s.description ?? top.description ?? null,
    extract: s.extract ?? null,
    url: s.content_urls?.desktop?.page ?? `${base}/wiki/${encodeURIComponent(top.key)}`,
    wikidata: s.wikibase_item ?? null,
    thumbnail: s.thumbnail?.source ?? null,
    lastEdited: s.timestamp ?? null,
    disambiguation: s.type === "disambiguation",
    alternatives: search.pages.slice(1, 6).map((p) => ({ title: p.title, description: p.description })),
    source: "Wikipedia",
    license: "CC BY-SA 4.0",
  };
}

