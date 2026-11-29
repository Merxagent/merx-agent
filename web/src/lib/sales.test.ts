import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, pad, toEventSelector, type Address, type Hex } from "viem";
import { merxTarget, loadBoard, loadRecent, rankBoard, recordSale, salesPath, summarize, testBuyers, usageBySkill, verifySale, type Board, type Sale } from "./sales.ts";
import { readJson, resetMemoryStore } from "./store.ts";

const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168";
const PAY_TO = "0x2fd96C03DFb3db7A2486276Dd4b19999487295a0" as Address;
const BUYER = "0x1111111111111111111111111111111111111111" as Address;
const TX = ("0x" + "cd".repeat(32)) as Hex;
const TRANSFER = toEventSelector("Transfer(address,address,uint256)");
const AUTH_USED = toEventSelector("AuthorizationUsed(address,bytes32)");
const BLOCK_TIME = 1_791_000_000;

function client({ from = BUYER, to = PAY_TO, value = 2000n, authorized = true, status = "success" } = {}) {
  const logs = [
    ...(authorized ? [{ address: USDG, logIndex: 3, topics: [AUTH_USED, pad(from), pad("0x01")], data: "0x" }] : []),
    { address: USDG, logIndex: 4, topics: [TRANSFER, pad(from), pad(to)], data: encodeAbiParameters([{ type: "uint256" }], [value]) },
  ];
  return {
    getTransactionReceipt: async () => ({ status, blockNumber: 10n, logs }),
    getBlock: async () => ({ timestamp: BigInt(BLOCK_TIME) }),
  } as never;
}

const target = merxTarget("warden/injection-scan", PAY_TO)!;

describe("sales ledger", () => {
  it("accepts an x402 settlement of the exact price to the pay-to address", async () => {
    const r = await verifySale(target, TX, client());
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.deepEqual(r.sale, { id: `${TX}:4`, tx: TX, skill: "warden/injection-scan", payer: BUYER, amount: "0.002", at: BLOCK_TIME * 1000 });
  });

  it("rejects plain transfers, wrong amounts, wrong payees and failed transactions", async () => {
    assert.deepEqual(await verifySale(target, TX, client({ authorized: false })), { ok: false, error: "no_matching_payment" });
    assert.deepEqual(await verifySale(target, TX, client({ value: 1999n })), { ok: false, error: "no_matching_payment" });
    assert.deepEqual(await verifySale(target, TX, client({ to: BUYER })), { ok: false, error: "no_matching_payment" });
    assert.deepEqual(await verifySale(target, TX, client({ status: "reverted" })), { ok: false, error: "transaction_failed" });
    assert.equal((await verifySale(target, "0x12", client())).ok, false);
    assert.equal(merxTarget("nope/none", PAY_TO), null);
    assert.equal(merxTarget("warden/injection-scan", null), null);
  });

  it("counts the operator's test purchases and knows which buyers they are", async () => {
    resetMemoryStore();
    const r = await verifySale(target, TX, client());
    assert.ok(r.ok);
    if (!r.ok) return;
    process.env.MERX_TEST_BUYERS = ` 0xdead000000000000000000000000000000000000 , ${r.sale.payer.toUpperCase().replace("0X", "0x")} `;
    try {
      assert.equal(await recordSale(target, r.sale), true);
      assert.ok(testBuyers().has(r.sale.payer.toLowerCase()));
      assert.equal((await loadBoard()).skills["warden/injection-scan"].calls, 1);
    } finally {
      delete process.env.MERX_TEST_BUYERS;
    }
  });

  it("records each payment once and keeps the leaderboard in step", async () => {
    resetMemoryStore();
    const r = await verifySale(target, TX, client());
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(await recordSale(target, r.sale), true);
    assert.equal(await recordSale(target, r.sale), false);
    const { sales } = await readJson<{ sales: Sale[] }>(salesPath(PAY_TO), { sales: [] });
    assert.equal(sales.length, 1);
    const board = await loadBoard();
    assert.equal(board.skills["warden/injection-scan"].calls, 1);
    assert.equal(board.skills["warden/injection-scan"].revenue, "0.002");
    assert.deepEqual(board.skills["warden/injection-scan"].buyers, [BUYER.toLowerCase()]);
  });

  it("summarizes revenue per skill, per day and per week", () => {
    const now = Date.UTC(2026, 9, 10, 12);
    const day = 86_400_000;
    const sale = (skill: string, amount: string, at: number, payer: Address = BUYER): Sale => ({ id: `${skill}${at}`, tx: TX, skill, payer, amount, at });
    const sales = [
      sale("warden/injection-scan", "0.002", now - 1000),
      sale("warden/injection-scan", "0.002", now - day, "0x2222222222222222222222222222222222222222"),
      sale("pulse/text-sentiment", "0.005", now - 9 * day),
      sale("gone-listing", "0.5", now - 40 * day),
    ];
    const d = summarize(PAY_TO, sales, [
      { ...target, status: "live" },
      { ...merxTarget("pulse/text-sentiment", PAY_TO)!, status: "live" },
      { ...merxTarget("tally/chain-snapshot", PAY_TO)!, status: "live" },
    ], now);
    assert.equal(d.totals.revenue, "0.509");
    assert.equal(d.totals.calls, 4);
    assert.equal(d.totals.buyers, 2);
    assert.equal(d.totals.last7, "0.004");
    assert.equal(d.totals.prev7, "0.005");
    assert.equal(d.daily.length, 30);
    assert.equal(d.daily.at(-1)!.revenue, "0.002");
    assert.equal(d.daily.at(-2)!.calls, 1);
    assert.deepEqual(d.skills.map((s) => [s.skill, s.calls, s.status]), [
      ["gone-listing", 1, "removed"],
      ["pulse/text-sentiment", 1, "live"],
      ["warden/injection-scan", 2, "live"],
      ["tally/chain-snapshot", 0, "live"],
    ]);
    assert.equal(d.skills.find((s) => s.skill === "warden/injection-scan")!.buyers, 2);
    assert.equal(d.recent[0].name, "Prompt Injection Scan");
  });

  it("counts 30-day buyers and calls per skill, each buyer once", () => {
    const now = Date.UTC(2026, 9, 10);
    const day = 86_400_000;
    const sale = (skill: string, at: number, payer: Address = BUYER): Sale => ({ id: `${skill}${at}`, tx: TX, skill, payer, amount: "0.002", at });
    const u = usageBySkill(
      [
        sale("a/x", now - 1000),
        sale("a/x", now - 2 * day),
        sale("a/x", now - 3 * day, "0x2222222222222222222222222222222222222222"),
        sale("a/x", now - 30 * day), // exactly 30 days ago falls outside the window
        sale("b/y", now - 31 * day),
        sale("b/z", now + day), // a future timestamp is ignored
      ],
      30,
      now,
    );
    assert.deepEqual(u, { "a/x": { buyers: 2, calls: 3, last: now - 1000 } });
  });

  it("adds each recorded sale to the public feed once, newest first", async () => {
    resetMemoryStore();
    const first: Sale = { id: "t1:1", tx: TX, skill: "warden/injection-scan", payer: BUYER, amount: "0.002", at: 1000 };
    const second: Sale = { ...first, id: "t2:1", at: 2000 };
    await recordSale(target, first);
    await recordSale(target, second);
    await recordSale(target, first);
    const feed = await loadRecent();
    assert.deepEqual(feed.map((f) => f.id), ["t2:1", "t1:1"]);
    assert.equal(feed[0].name, "Prompt Injection Scan");
    assert.equal(feed[0].href, "/agents/warden#injection-scan");
  });

  it("ranks by distinct buyers, then calls, and groups sellers", () => {
    const entry = (skill: string, seller: string, buyers: string[], calls: number, payTo = PAY_TO) => ({
      skill, name: skill, seller, payTo, href: "", kind: "merx" as const, calls, revenue: "0.01", buyers, last: calls,
    });
    const board: Board = {
      skills: {
        a: entry("a", "Warden", ["0x1", "0x2"], 2),
        b: entry("b", "Tally", ["0x1"], 9),
        c: entry("c", "Tally", ["0x3", "0x4", "0x5"], 3),
        d: entry("d", "Pulse", [], 0),
      },
    };
    const { skills, sellers } = rankBoard(board);
    assert.deepEqual(skills.map((x) => [x.rank, x.skill]), [[1, "c"], [2, "a"], [3, "b"]]);
    assert.deepEqual(sellers.map((x) => [x.seller, x.buyers, x.calls, x.skills, x.revenue]), [["Tally", 4, 12, 2, "0.02"], ["Warden", 2, 2, 1, "0.01"]]);
  });
});
