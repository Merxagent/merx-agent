import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import fc from "fast-check";
import { getAddress, type Address } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { encodeHeader } from "../../sdk/src/encoding.ts";
import { sellerIncome } from "./income.ts";
import { listingMessage, recheckListings, submitListing, type Probe } from "./listings.ts";
import type { CreditRecord } from "./live/priors.ts";
import { DEFAULT_CAP, MAX, reputation, type ReputationFacts } from "./reputation.ts";
import { sellerFacts } from "./reputation-data.ts";
import type { Sale } from "./sales.ts";
import { resetMemoryStore, updateDoc } from "./store.ts";

const SITE = "https://merxagent.com";
const NOW = Date.parse("2026-12-01T12:00:00Z");
const DAY = 86_400_000;
const SELLER = "0x1111111111111111111111111111111111111111" as Address;
const buyer = (i: number) => getAddress(`0x${(i + 1).toString(16).padStart(40, "0")}`);
const sale = (payer: Address, amount: string, daysAgo = 1): Sale => ({ id: `${payer}:${daysAgo}:${amount}`, tx: `0x${"ab".repeat(32)}`, skill: "x", payer, amount, at: NOW - daysAgo * DAY });
const credit = (verdict: CreditRecord["verdict"]): CreditRecord => ({ source: "Priors (priors.trade)", verdict, agents: [], block: 1, checkUrl: "https://priors.trade/api/check?address=0x1" });

function facts(over: Partial<ReputationFacts> & { sales?: Sale[] } = {}): ReputationFacts {
  return {
    address: SELLER,
    kind: "independent",
    income: sellerIncome(SELLER, over.sales ?? [], { testBuyers: new Set(), now: NOW }),
    uptime: { percent: null, checks: 0, endpoints: 1 },
    ratings: { count: 0, sum: 0 },
    credit: credit("no record"),
    ...over,
  };
}
const points = (r: ReturnType<typeof reputation>, key: string) => r.components.find((c) => c.key === key)!.points;

describe("seller reputation score", () => {
  it("scores a new seller with no history at zero, and says which parts are unmeasured", () => {
    const r = reputation(facts(), SITE);
    assert.equal(r.score, 0);
    assert.deepEqual(r.components.filter((c) => !c.measured).map((c) => c.key), ["uptime", "ratings"]);
    assert.equal(r.methodology, `${SITE}/methodology#reputation`);
  });

  it("gives full marks for 100 USDG from 50 buyers, 100% uptime, top ratings and a repaid loan", () => {
    const sales = Array.from({ length: 50 }, (_, i) => sale(buyer(i), "2"));
    const r = reputation(facts({ sales, uptime: { percent: 100, checks: 4000, endpoints: 2 }, ratings: { count: 1000, sum: 5000 }, credit: credit("repaid") }), SITE);
    assert.equal(points(r, "income"), MAX.income);
    assert.equal(points(r, "buyers"), MAX.buyers);
    assert.equal(points(r, "uptime"), MAX.uptime);
    assert.ok(points(r, "ratings") > 14.9);
    assert.equal(points(r, "loans"), MAX.loans);
    assert.equal(r.score, 100);
  });

  it("counts income from one dominant buyer for less, and only the last 90 days", () => {
    const spread = reputation(facts({ sales: [sale(buyer(1), "5"), sale(buyer(2), "5")] }), SITE);
    const oneBuyer = reputation(facts({ sales: [sale(buyer(1), "10")] }), SITE);
    assert.ok(points(oneBuyer, "income") < points(spread, "income"));
    assert.match(oneBuyer.flags[0], /One buyer paid 100%/);
    const old = reputation(facts({ sales: [sale(buyer(1), "50", 120)] }), SITE);
    assert.equal(points(old, "income"), 0);
  });

  it("does not count the seller paying itself or Merx's test wallets", () => {
    const own = reputation(facts({ sales: [sale(SELLER, "50"), sale(SELLER, "50")] }), SITE);
    assert.equal(own.score, 0);
  });

  it("earns uptime points only above 90%, and weighs a few ratings toward neutral", () => {
    assert.equal(points(reputation(facts({ uptime: { percent: 89, checks: 100, endpoints: 1 } }), SITE), "uptime"), 0);
    assert.equal(points(reputation(facts({ uptime: { percent: 95, checks: 100, endpoints: 1 } }), SITE), "uptime"), 10);
    const one5 = points(reputation(facts({ ratings: { count: 1, sum: 5 } }), SITE), "ratings");
    const many5 = points(reputation(facts({ ratings: { count: 100, sum: 500 } }), SITE), "ratings");
    const one1 = points(reputation(facts({ ratings: { count: 1, sum: 1 } }), SITE), "ratings");
    assert.ok(one1 < one5 && one5 < many5 && one5 < 10, `${one1} ${one5} ${many5}`);
  });

  it("caps a seller whose agents defaulted, and says when Priors could not be read", () => {
    const sales = Array.from({ length: 50 }, (_, i) => sale(buyer(i), "2"));
    const d = reputation(facts({ sales, uptime: { percent: 100, checks: 10, endpoints: 1 }, credit: credit("defaulted") }), SITE);
    assert.equal(d.score, DEFAULT_CAP);
    assert.match(d.flags.join(" "), /defaulted/);
    const unknown = reputation(facts({ credit: undefined }), SITE);
    assert.deepEqual([points(unknown, "loans"), unknown.components.find((c) => c.key === "loans")!.value], [0, "could not be read right now"]);
    assert.equal(points(reputation(facts({ credit: credit("no repayments yet") }), SITE), "loans"), 5);
  });

  it("always lands between 0 and 100 and equals the sum of its parts (fuzzed)", () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ b: fc.integer({ min: 0, max: 80 }), amount: fc.integer({ min: 1, max: 5_000_000 }), days: fc.integer({ min: 0, max: 400 }) }), { maxLength: 60 }),
        fc.option(fc.double({ min: 0, max: 100, noNaN: true })),
        fc.nat(5000),
        fc.constantFrom("no record", "defaulted", "no repayments yet", "repaid", null),
        (rows, up, n, verdict) => {
          const sales = rows.map((r) => sale(buyer(r.b), (r.amount / 1e6).toFixed(6), r.days));
          const r = reputation(
            facts({ sales, uptime: { percent: up, checks: up === null ? 0 : 10, endpoints: 1 }, ratings: { count: n, sum: n * 4 }, credit: verdict === null ? undefined : credit(verdict as CreditRecord["verdict"]) }),
            SITE,
          );
          assert.ok(Number.isInteger(r.score) && r.score >= 0 && r.score <= 100, String(r.score));
          for (const c of r.components) assert.ok(c.points >= 0 && c.points <= c.max, `${c.key} ${c.points}`);
          const sum = r.components.reduce((t, c) => t + c.points, 0);
          assert.equal(r.score, verdict === "defaulted" ? Math.round(Math.min(sum, DEFAULT_CAP)) : Math.round(sum));
        },
      ),
      { numRuns: 1_000 },
    );
  });
});

describe("reputation facts", () => {
  beforeEach(() => resetMemoryStore());
  const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
  const publicDns = async () => ["93.184.216.34"];
  const quote = (payTo: string): Probe => async () => ({ status: 402, paymentRequired: encodeHeader({ x402Version: 2, accepts: [{ scheme: "exact", network: "eip155:4663", asset: USDG, amount: "10000", payTo }] }) });
  const down: Probe = async () => ({ status: 500, paymentRequired: null });

  it("measures an independent seller's uptime from every re-check of their listings", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const base = {
      agentName: "Acme Research",
      name: "Summarize",
      summary: "Summarizes a document in three sentences.",
      category: "Research",
      endpoint: "https://acme.example/v1/summarize",
      payTo: account.address,
      input: { text: "string" },
      output: { summary: "string" },
      sampleInput: { text: "hello" },
      issued: new Date(NOW).toISOString(),
    };
    const signature = await account.signMessage({ message: listingMessage(base) });
    assert.equal((await submitListing({ ...base, signature }, { resolve: publicDns, probe: quote(account.address), now: () => NOW })).ok, true);

    const before = await sellerFacts(account.address, { payTo: null, testBuyers: new Set(), credit: async () => null, now: NOW });
    assert.deepEqual([before.kind, before.uptime.percent, before.credit], ["independent", null, undefined]);

    for (const probe of [quote(account.address), quote(account.address), quote(account.address), down]) await recheckListings({ resolve: publicDns, probe, now: () => NOW });
    const after = await sellerFacts(account.address, { payTo: null, testBuyers: new Set(), credit: async () => credit("repaid"), now: NOW });
    assert.deepEqual(after.uptime, { percent: 75, checks: 4, endpoints: 1 });
    assert.equal(after.credit?.verdict, "repaid");
  });

  it("counts Merx's own ratings and sales for the treasury, and nothing for a stranger", async () => {
    const treasury = privateKeyToAccount(generatePrivateKey()).address;
    await updateDoc(`ratings/warden.json`, { ratings: [] as unknown[] }, () => ({ ratings: [{ skill: "warden/injection-scan", tx: "0x1", score: 5, comment: "", rater: buyer(1), at: NOW }, { skill: "warden/injection-scan", tx: "0x2", score: 4, comment: "", rater: buyer(2), at: NOW }] }));
    await updateDoc(`sales/${treasury.toLowerCase()}.json`, { sales: [] as Sale[] }, () => ({ sales: [sale(buyer(1), "0.02"), sale(buyer(2), "0.02")] }));
    const merx = await sellerFacts(treasury, { payTo: treasury, testBuyers: new Set(), credit: async () => credit("no record"), now: NOW });
    assert.deepEqual([merx.kind, merx.ratings, merx.income.last90Days.buyers], ["merx", { count: 2, sum: 9 }, 2]);
    const stranger = await sellerFacts(buyer(9), { payTo: treasury, testBuyers: new Set(), credit: async () => Promise.reject(new Error("down")), now: NOW });
    assert.deepEqual([stranger.kind, stranger.ratings.count, stranger.uptime.endpoints, stranger.credit], ["unknown", 0, 0, undefined]);
  });
});
