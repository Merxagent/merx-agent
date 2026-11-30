import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { merxAmount, merxRequirement, merxUsdPrice, resetMerxPrice } from "./merx-pay.ts";

const TOKEN = "0x944df824e87964fb3e46e245c626147d15404ac7";
const PAY_TO = "0x867f76205283c7445F77a0d6Ee24eDF0F323aF04";

/** A v4 pool where 1 ETH buys `merxPerEth` MERX and a v3 pool where ETH costs `ethUsd`. */
function pools(state: { merxPerEth: number; ethUsd: number }) {
  return {
    async readContract(args: { functionName: string }) {
      if (args.functionName === "extsload") {
        const sqrt = BigInt(Math.round(Math.sqrt(state.merxPerEth) * 2 ** 48)) * BigInt(2) ** BigInt(48);
        return `0x${sqrt.toString(16).padStart(64, "0")}`;
      }
      if (args.functionName === "observe") {
        const tick = Math.log(state.ethUsd / 1e12) / Math.log(1.0001);
        return [[BigInt(0), BigInt(Math.round(tick * 1800))], []];
      }
      throw new Error(args.functionName);
    },
  };
}

describe("paying for Merx skills in MERX", () => {
  beforeEach(() => {
    resetMerxPrice();
    process.env.MERX_STEALTH_SECRET = `0x${"5a".repeat(32)}`;
  });

  it("prices MERX from the two pools and applies the 10% discount", async () => {
    // 1 ETH = 50,000,000 MERX and 1 ETH = 1,600 USDG, so 1 MERX = 0.000032 USDG.
    const usd = await merxUsdPrice(pools({ merxPerEth: 50_000_000, ethUsd: 1_600 }) as never, 0);
    assert.ok(Math.abs(usd! - 0.000032) / 0.000032 < 1e-6);
    // 0.01 USDG less 10% is 0.009 USDG, which is 281.25 MERX.
    assert.equal(merxAmount("0.01", 0.000032), BigInt("281250000000000000000"));
  });

  it("uses the lower of the current price and the recent median, so pushing the price up does not make calls cheaper", async () => {
    const state = { merxPerEth: 50_000_000, ethUsd: 1_600 };
    const client = pools(state) as never;
    for (let i = 0; i < 5; i++) await merxUsdPrice(client, i * 60_000);
    state.merxPerEth = 10_000_000; // MERX pumped 5x for a moment
    const usd = await merxUsdPrice(client, 6 * 60_000);
    assert.ok(Math.abs(usd! - 0.000032) / 0.000032 < 1e-6, `used ${usd}`);
    state.merxPerEth = 100_000_000; // MERX halves
    const lower = await merxUsdPrice(client, 7 * 60_000);
    assert.ok(Math.abs(lower! - 0.000016) / 0.000016 < 1e-6, "a fall in price is used at once");
  });

  it("honours its own quote on the paid retry, and never a forged, changed or expired one", async () => {
    const client = pools({ merxPerEth: 50_000_000, ethUsd: 1_600 }) as never;
    const base = { skill: "warden/injection-scan", usdg: "0.002", payTo: PAY_TO as `0x${string}`, token: TOKEN as `0x${string}`, network: "eip155:4663", client };
    const first = (await merxRequirement(base, 1_000_000))!;
    assert.equal(first.extra?.assetTransferMethod, "permit2");
    const echo = (extra: unknown) => ({ accepted: { extra } });

    resetMerxPrice();
    const moved = pools({ merxPerEth: 25_000_000, ethUsd: 1_600 }) as never;
    const retry = (await merxRequirement({ ...base, client: moved, payload: echo(first.extra) }, 1_060_000))!;
    assert.equal(retry.amount, first.amount, "the quoted amount stands even though the price moved");

    const forged = { merxQuote: { ...(first.extra!.merxQuote as object), amount: "1" } };
    assert.notEqual((await merxRequirement({ ...base, client: moved, payload: echo(forged) }, 1_060_000))!.amount, "1");
    const otherSkill = (await merxRequirement({ ...base, skill: "herald/x-pulse", client: moved, payload: echo(first.extra) }, 1_060_000))!;
    assert.notEqual(otherSkill.amount, first.amount);
    const late = (await merxRequirement({ ...base, client: moved, payload: echo(first.extra) }, 1_000_000 + 700_000))!;
    assert.notEqual(late.amount, first.amount, "an expired quote is replaced at the current price");
  });

  it("stays off without the server secret that signs quotes", async () => {
    delete process.env.MERX_STEALTH_SECRET;
    const r = await merxRequirement({ skill: "x", usdg: "0.01", payTo: PAY_TO as `0x${string}`, token: TOKEN as `0x${string}`, network: "eip155:4663", client: pools({ merxPerEth: 1, ethUsd: 1 }) as never });
    assert.equal(r, null);
  });
});
