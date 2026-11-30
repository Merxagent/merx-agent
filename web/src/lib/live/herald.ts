// Herald · news and social signals for agents: crypto headlines from five newsrooms' public RSS feeds, Hacker News
// stories (Algolia's public API) and Bluesky posts with an overall mood score. Each item links to its source.

import { parse } from "node-html-parser";
import { cached, fetchJson, fetchText, mapLimit } from "./net.ts";
import { analyzeSentiment } from "./sentiment.ts";

export const NEWS_FEEDS = [
  { source: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { source: "Cointelegraph", url: "https://cointelegraph.com/rss" },
  { source: "Decrypt", url: "https://decrypt.co/feed" },
  { source: "The Block", url: "https://www.theblock.co/rss.xml" },
  { source: "Bitcoin Magazine", url: "https://bitcoinmagazine.com/feed" },
] as const;

const HOUR = 3_600_000;

/** Plain text from a feed field: unwraps CDATA, drops tags and decodes entities. */
function plain(raw: string | undefined): string {
  if (!raw) return "";
  const unwrapped = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  return parse(unwrapped).text.replace(/\s+/g, " ").trim();
}

const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"))?.[1];

export interface FeedEntry {
  title: string;
  url: string;
  published: string | null;
  summary: string;
}

/** Items from an RSS 2.0 or Atom document. */
export function parseFeed(xml: string): FeedEntry[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  return blocks.flatMap((b) => {
    const title = plain(tag(b, "title"));
    const link = plain(tag(b, "link")) || b.match(/<link[^>]*href="([^"]+)"/i)?.[1] || plain(tag(b, "guid"));
    const date = plain(tag(b, "pubDate")) || plain(tag(b, "published")) || plain(tag(b, "updated")) || plain(tag(b, "dc:date"));
    const time = date ? Date.parse(date) : Number.NaN;
    if (!title || !/^https?:\/\//.test(link)) return [];
    const summary = plain(tag(b, "description") ?? tag(b, "summary") ?? tag(b, "content"));
    return [{ title, url: link, published: Number.isNaN(time) ? null : new Date(time).toISOString(), summary: summary.length > 280 ? `${summary.slice(0, 277).trimEnd()}…` : summary }];
  });
}

const feed = (f: (typeof NEWS_FEEDS)[number]) =>
  cached(`rss:${f.source}`, 5 * 60_000, async () => {
    const { status, text } = await fetchText(f.url, { headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" }, maxBytes: 3_000_000 });
    if (status < 200 || status >= 300) throw new Error(`${f.source} answered HTTP ${status}`);
    return parseFeed(text);
  });

const normTitle = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

export interface NewsResult {
  query: string | null;
  hours: number;
  articles: (FeedEntry & { source: string })[];
  sources: { source: string; ok: boolean; items: number }[];
}

/** Recent crypto headlines, optionally matching every word of a query, newest first and without duplicates. */
export async function cryptoNews(query: string | null, hours = 24, limit = 10, now = Date.now()): Promise<NewsResult> {
  const results = await mapLimit([...NEWS_FEEDS], 5, async (f) => {
    try {
      return { f, items: await feed(f), ok: true };
    } catch {
      return { f, items: [] as FeedEntry[], ok: false };
    }
  });
  if (!results.some((r) => r.ok)) throw new Error("No news source is reachable right now");
  const words = (query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  const articles = results
    .flatMap((r) => r.items.map((i) => ({ ...i, source: r.f.source })))
    .filter((a) => !a.published || now - Date.parse(a.published) <= hours * HOUR)
    .filter((a) => words.every((w) => `${a.title} ${a.summary}`.toLowerCase().includes(w)))
    .sort((a, b) => (b.published ? Date.parse(b.published) : 0) - (a.published ? Date.parse(a.published) : 0))
    .filter((a) => {
      const k = normTitle(a.title);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);
  return { query, hours, articles, sources: results.map((r) => ({ source: r.f.source, ok: r.ok, items: r.items.length })) };
}

// ---------- Hacker News ----------

export interface HnStory {
  title: string;
  url: string | null;
  discussion: string;
  points: number;
  comments: number;
  author: string;
  created: string;
}

export async function hnSearch(query: string, sort: "relevance" | "date", days: number, minPoints: number, limit = 10, now = Date.now()): Promise<{ query: string; stories: HnStory[]; source: string }> {
  type Hit = { objectID: string; title: string | null; url: string | null; points: number | null; num_comments: number | null; author: string; created_at_i: number };
  const since = Math.floor((now - days * 24 * HOUR) / 1000);
  const filters = [`created_at_i>${since}`, ...(minPoints > 0 ? [`points>=${minPoints}`] : [])].join(",");
  const endpoint = sort === "date" ? "search_by_date" : "search";
  const r = await fetchJson<{ hits: Hit[] }>(
    `https://hn.algolia.com/api/v1/${endpoint}?query=${encodeURIComponent(query)}&tags=story&numericFilters=${encodeURIComponent(filters)}&hitsPerPage=${limit}`,
  );
  return {
    query,
    stories: r!.hits
      .filter((h) => h.title)
      .map((h) => ({
        title: h.title!,
        url: h.url,
        discussion: `https://news.ycombinator.com/item?id=${h.objectID}`,
        points: h.points ?? 0,
        comments: h.num_comments ?? 0,
        author: h.author,
        created: new Date(h.created_at_i * 1000).toISOString(),
      })),
    source: "Hacker News",
  };
}

// ---------- Bluesky ----------

export interface SocialPost {
  text: string;
  author: string;
  name: string | null;
  likes: number;
  reposts: number;
  replies: number;
  created: string;
  url: string;
  sentiment: "bullish" | "neutral" | "bearish";
}

export interface SocialResult {
  query: string;
  posts: SocialPost[];
  mood: { label: "bullish" | "neutral" | "bearish"; score: number; counts: Record<"bullish" | "neutral" | "bearish", number> } | null;
  source: string;
}

export async function socialSearch(query: string, sort: "top" | "latest", limit = 15): Promise<SocialResult> {
  type Post = {
    uri: string;
    author: { handle: string; displayName?: string };
    record: { text?: string; createdAt?: string };
    likeCount?: number;
    repostCount?: number;
    replyCount?: number;
    indexedAt: string;
  };
  const r = await fetchJson<{ posts: Post[] }>(`https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(query)}&sort=${sort}&limit=${limit}`);
  const posts: SocialPost[] = r!.posts
    .filter((p) => p.record?.text)
    .map((p) => {
      const text = p.record.text!.slice(0, 500);
      return {
        text,
        author: p.author.handle,
        name: p.author.displayName || null,
        likes: p.likeCount ?? 0,
        reposts: p.repostCount ?? 0,
        replies: p.replyCount ?? 0,
        created: p.record.createdAt ?? p.indexedAt,
        url: `https://bsky.app/profile/${p.author.handle}/post/${p.uri.split("/").pop()}`,
        sentiment: analyzeSentiment(text).label,
      };
    });
  return { query, posts, mood: moodOf(posts), source: "Bluesky" };
}

/** The overall mood of some posts, or null when there are none. */
export function moodOf(posts: SocialPost[]): SocialResult["mood"] {
  if (!posts.length) return null;
  // Mood weighs each post by its reach (1 + likes + reposts), so one viral post counts more than a quiet one.
  let weighted = 0;
  let weights = 0;
  const counts = { bullish: 0, neutral: 0, bearish: 0 };
  for (const p of posts) {
    const w = 1 + Math.log1p(p.likes + p.reposts);
    weighted += w * analyzeSentiment(p.text).score;
    weights += w;
    counts[p.sentiment]++;
  }
  const score = Math.round((weighted / weights) * 100) / 100;
  return { label: score > 0.15 ? "bullish" : score < -0.15 ? "bearish" : "neutral", score, counts };
}
