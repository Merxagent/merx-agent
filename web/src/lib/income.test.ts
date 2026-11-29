import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Address, Hex } from "viem";
import { sellerIncome } from "./income.ts";
import type { Sale } from "./sales.ts";

const SELLER = "0x00000000000000000000000000000000000000aa" as Address;
const NOW = Date.parse("2026-11-30T12:00:00Z");
const DAY = 86_400_000;
let n = 0;
const sale = (payer: string, amount: string, daysAgo: number): Sale => ({
  id: `0x${(++n).toString(16)}:0`,
  tx: `0x${n.toString(16).padStart(64, "0")}` as Hex,
  skill: "abcdefghij",
  payer: payer as Address,
  amount,
  at: NOW - daysAgo * DAY,
});

describe("seller income", () => {
  const A = "0x00000000000000000000000000000000000000a1";
  const B = "0x00000000000000000000000000000000000000b2";
  const TEST = "0x00000000000000000000000000000000000000c3";
  const sales = [sale(A, "0.02", 1), sale(A, "0.02", 40), sale(B, "0.01", 100), sale(SELLER, "5", 2), sale(TEST, "1", 3)];
  const income = sellerIncome(SELLER, sales, { testBuyers: new Set([TEST]), now: NOW });

  it("counts what buyers paid, without the seller's own payments or test wallets", () => {
    assert.deepEqual([income.total.calls, income.total.usdg, income.total.buyers], [3, "0.05", 2]);
    assert.deepEqual(income.excluded, { selfPayments: 1, testPayments: 1 });
  });

  it("splits the income into windows and months", () => {
    assert.deepEqual(income.last30Days, { calls: 1, usdg: "0.02", buyers: 1 });
    assert.deepEqual(income.last90Days, { calls: 2, usdg: "0.04", buyers: 1 });
    assert.equal(income.monthly.length, 12);
    assert.equal(income.monthly.at(-1)!.month, "2026-11");
    assert.equal(income.monthly.reduce((t, m) => t + m.calls, 0), 3);
  });

  it("shows how much depends on one buyer, and when selling started", () => {
    assert.equal(income.total.topBuyerShare, 0.8);
    assert.equal(income.total.firstSaleAt, new Date(NOW - 100 * DAY).toISOString());
    assert.equal(income.total.lastSaleAt, new Date(NOW - DAY).toISOString());
    assert.equal(income.recent[0].usdg, "0.02");
  });

  it("answers an address with no sales", () => {
    const empty = sellerIncome(SELLER, [], { testBuyers: new Set(), now: NOW });
    assert.deepEqual([empty.total.calls, empty.total.usdg, empty.total.topBuyerShare, empty.total.firstSaleAt], [0, "0", 0, null]);
  });
});
