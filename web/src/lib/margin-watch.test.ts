import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, describe, it } from "node:test";
import type { Address, Hex } from "viem";
import { LIVE_SKILLS } from "./live/skills.ts";
import type { BorrowPosition } from "./live/margin.ts";
import { confirmOnChain, listedCandidates, mergeListed, originalList, plainName } from "./live/margin-markets.ts";
import { runTrial } from "./live/trial-run.ts";
import { decide, deliver, MAX_FAILURES, REMIND_MS, runWatches, secretMatches, signBody, startWatch, stopWatch, watchSecret, WATCHES_DOC, type Watch, type WatchEvent } from "./margin-watch.ts";
import { STUDIO_SKILLS } from "./studio-server.ts";
import { readJson, resetMemoryStore } from "./store.ts";

const SECRET = "test-server-secret";
const NOW = Date.parse("2026-12-01T12:00:00Z");
const OWNER = "0xb80Ebc2e6f0aE48D801471F563526eFa47b1E236" as Address;
const HOOK = "https://hooks.example/merx";
const AAPL = "0x947ae981cc823024ea00b602f6ea72d049cac05d66ef096198ceeb998651c175" as Hex;
const NVDA = "0xf5ff7d546af5e72f3912d2aa723088fd0bf66fddc158714995637714d9db6e4c" as Hex;

function position(status: BorrowPosition["status"], id: Hex = AAPL, over: Partial<BorrowPosition> = {}): BorrowPosition {
  return {
    market: {
      id,
      link: `https://app.morpho.org/robinhood/market/${id}`,
      collateral: { symbol: id === AAPL ? "AAPL" : "NVDA", name: null, address: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9", decimals: 18, robinhoodToken: true },
      loan: { symbol: "USDG", address: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", decimals: 6 },
      lltv: 0.625,
      priceUsdg: 200,
      oracle: { address: "0x0000000000000000000000000000000000000001", feed: "AAPL / USD", updatedAt: null, ageHours: 1, stale: false },
      borrowApyPercent: 2,
      totalBorrowedUsdg: 1,
      availableLiquidityUsdg: 1,
      utilizationPercent: 50,
      liquidationPenaltyPercent: 12,
      listedByMerx: true,
    },
    collateralAmount: 10,
    collateralValueUsdg: 2000,
    debtUsdg: status === "no_debt" ? 0 : 1150,
    ltvPercent: 57.5,
    liquidationPriceUsdg: 184,
    dropToLiquidationPercent: 8,
    status,
    warnings: [],
    ...over,
  };
}

function watch(over: Partial<Watch> = {}): Watch {
  return { id: "a".repeat(24), address: OWNER, webhook: HOOK, alertAt: "at_risk", newMarkets: false, createdAt: NOW, expiresAt: NOW + 30 * 86_400_000, marketIds: [AAPL], marketIdsAt: NOW, notified: {}, failures: 0, paused: false, ...over };
}
const types = (r: ReturnType<typeof decide>) => r.due.map((d) => d.event.type);

describe("Margin alerts: what to announce", () => {
  it("announces a loan when it reaches the level, again when it gets worse, and not while it stays the same", () => {
    const w = watch();
    assert.deepEqual(types(decide(w, [position("safe"), position("watch")], NOW)), []);
    const first = decide(w, [position("at_risk")], NOW);
    assert.deepEqual(types(first), ["margin.alert"]);
    assert.match(first.due[0].event.text, /AAPL loan of 0xb80E…E236 on Morpho is close to liquidation\. Liquidation at 184 USDG per AAPL; the price is 200\. It can fall 8% more/);
    const after = watch({ notified: { [AAPL]: first.due[0].state! } });
    assert.deepEqual(types(decide(after, [position("at_risk")], NOW + 60_000)), [], "no repeat within six hours");
    assert.deepEqual(types(decide(after, [position("liquidatable")], NOW + 60_000)), ["margin.alert"], "worse is announced at once");
    const reminder = decide(after, [position("at_risk")], NOW + REMIND_MS);
    assert.deepEqual([types(reminder), reminder.due[0].event.reminder], [["margin.alert"], true]);
  });

  it("starts earlier for alertAt watch, never reminds at that level, and says when a loan recovers or closes", () => {
    const w = watch({ alertAt: "watch" });
    const first = decide(w, [position("watch")], NOW);
    assert.deepEqual(types(first), ["margin.alert"]);
    const noted = watch({ alertAt: "watch", notified: { [AAPL]: first.due[0].state! } });
    assert.deepEqual(types(decide(noted, [position("watch")], NOW + REMIND_MS * 2)), [], "the early level is not repeated");
    assert.deepEqual(types(decide(noted, [position("safe")], NOW)), ["margin.recovered"]);
    assert.deepEqual(types(decide(noted, [position("no_debt")], NOW)), ["margin.recovered"]);
    const closed = decide(noted, [], NOW);
    assert.deepEqual([types(closed), closed.due[0].event.status], [["margin.recovered"], "closed"]);
  });

  it("leaves a loan alone while its price cannot be read, and tracks each market on its own", () => {
    const noted = watch({ notified: { [AAPL]: { rank: 2, at: NOW } } });
    assert.deepEqual(types(decide(noted, [position("unknown")], NOW + REMIND_MS)), []);
    const two = decide(watch(), [position("at_risk", AAPL), position("liquidatable", NVDA)], NOW);
    assert.deepEqual(two.due.map((d) => [d.market, d.state?.rank]), [[AAPL, 2], [NVDA, 3]]);
  });

  it("remembers an improvement that is still above the level without a message, so getting worse again is announced", () => {
    const noted = watch({ notified: { [AAPL]: { rank: 3, at: NOW } } });
    const better = decide(noted, [position("at_risk")], NOW + 60_000);
    assert.deepEqual([types(better), better.quiet[AAPL]], [[], { rank: 2, at: NOW }]);
    assert.deepEqual(types(decide(watch({ notified: better.quiet }), [position("liquidatable")], NOW + 120_000)), ["margin.alert"]);
  });
});

describe("Margin alerts: delivery", () => {
  beforeEach(() => resetMemoryStore());
  const resolve = async () => ["93.184.216.34"];

  it("signs every event with the watch's secret, so the receiver can check it came from Merx", async () => {
    let got: { body: string; headers: Headers } | null = null;
    const fetchImpl = (async (_url: string, init: RequestInit) => {
      got = { body: String(init.body), headers: new Headers(init.headers) };
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    const e = { type: "margin.alert", watchId: "b".repeat(24), address: OWNER, at: "", expiresAt: "", text: "hi", content: "hi" } as WatchEvent;
    assert.equal(await deliver(HOOK, e, { fetch: fetchImpl, resolve, serverSecret: SECRET }), true);
    const secret = watchSecret("b".repeat(24), SECRET);
    assert.equal(got!.headers.get("x-merx-signature"), `sha256=${createHmac("sha256", secret).update(got!.body).digest("hex")}`);
    assert.equal(signBody(secret, got!.body), got!.headers.get("x-merx-signature"));
    assert.equal(got!.headers.get("x-merx-event"), "margin.alert");
  });

  it("never posts to a private address or plain http, and treats non-2xx as failed", async () => {
    let calls = 0;
    const ok = (async () => (calls++, new Response("", { status: 200 }))) as unknown as typeof fetch;
    const e = { type: "margin.alert", watchId: "b".repeat(24) } as WatchEvent;
    assert.equal(await deliver(HOOK, e, { fetch: ok, resolve: async () => ["10.0.0.5"], serverSecret: SECRET }), false);
    assert.equal(await deliver("http://hooks.example/x", e, { fetch: ok, resolve, serverSecret: SECRET }), false);
    assert.equal(await deliver("https://127.0.0.1/x", e, { fetch: ok, resolve, serverSecret: SECRET }), false);
    assert.equal(calls, 0);
    assert.equal(await deliver(HOOK, e, { fetch: (async () => new Response("", { status: 500 })) as unknown as typeof fetch, resolve, serverSecret: SECRET }), false);
    assert.equal(await deliver(HOOK, e, { fetch: (async () => new Response("", { status: 302 })) as unknown as typeof fetch, resolve, serverSecret: SECRET }), false);
  });

  it("stores a watch only after the webhook accepts the first event, renews it in place, and stops it with the secret", async () => {
    const accepts = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    const refuses = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    const input = { address: OWNER, webhook: HOOK, alertAt: "at_risk" as const, newMarkets: true };
    await assert.rejects(startWatch(input, [], [AAPL], { fetch: refuses, resolve, serverSecret: SECRET, now: NOW }), /did not accept/);
    assert.equal((await readJson<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] })).watches.length, 0, "nothing stored for a dead webhook");

    const a = await startWatch(input, [position("safe")], [AAPL], { fetch: accepts, resolve, serverSecret: SECRET, now: NOW });
    const b = await startWatch(input, [], [AAPL], { fetch: accepts, resolve, serverSecret: SECRET, now: NOW + 86_400_000 });
    assert.equal(b.watch.id, a.watch.id);
    assert.equal(b.renewed, true);
    assert.equal(b.watch.expiresAt, a.watch.expiresAt + 30 * 86_400_000, "renewing adds 30 days to what was left");
    assert.equal((await readJson<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] })).watches.length, 1);

    assert.equal(secretMatches(a.watch.id, watchSecret(a.watch.id, SECRET), SECRET), true);
    assert.equal(await stopWatch(a.watch.id, "wrong", SECRET), false);
    assert.equal(await stopWatch(a.watch.id, watchSecret(a.watch.id, SECRET), SECRET), true);
    assert.equal((await readJson<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] })).watches.length, 0);
  });

  it("runs every active watch, remembers only what was delivered, retries the rest, and pauses a dead webhook", async () => {
    let up = true;
    const sent: string[] = [];
    const fetchImpl = (async (_u: string, init: RequestInit) => {
      const e = JSON.parse(String(init.body)) as WatchEvent;
      if (!up) return new Response("", { status: 503 });
      sent.push(e.type);
      return new Response("", { status: 200 });
    }) as unknown as typeof fetch;
    const input = { address: OWNER, webhook: HOOK, alertAt: "at_risk" as const, newMarkets: true };
    await startWatch(input, [], [AAPL], { fetch: fetchImpl, resolve, serverSecret: SECRET, now: NOW });
    sent.length = 0;
    const deps = (now: number, status: BorrowPosition["status"], extra = {}) => ({
      fetch: fetchImpl,
      resolve,
      serverSecret: SECRET,
      now,
      marketsOf: async () => [AAPL],
      positionsOf: async () => [position(status)],
      newMarkets: [],
      ...extra,
    });

    up = false;
    assert.deepEqual(await runWatches(deps(NOW + 1, "at_risk")), { watches: 1, sent: 0, failed: 1 });
    up = true;
    assert.deepEqual(await runWatches(deps(NOW + 2, "at_risk")), { watches: 1, sent: 1, failed: 0 }, "the missed alert goes out on the next run");
    assert.deepEqual(await runWatches(deps(NOW + 3, "at_risk")), { watches: 1, sent: 0, failed: 0 }, "and only once");
    const market = { ...originalList()[0], firstSeen: new Date(NOW).toISOString() };
    await runWatches(deps(NOW + 4, "at_risk", { newMarkets: [market] }));
    assert.deepEqual(sent, ["margin.alert", "margin.new_market"]);

    up = false;
    const [w] = (await readJson<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] })).watches;
    await updateFailures(w.id, MAX_FAILURES - 1);
    await runWatches(deps(NOW + REMIND_MS * 2, "at_risk"));
    const [paused] = (await readJson<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] })).watches;
    assert.equal(paused.paused, true);
    assert.deepEqual(await runWatches(deps(NOW + REMIND_MS * 3, "liquidatable")), { watches: 0, sent: 0, failed: 0 });
    assert.deepEqual(await runWatches(deps(NOW + 40 * 86_400_000, "liquidatable")), { watches: 0, sent: 0, failed: 0 }, "expired");
  });
});

async function updateFailures(id: string, failures: number) {
  const { updateDoc } = await import("./store.ts");
  await updateDoc<{ watches: Watch[] }>(WATCHES_DOC, { watches: [] }, (d) => ({ watches: d.watches.map((w) => (w.id === id ? { ...w, failures } : w)) }));
}

describe("Margin alerts: the paid skill", () => {
  beforeEach(() => resetMemoryStore());

  it("checks its input before payment, and never runs for free", async () => {
    const skill = LIVE_SKILLS["margin/position-watch"];
    assert.equal(skill.paidOnly, true);
    assert.deepEqual(skill.validate({ address: OWNER, webhook: HOOK }), { ok: true, value: { address: OWNER, webhook: HOOK, alertAt: "at_risk", newMarkets: false } });
    assert.equal(skill.validate({ address: OWNER, webhook: "http://hooks.example" }).ok, false);
    assert.equal(skill.validate({ address: OWNER, webhook: HOOK, alertAt: "soon" }).ok, false);
    assert.equal(skill.validate({ address: OWNER, webhook: HOOK, newMarkets: "yes" }).ok, false);
    assert.equal(skill.validate({ address: "0x1", webhook: HOOK }).ok, false);
    const trial = await runTrial("margin/position-watch", { address: OWNER, webhook: HOOK }, "visitor", () => ({}) as never);
    assert.deepEqual(trial.ok ? null : [trial.status, trial.error], [400, "paid_only"]);
    assert.equal(STUDIO_SKILLS["margin/position-watch"], undefined, "not a Studio step");
  });
});

describe("Morpho-listed stock markets", () => {
  const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
  const item = (over: Record<string, unknown> = {}) => ({ marketId: AAPL, listed: true, collateralAsset: { symbol: "AAPL", address: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9", name: "Apple • Robinhood Token" }, loanAsset: { address: USDG }, ...over });

  it("takes only listed USDG markets with a well-formed collateral from Morpho's answer", () => {
    const c = listedCandidates({ data: { markets: { items: [item(), item({ listed: false, marketId: NVDA }), item({ marketId: NVDA, loanAsset: { address: "0x0000000000000000000000000000000000000001" } }), item({ marketId: "0x12" }), item({ collateralAsset: null }), item({ collateralAsset: { symbol: "<script>", address: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9", name: "x" } })] } } });
    assert.deepEqual(c.map((m) => [m.symbol, m.name, m.id]), [["AAPL", "Apple", AAPL]]);
    assert.throws(() => listedCandidates({ errors: [{ message: "boom" }] }));
    assert.equal(plainName("NVIDIA • Robinhood Token"), "NVIDIA");
  });

  it("keeps only what the chain confirms: USDG loan, the named collateral and Robinhood's beacon", async () => {
    const BEACON_WORD = "0x000000000000000000000000e10b6f6b275de231345c20d14ab812db62151b00";
    const fake = (loan: string, collateral: string, beacon: string) => ({
      multicall: async () => [{ status: "success", result: [loan, collateral, "0x0", "0x0", BigInt(1)] }],
      getStorageAt: async () => beacon as Hex,
    });
    const m = { symbol: "AAPL", name: "Apple", collateral: "0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9" as Address, id: AAPL };
    assert.equal((await confirmOnChain(fake(USDG, m.collateral, BEACON_WORD) as never, [m])).length, 1);
    assert.equal((await confirmOnChain(fake("0x0000000000000000000000000000000000000002", m.collateral, BEACON_WORD) as never, [m])).length, 0, "another loan token");
    assert.equal((await confirmOnChain(fake(USDG, "0x0000000000000000000000000000000000000003", BEACON_WORD) as never, [m])).length, 0, "another collateral");
    assert.equal((await confirmOnChain(fake(USDG, m.collateral, `0x${"0".repeat(64)}`) as never, [m])).length, 0, "not a Robinhood token");
  });

  it("keeps first-seen dates and reports only markets that are new", () => {
    const prev = originalList();
    const fresh = [...prev.slice(1).map(({ firstSeen, ...m }) => (void firstSeen, m)), { symbol: "AMZN", name: "Amazon", collateral: "0x12f190a9F9d7D37a250758b26824B97CE941bF54" as Address, id: `0x${"b3".repeat(32)}` as Hex }];
    const { markets, added } = mergeListed(prev, fresh, NOW);
    assert.deepEqual(added.map((m) => m.symbol), ["AMZN"]);
    assert.equal(markets.length, prev.length);
    assert.ok(!markets.some((m) => m.id === prev[0].id), "a market Morpho no longer lists drops out");
    assert.equal(markets.find((m) => m.symbol === "AMZN")!.firstSeen, new Date(NOW).toISOString());
  });
});
