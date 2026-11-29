import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { auditPackages, baseVersion, packagesFromManifest, packageTrust } from "./patch.ts";
import { detectLanguage, fetchPublicPage, readHtml, splitSentences, summarizeText } from "./sage.ts";
import { defiStats, resolveToken, tokenPrices } from "./ticker.ts";
import { checkUrl } from "./url-risk.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Routes requests by URL substring; unmatched requests answer 404. */
function mockFetch(routes: [string, unknown, number?][]) {
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    seen.push(url);
    const hit = routes.find(([part]) => url.includes(part));
    if (!hit) return new Response("not found", { status: 404 });
    return new Response(typeof hit[1] === "string" ? hit[1] : JSON.stringify(hit[1]), { status: hit[2] ?? 200 });
  }) as typeof fetch;
  return seen;
}

describe("patch", () => {
  it("reads versions and package.json dependencies", () => {
    assert.deepEqual(baseVersion("^4.17.15"), { version: "4.17.15", ranged: true });
    assert.deepEqual(baseVersion("1.2.3"), { version: "1.2.3", ranged: false });
    assert.deepEqual(packagesFromManifest({ dependencies: { lodash: "^4.17.15" }, devDependencies: { vite: "5.0.0" } }), [
      { ecosystem: "npm", name: "lodash", version: "4.17.15", assumedFromRange: true },
      { ecosystem: "npm", name: "vite", version: "5.0.0" },
    ]);
    assert.equal(typeof packagesFromManifest("{nope"), "string");
  });

  it("audits packages against OSV with severity and fixed versions", async () => {
    mockFetch([
      ["/v1/querybatch", { results: [{ vulns: [{ id: "GHSA-1" }] }, {}] }],
      [
        "/v1/vulns/GHSA-1",
        {
          id: "GHSA-1",
          summary: "Prototype pollution",
          aliases: ["CVE-2020-1"],
          database_specific: { severity: "HIGH" },
          affected: [{ package: { name: "lodash" }, ranges: [{ events: [{ introduced: "0" }, { fixed: "4.17.21" }] }] }],
        },
      ],
    ]);
    const r = await auditPackages([
      { ecosystem: "npm", name: "lodash", version: "4.17.15" },
      { ecosystem: "npm", name: "react", version: "18.3.1" },
    ]);
    assert.equal(r.vulnerable, 1);
    assert.deepEqual(r.totals, { critical: 0, high: 1, moderate: 0, low: 0, unknown: 0 });
    assert.deepEqual(r.packages[0].vulnerabilities[0], {
      id: "GHSA-1",
      aliases: ["CVE-2020-1"],
      summary: "Prototype pollution",
      severity: "high",
      fixedIn: ["4.17.21"],
      url: "https://osv.dev/vulnerability/GHSA-1",
    });
  });

  it("flags typo-squats, malware reports and missing packages", async () => {
    mockFetch([["api.osv.dev/v1/query", { vulns: [{ id: "MAL-2025-1" }] }]]);
    const r = await packageTrust("npm", "lodahs");
    assert.equal(r.exists, false);
    assert.equal(r.typosquatOf, "lodash");
    assert.deepEqual(r.malwareReports, ["MAL-2025-1"]);
    assert.equal(r.verdict, "risky");
  });
});

describe("ticker", () => {
  it("resolves symbols and addresses", () => {
    assert.equal(resolveToken("eth"), "coingecko:ethereum");
    assert.equal(resolveToken("USDG"), "coingecko:global-dollar");
    assert.equal(resolveToken("ethereum:0xA0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"), "ethereum:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48");
    assert.equal(resolveToken("NOPE"), null);
  });

  it("returns prices with changes and lists what was not found", async () => {
    mockFetch([
      ["prices/current", { coins: { "coingecko:ethereum": { price: 2491.89512, symbol: "ETH", timestamp: 1_791_000_000, confidence: 0.99 } } }],
      ["period=24h", { coins: { "coingecko:ethereum": 0.5123 } }],
      ["period=7d", { coins: { "coingecko:ethereum": -6.987 } }],
    ]);
    const r = await tokenPrices(["ETH", "NOPE"]);
    assert.deepEqual(r.notFound, ["NOPE"]);
    assert.deepEqual(r.prices[0], {
      query: "ETH",
      id: "coingecko:ethereum",
      symbol: "ETH",
      price: 2491.8951,
      change24h: 0.51,
      change7d: -6.99,
      confidence: 0.99,
      updatedAt: new Date(1_791_000_000_000).toISOString(),
    });
  });

  it("finds protocols with their family and suggests close names", async () => {
    mockFetch([
      [
        "api.llama.fi/protocols",
        [
          { name: "Aave V3", slug: "aave-v3", category: "Lending", tvl: 100, chainTvls: { Ethereum: 80, Base: 20, "Ethereum-borrowed": 50 }, parentProtocol: "parent#aave", change_1d: 1.234 },
          { name: "Aave V2", slug: "aave-v2", category: "Lending", tvl: 10, parentProtocol: "parent#aave" },
          { name: "Pendle V2", slug: "pendle-v2", category: "Yield", tvl: 50 },
        ],
      ],
      ["api.llama.fi/v2/chains", [{ name: "Ethereum", tvl: 1000, tokenSymbol: "ETH", chainId: 1 }]],
    ]);
    const aave = await defiStats("aave");
    assert.equal(aave.kind, "protocol");
    if (aave.kind === "protocol") {
      assert.equal(aave.name, "Aave V3");
      assert.deepEqual(aave.topChains, [
        { chain: "Ethereum", tvlUsd: 80 },
        { chain: "Base", tvlUsd: 20 },
      ]);
      assert.equal(aave.family?.tvlUsd, 110);
      assert.equal(aave.change1d, 1.23);
    }
    const eth = await defiStats("ethereum");
    assert.equal(eth.kind, "chain");
    const typo = await defiStats("pendel");
    assert.equal(typo.kind, "not_found");
    if (typo.kind === "not_found") assert.equal(typo.suggestions[0], "Pendle V2");
  });
});

describe("sage", () => {
  it("splits sentences without breaking abbreviations or merging lines", () => {
    assert.deepEqual(splitSentences("Dr. Smith arrived. He left at 5 p.m. today.\nHeading\nNext line here."), [
      "Dr. Smith arrived.",
      "He left at 5 p.m. today.",
      "Heading",
      "Next line here.",
    ]);
  });

  it("detects language and picks central sentences in their original order", () => {
    assert.equal(detectLanguage("Bank Indonesia mempertahankan suku bunga acuan untuk menjaga stabilitas nilai tukar yang sedang tertekan.")?.code, "id");
    const text =
      "Solar power is growing fast across the world. Panels are cheaper than ever before, and solar power now beats coal on cost. My cat likes to sleep in the sun all day long. Grid operators are adding batteries so solar power can be used at night. Analysts expect solar power to lead new capacity this decade.";
    const s = summarizeText(text, 2);
    assert.equal(s.summary.length, 2);
    assert.ok(!s.summary.some((x) => x.includes("cat")));
    assert.ok(text.indexOf(s.summary[0]) < text.indexOf(s.summary[1]));
    assert.ok(s.keyPhrases.includes("solar power"));
  });

  it("extracts the main text and drops navigation, hidden text and citations", () => {
    const html = `<html lang="en"><head><title>T</title><meta name="description" content="D"></head><body>
      <nav><a href="/x">Menu</a></nav><article><h1>Title here</h1><p>First paragraph has facts.[3]</p>
      <p>Second <a href="https://example.org/a">link text</a><span class="sr-only">(opens in a new tab)</span>.</p></article>
      <footer>Footer junk</footer></body></html>`;
    const r = readHtml(html, "https://example.com/page");
    assert.equal(r.title, "T");
    assert.equal(r.description, "D");
    assert.equal(r.language, "en");
    assert.ok(!r.text.includes("Menu") && !r.text.includes("Footer") && !r.text.includes("[3]") && !r.text.includes("opens in"));
    assert.ok(r.text.includes("First paragraph has facts."));
    assert.deepEqual(r.links, [{ text: "link text", url: "https://example.org/a" }]);
  });

  it("refuses private hosts, also after a redirect", async () => {
    const resolve = async (host: string) => (host === "evil.example" ? ["10.0.0.5"] : ["93.184.216.34"]);
    await assert.rejects(fetchPublicPage("https://evil.example/", resolve), /public/);
    globalThis.fetch = (async () => new Response(null, { status: 302, headers: { location: "https://evil.example/admin" } })) as typeof fetch;
    await assert.rejects(fetchPublicPage("https://good.example/", resolve), /public/);
  });
});

describe("phishing link check with lists", () => {
  it("flags listed domains, accepts allowlisted ones and reports missing DNS", async () => {
    mockFetch([
      ["eth-phishing-detect", { fuzzylist: ["metamask.io"], whitelist: ["safe-site.example"], blacklist: ["bad-claim.example"] }],
      ["polkadot-js/phishing", { allow: [], deny: ["evil.netlify.app"] }],
      ["scam-database", ["drainer.example"]],
      ["rdap.org/domain/fresh.example", { events: [{ eventAction: "registration", eventDate: new Date(Date.now() - 5 * 86_400_000).toISOString() }] }],
      ["name=nowhere.example", { Status: 3 }],
      ["dns-query", { Status: 0 }],
    ]);
    const listed = await checkUrl("https://app.bad-claim.example/");
    assert.equal(listed!.verdict, "high");
    assert.deepEqual(listed!.blocklists.matches, [{ domain: "bad-claim.example", lists: ["MetaMask phishing list"] }]);
    assert.equal(listed!.blocklists.checked.length, 3);

    const hosted = await checkUrl("https://evil.netlify.app/");
    assert.equal(hosted!.blocklists.listed, true);
    assert.equal(hosted!.domain.registrable, "evil.netlify.app");

    const fresh = await checkUrl("https://fresh.example/");
    assert.equal(fresh!.domain.ageDays, 5);
    assert.ok(fresh!.signals.some((s) => s.signal === "new-domain"));

    assert.equal((await checkUrl("https://nowhere.example/"))!.domain.resolves, false);
    assert.ok((await checkUrl("https://safe-site.example/"))!.signals.some((s) => s.signal === "allowlisted"));
  });
});
