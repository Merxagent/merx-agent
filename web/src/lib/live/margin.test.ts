import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Address, Hex } from "viem";
import { checkPositions, planPosition, ROBINHOOD_TOKEN_BEACON, STOCK_MARKETS, USDG, type Reader } from "./margin.ts";
import { LIVE_SKILLS } from "./skills.ts";

const NOW = Math.floor(Date.now() / 1000);
const NVDA = STOCK_MARKETS.find((m) => m.symbol === "NVDA")!;
const ORACLE = "0x00000000000000000000000000000000000000a1" as Address;
const FEED = "0x00000000000000000000000000000000000000f1" as Address;
const IRM = "0x00000000000000000000000000000000000000e1" as Address;
const USER = "0x00000000000000000000000000000000000000b0" as Address;

interface FakeMarket {
  collateral: Address;
  beacon: Address;
  pricePerToken: number; // USDG
  lltv: number;
  supply: bigint;
  borrow: bigint;
  borrowShares: bigint;
  feedAgeSeconds: number;
}

/** Answers the reads Margin makes, as Morpho, the oracle, the feed, the tokens and the IRM would. */
function fakeChain(markets: Record<Hex, FakeMarket>, positions: Record<Hex, [bigint, bigint, bigint]> = {}): Reader {
  const byId = (id: unknown) => markets[String(id).toLowerCase() as Hex];
  const answer = (c: { address: string; functionName: string; args?: readonly unknown[] }): unknown => {
    switch (c.functionName) {
      case "idToMarketParams": {
        const m = byId(c.args![0]);
        return m ? [USDG, m.collateral, ORACLE, IRM, BigInt(Math.round(m.lltv * 1e18))] : [USDG, "0x0000000000000000000000000000000000000000", ORACLE, IRM, BigInt(0)];
      }
      case "market": {
        const m = byId(c.args![0]);
        return m ? [m.supply, m.supply * BigInt(1e6), m.borrow, m.borrowShares, BigInt(NOW), BigInt(0)] : [BigInt(0), BigInt(0), BigInt(0), BigInt(0), BigInt(0), BigInt(0)];
      }
      case "position":
        return positions[String(c.args![0]).toLowerCase() as Hex] ?? [BigInt(0), BigInt(0), BigInt(0)];
      case "borrowRateView":
        return BigInt(0); // no interest, so the arithmetic below is exact
      case "price":
        return BigInt(Math.round(Object.values(markets)[0].pricePerToken * 1e6)) * BigInt(10) ** BigInt(18);
      case "BASE_FEED_1":
        return FEED;
      case "latestRoundData":
        return [BigInt(1), BigInt(1), BigInt(0), BigInt(NOW - Object.values(markets)[0].feedAgeSeconds), BigInt(1)];
      case "description":
        return "RHNVDA / USD";
      case "symbol":
        return c.address.toLowerCase() === USDG.toLowerCase() ? "USDG" : "NVDA";
      case "decimals":
        return c.address.toLowerCase() === USDG.toLowerCase() ? 6 : 18;
      default:
        throw new Error(`unexpected ${c.functionName}`);
    }
  };
  return {
    multicall: (async ({ contracts }: { contracts: { address: string; functionName: string; args?: readonly unknown[] }[] }) =>
      contracts.map((c) => ({ status: "success", result: answer(c) }))) as never,
    getStorageAt: (async ({ address }: { address: Address }) => {
      const m = Object.values(markets).find((x) => x.collateral.toLowerCase() === address.toLowerCase());
      return `0x${"0".repeat(24)}${(m?.beacon ?? "0x0000000000000000000000000000000000000000").slice(2).toLowerCase()}`;
    }) as never,
    getBlockNumber: (async () => BigInt(25_000_000)) as never,
    getLogs: (async ({ fromBlock }: { fromBlock: bigint }) => (fromBlock === BigInt(0) ? Object.keys(positions).map((id) => ({ args: { id } })) : [])) as never,
  };
}

const healthy: FakeMarket = { collateral: NVDA.collateral, beacon: ROBINHOOD_TOKEN_BEACON, pricePerToken: 150, lltv: 0.625, supply: BigInt(100_000e6), borrow: BigInt(50_000e6), borrowShares: BigInt(50_000e12), feedAgeSeconds: 3600 };

describe("Margin position plan", () => {
  it("works out the liquidation price, the room to fall and the stress table", async () => {
    const plan = await planPosition(fakeChain({ [NVDA.id]: healthy }), { collateral: "NVDA", amount: 10, borrow: 500, market: NVDA.id }, "eip155:4663");
    assert.equal(plan.collateralValueUsdg, 1500);
    assert.equal(plan.maxBorrowUsdg, 937.5);
    assert.equal(plan.borrow!.liquidationPriceUsdg, 80);
    assert.equal(plan.borrow!.ltvPercent, 33.33);
    assert.equal(plan.borrow!.dropToLiquidationPercent, 46.67);
    assert.deepEqual(plan.stress.map((s) => s.liquidated), [false, false, false, false, true]);
    assert.deepEqual(plan.buffers.find((b) => b.survivesDropPercent === 50), { survivesDropPercent: 50, maxBorrowUsdg: 468.75 });
    assert.equal(plan.market.liquidationPenaltyPercent, 12.68);
    assert.equal(plan.market.listedByMerx, true);
    assert.equal(plan.market.availableLiquidityUsdg, 50_000);
    assert.deepEqual(plan.warnings, []);
  });

  it("warns about a borrow above the limit, a stale price and a look-alike token", async () => {
    const fake = { ...healthy, beacon: "0x00000000000000000000000000000000000000dd" as Address, feedAgeSeconds: 5 * 86_400 };
    const plan = await planPosition(fakeChain({ [NVDA.id]: fake }), { collateral: "NVDA", amount: 10, borrow: 1_000, market: NVDA.id }, "eip155:4663");
    assert.equal(plan.market.collateral.robinhoodToken, false);
    assert.equal(plan.market.listedByMerx, false);
    const text = plan.warnings.join(" ");
    assert.match(text, /not a Robinhood stock token/);
    assert.match(text, /hours old/);
    assert.match(text, /above the 937\.5 USDG/);
  });
});

describe("Margin position check", () => {
  it("turns borrow shares into debt the way Morpho does and rates how close the loan is to liquidation", async () => {
    // 600 USDG of debt against 10 NVDA at 150: 40% LTV, 64% of the 62.5% limit.
    const positions = { [NVDA.id]: [BigInt(0), BigInt(600e12), BigInt(10) * BigInt(1e18)] as [bigint, bigint, bigint] };
    const r = await checkPositions(fakeChain({ [NVDA.id]: healthy }, positions), USER, "eip155:4663");
    assert.equal(r.positions.length, 1);
    const p = r.positions[0];
    assert.equal(p.debtUsdg, 600);
    assert.equal(p.ltvPercent, 40);
    assert.equal(p.liquidationPriceUsdg, 96);
    assert.equal(p.dropToLiquidationPercent, 36);
    assert.equal(p.status, "safe");
  });

  it("flags a loan past the limit as liquidatable", async () => {
    const positions = { [NVDA.id]: [BigInt(0), BigInt(1_000e12), BigInt(10) * BigInt(1e18)] as [bigint, bigint, bigint] };
    const r = await checkPositions(fakeChain({ [NVDA.id]: healthy }, positions), USER, "eip155:4663");
    assert.equal(r.positions[0].status, "liquidatable");
    assert.match(r.positions[0].warnings[0], /past the liquidation limit/);
  });

  it("answers an address with no positions", async () => {
    const r = await checkPositions(fakeChain({ [NVDA.id]: healthy }), USER, "eip155:4663");
    assert.deepEqual([r.positions.length, r.totals.debtUsdg], [0, 0]);
  });
});

describe("Margin skills", () => {
  it("accept supported stock symbols and refuse anything else before payment", () => {
    const plan = LIVE_SKILLS["margin/position-plan"];
    assert.equal(plan.validate({ collateral: "nvda", amount: 10, borrow: 500 }).ok, true);
    assert.equal(plan.validate({ collateral: "DOGE", amount: 10 }).ok, false);
    assert.equal(plan.validate({ collateral: "NVDA", amount: 0 }).ok, false);
    assert.equal(plan.validate({ collateral: "NVDA", amount: 10, borrow: -1 }).ok, false);
    assert.equal(plan.validate({ amount: 10, market: "0x1234" }).ok, false);
    assert.equal(LIVE_SKILLS["margin/position-check"].validate({ address: "0x12" }).ok, false);
  });
});
