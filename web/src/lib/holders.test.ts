import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { privateKeyToAccount } from "viem/accounts";
import { DailyCounter, merxHeld, verifyHolderPass, type BalanceReader } from "./holders.ts";
import { aiAllowance, compactTokens, holderPassMessage, hostedFeeUnits, sellerTier, utcDay } from "./merx-terms.ts";

const wallet = privateKeyToAccount(`0x${"42".repeat(32)}`);
const TOKEN = "0x00000000000000000000000000000000000000aa";
const reader = (whole: bigint, decimals = 18): BalanceReader => async () => ({ balance: whole * BigInt(10) ** BigInt(decimals), decimals });

describe("MERX terms", () => {
  it("gives 3 free AI calls a day per 500K held, up to 30", () => {
    assert.equal(aiAllowance(0), 0);
    assert.equal(aiAllowance(499_999), 0);
    assert.equal(aiAllowance(500_000), 3);
    assert.equal(aiAllowance(1_200_000), 6);
    assert.equal(aiAllowance(5_000_000), 30);
    assert.equal(aiAllowance(900_000_000), 30);
  });

  it("puts sellers on tiers by what their wallet holds", () => {
    assert.equal(sellerTier(0).id, "none");
    assert.equal(sellerTier(999_999).hostedPerDay, 2_000);
    assert.equal(sellerTier(1_000_000).id, "holder");
    assert.equal(sellerTier(1_000_000).hostedPerDay, 5_000);
    assert.equal(sellerTier(5_000_000).id, "pro");
    assert.equal(sellerTier(5_000_000).hostedPerDay, 20_000);
  });

  it("takes the skills cost from each hosted sale, less the seller's tier discount", () => {
    assert.equal(hostedFeeUnits(0.009, sellerTier(0)), BigInt(9_000));
    assert.equal(hostedFeeUnits(0.009, sellerTier(1_000_000)), BigInt(8_100));
    assert.equal(hostedFeeUnits(0.009, sellerTier(5_000_000)), BigInt(6_750));
    assert.equal(hostedFeeUnits(0, sellerTier(0)), BigInt(0));
  });

  it("writes token amounts compactly", () => {
    assert.equal(compactTokens(500_000), "500K");
    assert.equal(compactTokens(5_000_000), "5M");
    assert.equal(compactTokens(2_500_000), "2.5M");
  });
});

describe("holder balances", () => {
  afterEach(() => delete process.env.NEXT_PUBLIC_MERX_TOKEN_ADDRESS);

  it("reads nothing before the token address is set", async () => {
    assert.equal(await merxHeld(wallet.address, reader(BigInt(99_000_000))), 0);
  });

  it("reads whole tokens once the address is set, and caches them for a minute", async () => {
    process.env.NEXT_PUBLIC_MERX_TOKEN_ADDRESS = TOKEN;
    const holder = privateKeyToAccount(`0x${"43".repeat(32)}`).address;
    assert.equal(await merxHeld(holder, reader(BigInt(12_345_678)), 1_000), 12_345_678);
    assert.equal(await merxHeld(holder, reader(BigInt(1)), 30_000), 12_345_678);
    assert.equal(await merxHeld(holder, reader(BigInt(1)), 70_000), 1);
  });
});

describe("holder pass", () => {
  const passFor = async (day: string, address = wallet.address, signer = wallet) =>
    Buffer.from(JSON.stringify({ address, day, signature: await signer.signMessage({ message: holderPassMessage(address, day) }) })).toString("base64");

  it("proves the wallet for today only", async () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    assert.equal(await verifyHolderPass(await passFor(utcDay(now)), now), wallet.address);
    assert.equal(await verifyHolderPass(await passFor("2026-11-28"), now), null);
  });

  it("rejects a pass signed by another wallet, and garbage", async () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    const other = privateKeyToAccount(`0x${"44".repeat(32)}`);
    assert.equal(await verifyHolderPass(await passFor(utcDay(now), wallet.address, other), now), null);
    assert.equal(await verifyHolderPass("not-base64-json", now), null);
    assert.equal(await verifyHolderPass(null, now), null);
  });
});

describe("daily counter", () => {
  it("counts against a per-key limit and resets each UTC day", () => {
    let now = Date.parse("2026-11-29T10:00:00Z");
    const c = new DailyCounter(() => now);
    assert.equal(c.take("a", 2), 1);
    assert.equal(c.take("a", 2), 0);
    assert.equal(c.take("a", 2), null);
    assert.equal(c.take("a", 3), 0);
    c.refund("a");
    assert.equal(c.remaining("a", 3), 1);
    now = Date.parse("2026-11-30T00:00:01Z");
    assert.equal(c.remaining("a", 2), 2);
  });
});
