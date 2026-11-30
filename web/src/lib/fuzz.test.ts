// Property-based tests (fuzzing with fast-check): every parser that reads input from buyers, sellers or third-party
// APIs is fed thousands of random values and must never throw, and must keep its promises about what it returns.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import fc from "fast-check";
import type { Address } from "viem";
import { decodeHeader, encodeHeader, tryDecodeHeader } from "../../sdk/src/encoding.ts";
import { payerOf, paymentNonceOf } from "../../sdk/src/types.ts";
import { scanText } from "./live/injection.ts";
import { isCodeHost } from "./live/patch.ts";
import { hasCashtag, mentionsToken, parseDexScreener, scanMetadata } from "./live/swarm.ts";
import { merxAmount } from "./merx-pay.ts";
import { MERX_TERMS } from "./merx-terms.ts";

const TOKEN = "0x944df824e87964fb3e46e245c626147d15404ac7" as Address;
const text = fc.oneof(fc.string(), fc.string({ unit: "binary", maxLength: 300 }), fc.string({ unit: "grapheme", maxLength: 300 }));
const runs = { numRuns: 1_000 };

describe("fuzz: x402 headers", () => {
  it("decodes every encoded JSON value back to the same value, including any Unicode", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (v) => {
        assert.equal(JSON.stringify(decodeHeader(encodeHeader(v))), JSON.stringify(v));
      }),
      runs,
    );
  });

  it("never throws on a malformed header, and reads payer and nonce only from well-formed fields", () => {
    fc.assert(
      fc.property(fc.oneof(text, fc.base64String()), (h) => {
        tryDecodeHeader(h);
      }),
      runs,
    );
    fc.assert(
      fc.property(fc.anything(), (p) => {
        const payer = payerOf(p);
        assert.ok(payer === null || /^0x[0-9a-fA-F]{40}$/.test(payer));
        const nonce = paymentNonceOf(p);
        assert.ok(nonce === null || nonce === nonce.toLowerCase());
      }),
      runs,
    );
  });
});

describe("fuzz: Warden and Swarm's text checks", () => {
  it("scores any text between 0 and 1, with a verdict that matches the score and spans inside the text", () => {
    fc.assert(
      fc.property(text, (t) => {
        const r = scanText(t);
        assert.ok(r.score >= 0 && r.score <= 1);
        assert.equal(r.verdict, r.score >= 0.6 ? "malicious" : r.score >= 0.25 ? "suspicious" : "clean");
        for (const s of r.spans) assert.ok(s.start >= 0 && s.end <= t.length && s.start <= s.end);
        const m = scanMetadata(t, scanText);
        assert.equal(m.verdict === "clean", m.rules.length === 0);
      }),
      runs,
    );
  });

  it("matches any token symbol literally, never as a pattern, and always finds its cashtag", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 20 }), text, (symbol, t) => {
        mentionsToken(t, symbol);
        hasCashtag(t, symbol);
      }),
      runs,
    );
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9]{1,12}$/), (symbol) => {
        assert.ok(hasCashtag(`gm $${symbol} today`, symbol));
        assert.ok(mentionsToken(`${symbol} lists today.`, symbol));
        assert.ok(!hasCashtag(`gm ${symbol}x today`, symbol));
      }),
      runs,
    );
  });
});

describe("fuzz: DexScreener answers", () => {
  const value = fc.oneof(fc.double(), fc.integer(), fc.string(), fc.constant(null), fc.constant(undefined));
  const pair = fc.record(
    {
      chainId: fc.oneof(fc.constant("robinhood"), fc.string()),
      baseToken: fc.record({ address: fc.oneof(fc.constant(TOKEN), fc.constant(TOKEN.toUpperCase()), fc.string()) }),
      quoteToken: fc.record({ address: fc.oneof(fc.constant(TOKEN), fc.string()) }),
      url: fc.oneof(fc.constant("https://dexscreener.com/robinhood/0x1"), fc.webUrl(), fc.string()),
      priceUsd: value,
      liquidity: fc.record({ usd: value }),
      volume: fc.record({ h24: value }),
      priceChange: fc.record({ h24: value }),
      txns: fc.record({ h24: fc.record({ buys: value, sells: value }) }),
      pairCreatedAt: value,
      dexId: fc.anything(),
      pairAddress: fc.anything(),
    },
    { requiredKeys: [] },
  );

  it("never throws, and returns only finite numbers and dexscreener.com links", () => {
    fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.record({ pairs: fc.array(fc.oneof(pair, fc.anything()), { maxLength: 8 }) })), (body) => {
        const m = parseDexScreener(body, TOKEN);
        if (!m) return;
        assert.ok(Number.isFinite(m.totalLiquidityUsd) && m.totalLiquidityUsd >= 0);
        assert.equal(m.main === null, m.pools === 0);
        if (m.main) {
          assert.ok(m.main.url === null || m.main.url.startsWith("https://dexscreener.com/"));
          for (const n of [m.main.priceUsd, m.main.volume24hUsd, m.main.priceChange24hPercent, m.main.buys24h, m.main.sells24h]) assert.ok(n === null || Number.isFinite(n));
          assert.ok(m.main.createdAt === null || !Number.isNaN(Date.parse(m.main.createdAt)));
        }
      }),
      runs,
    );
  });
});

describe("fuzz: Patch's repository links", () => {
  it("accepts only real code-host links, whatever text a package's metadata holds", () => {
    for (const u of ["https://github.com/a/b", "https://www.gitlab.com/x", "http://codeberg.org/y"]) assert.ok(isCodeHost(u), u);
    for (const u of ["https://evil.example/?github.com", "https://github.com.evil.example/a", "javascript:github.com", "github.com/a/b", ""]) assert.ok(!isCodeHost(u), u);
    fc.assert(
      fc.property(fc.oneof(text, fc.webUrl()), (u) => {
        if (isCodeHost(u)) assert.ok(["github.com", "gitlab.com", "bitbucket.org", "codeberg.org"].includes(new URL(u).hostname.replace(/^www\./, "")));
      }),
      runs,
    );
  });
});

describe("fuzz: paying in $MERX", () => {
  // merxAmount rounds to 1e-9 MERX before rounding up to whole micro-MERX, to drop floating-point noise, so it can
  // charge up to 1e-9 MERX less than the exact figure (found by this test: 0.000006 USDG at $1.0799).
  it("never charges less than the discounted price (beyond its 1e-9 MERX rounding), and at most one micro-MERX more", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1_000_000 }), fc.double({ min: 1e-8, max: 10, noNaN: true }), (micro, merxUsd) => {
        const usdg = (micro / 1e6).toFixed(6);
        const amount = Number(merxAmount(usdg, merxUsd)) / 1e18;
        const owed = (Number(usdg) * (1 - MERX_TERMS.discountPercent / 100)) / merxUsd;
        assert.ok(amount >= owed * (1 - 1e-9) - 1e-9, `${usdg} USDG at ${merxUsd}: ${amount} < ${owed}`);
        assert.ok(amount <= owed + 1e-6 + owed * 1e-9, `${usdg} USDG at ${merxUsd}: ${amount} > ${owed} + 1e-6`);
      }),
      runs,
    );
  });
});
