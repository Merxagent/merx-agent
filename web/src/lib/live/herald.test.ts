import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { cryptoNews, hnSearch, parseFeed, socialSearch } from "./herald.ts";
import { clearCache } from "./net.ts";
import { LIVE_SKILLS } from "./skills.ts";

const realFetch = globalThis.fetch;
beforeEach(() => clearCache());
afterEach(() => {
  globalThis.fetch = realFetch;
});

function mockFetch(routes: [string, string | object, number?][]) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    const hit = routes.find(([part]) => url.includes(part));
    if (!hit) return new Response("down", { status: 503 });
    return new Response(typeof hit[1] === "string" ? hit[1] : JSON.stringify(hit[1]), { status: hit[2] ?? 200 });
  }) as typeof fetch;
}

const NOW = Date.UTC(2026, 9, 10, 12);
const rss = (items: { title: string; link: string; date: Date; desc?: string }[]) =>
  `<?xml version="1.0"?><rss><channel><title>Feed</title>${items
    .map((i) => `<item><title><![CDATA[${i.title}]]></title><link>${i.link}</link><pubDate>${i.date.toUTCString()}</pubDate><description><![CDATA[<p>${i.desc ?? ""}</p>]]></description></item>`)
    .join("")}</channel></rss>`;

describe("herald", () => {
  it("parses RSS with CDATA and entities, and Atom entries", () => {
    const items = parseFeed(rss([{ title: "Stablecoins &amp; banks", link: "https://a.example/1", date: new Date(NOW), desc: "Banks <b>adopt</b> them" }]));
    assert.deepEqual(items, [{ title: "Stablecoins & banks", url: "https://a.example/1", published: new Date(NOW).toISOString(), summary: "Banks adopt them" }]);
    const atom = parseFeed(`<feed><entry><title>Atom post</title><link href="https://b.example/2"/><updated>2026-10-10T10:00:00Z</updated><summary>Short</summary></entry></feed>`);
    assert.deepEqual(atom, [{ title: "Atom post", url: "https://b.example/2", published: "2026-10-10T10:00:00.000Z", summary: "Short" }]);
  });

  it("merges feeds newest first, filters by words and age, drops duplicates and tolerates a down source", async () => {
    mockFetch([
      [
        "cointelegraph",
        rss([
          { title: "Stablecoin bill passes", link: "https://ct.example/1", date: new Date(NOW - 3_600_000) },
          { title: "Old stablecoin news", link: "https://ct.example/2", date: new Date(NOW - 50 * 3_600_000) },
        ]),
      ],
      [
        "decrypt",
        rss([
          { title: "Stablecoin bill passes!", link: "https://dc.example/1", date: new Date(NOW - 7_200_000) },
          { title: "NFT market cools", link: "https://dc.example/2", date: new Date(NOW - 600_000) },
        ]),
      ],
    ]);
    const r = await cryptoNews("stablecoin", 24, 10, NOW);
    assert.deepEqual(
      r.articles.map((a) => [a.source, a.title]),
      [["Cointelegraph", "Stablecoin bill passes"]],
    );
    assert.equal(r.sources.filter((s) => s.ok).length, 2);
    const all = await cryptoNews(null, 24, 10, NOW);
    assert.deepEqual(
      all.articles.map((a) => a.title),
      ["NFT market cools", "Stablecoin bill passes"],
    );
  });

  it("fails, so nothing is charged, when every news source is down", async () => {
    mockFetch([]);
    await assert.rejects(cryptoNews("x", 24, 10, NOW), /No news source/);
  });

  it("maps Hacker News hits to stories with discussion links", async () => {
    mockFetch([["hn.algolia.com", { hits: [{ objectID: "42", title: "x402 ships", url: "https://x.example", points: 120, num_comments: 33, author: "pg", created_at_i: 1_791_000_000 }, { objectID: "43", title: null }] }]]);
    const r = await hnSearch("x402", "relevance", 30, 10, 10, NOW);
    assert.deepEqual(r.stories, [
      { title: "x402 ships", url: "https://x.example", discussion: "https://news.ycombinator.com/item?id=42", points: 120, comments: 33, author: "pg", created: new Date(1_791_000_000_000).toISOString() },
    ]);
  });

  it("scores Bluesky posts and weights the mood by reach", async () => {
    mockFetch([
      [
        "api.bsky.app",
        {
          posts: [
            { uri: "at://did:plc:a/app.bsky.feed.post/abc", author: { handle: "a.bsky.social", displayName: "A" }, record: { text: "Prices surged and rallied, strong gains", createdAt: "2026-10-10T10:00:00Z" }, likeCount: 500, repostCount: 50, indexedAt: "2026-10-10T10:00:01Z" },
            { uri: "at://did:plc:b/app.bsky.feed.post/def", author: { handle: "b.bsky.social" }, record: { text: "Market crashed, heavy losses and fear" }, likeCount: 0, indexedAt: "2026-10-10T09:00:00Z" },
          ],
        },
      ],
    ]);
    const r = await socialSearch("eth", "top", 10);
    assert.equal(r.posts[0].url, "https://bsky.app/profile/a.bsky.social/post/abc");
    assert.equal(r.posts[0].sentiment, "bullish");
    assert.equal(r.posts[1].sentiment, "bearish");
    assert.equal(r.posts[1].created, "2026-10-10T09:00:00Z");
    assert.equal(r.mood!.label, "bullish");
    assert.deepEqual(r.mood!.counts, { bullish: 1, neutral: 0, bearish: 1 });
  });

  it("validates inputs before any payment", () => {
    const news = LIVE_SKILLS["herald/crypto-news"];
    assert.deepEqual(news.validate({} as never), { ok: true, value: { query: null, hours: 24, limit: 10 } });
    assert.equal(news.validate({ hours: 500 } as never).ok, false);
    assert.equal(LIVE_SKILLS["herald/hn-search"].validate({ query: "x", sort: "date" } as never).ok, false);
    assert.equal(LIVE_SKILLS["herald/social-search"].validate({ query: "eth", sort: "random" } as never).ok, false);
  });
});
