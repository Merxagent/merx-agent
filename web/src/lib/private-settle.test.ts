import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { privateQuote, stealthExtra } from "../../sdk/src/private.ts";
import { checkStealthAddress, parseStealthMetaAddress, spendingPublicKey, stealthKeysFromSignature, stealthMetaAddress, STEALTH_KEY_MESSAGE } from "../../sdk/src/stealth.ts";
import type { PaymentPayload, PaymentRequirements } from "../../sdk/src/types.ts";
import { TrialLimiter } from "./live/trial.ts";
import { findAnnouncement, listAnnouncements } from "./private-sales.ts";
import { settlePrivatePayout, stealthFromExtra, type PrivateSettleDeps } from "./private-settle.ts";
import { resetMemoryStore } from "./store.ts";

const keys = stealthKeysFromSignature(await privateKeyToAccount(generatePrivateKey()).signMessage({ message: STEALTH_KEY_MESSAGE }));
const meta = parseStealthMetaAddress(stealthMetaAddress(keys))!;
const SECRET = `0x${"7e".repeat(32)}` as const;
const BUYER = "0x00000000000000000000000000000000000000b1";

function sale() {
  const quote = privateQuote(meta, SECRET);
  const requirements: PaymentRequirements = {
    scheme: "exact",
    network: "eip155:4663",
    amount: "20000",
    asset: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168",
    payTo: quote.stealthAddress,
    maxTimeoutSeconds: 120,
    extra: { stealth: stealthExtra(quote) },
  };
  const payload = { x402Version: 2, accepted: requirements, payload: { signature: "0x", authorization: { from: BUYER } } } as unknown as PaymentPayload;
  return { quote, requirements, payload };
}

function deps(over: Partial<PrivateSettleDeps> = {}) {
  const calls = { settle: 0 };
  const d: PrivateSettleDeps = {
    isFresh: async () => true,
    verify: async () => ({ isValid: true }),
    settle: async (_p, r) => {
      calls.settle++;
      return { success: true, transaction: `0x${String(calls.settle).padStart(64, "0")}`, network: r.network };
    },
    limiter: new TrialLimiter(5, 100),
    decimals: 6,
    ...over,
  };
  return { d, calls };
}

describe("private payouts for sellers on their own servers", () => {
  beforeEach(() => resetMemoryStore());

  it("settles and announces, so the seller finds the sale with their keys", async () => {
    const { quote, requirements, payload } = sale();
    const { d } = deps();
    const r = await settlePrivatePayout(payload, requirements, d);
    assert.equal(r.success, true);
    const stored = await findAnnouncement(quote.stealthAddress);
    assert.equal(stored?.transaction, r.transaction);
    assert.equal(stored?.amount, "0.02");
    assert.equal(checkStealthAddress(stored!, keys.viewingKey, spendingPublicKey(keys)), true);
  });

  it("pays each one-time address once", async () => {
    const { requirements, payload } = sale();
    const { d, calls } = deps();
    await settlePrivatePayout(payload, requirements, d);
    const again = await settlePrivatePayout(payload, requirements, d);
    assert.equal(again.errorReason, "address_already_paid");
    assert.equal(calls.settle, 1);
  });

  it("refuses wallets that are not fresh one-time addresses, and malformed announcements", async () => {
    const { requirements, payload } = sale();
    assert.equal((await settlePrivatePayout(payload, requirements, deps({ isFresh: async () => false }).d)).errorReason, "payee_not_one_time_address");
    const bad = { ...requirements, extra: { stealth: { ephemeralPublicKey: "0x02" + "00".repeat(32), viewTag: 1 } } };
    assert.equal((await settlePrivatePayout(payload, bad, deps().d)).errorReason, "invalid_stealth_announcement");
    assert.equal(stealthFromExtra({ stealth: { ephemeralPublicKey: requirements.extra!.stealth && (requirements.extra!.stealth as { ephemeralPublicKey: string }).ephemeralPublicKey, viewTag: 256 } }), null);
    assert.equal(await listAnnouncements().then((a) => a.length), 0, "nothing is announced for a refused payment");
  });

  it("writes nothing when the payment does not verify, and gives the cap back when settlement fails", async () => {
    const { quote, requirements, payload } = sale();
    const invalid = await settlePrivatePayout(payload, requirements, deps({ verify: async () => ({ isValid: false, invalidReason: "insufficient_funds" }) }).d);
    assert.equal(invalid.errorReason, "insufficient_funds");
    assert.equal(await findAnnouncement(quote.stealthAddress), null);

    const limiter = new TrialLimiter(1, 100);
    const failing = deps({ limiter, settle: async (_p, r) => ({ success: false, errorReason: "invalid_transaction_state", transaction: "", network: r.network }) }).d;
    assert.equal((await settlePrivatePayout(payload, requirements, failing)).success, false);
    assert.equal(limiter.remaining(BUYER.toLowerCase()), 1);
  });

  it("caps private payouts per buyer", async () => {
    const { d } = deps({ limiter: new TrialLimiter(1, 100) });
    const first = sale();
    const second = sale();
    assert.equal((await settlePrivatePayout(first.payload, first.requirements, d)).success, true);
    assert.equal((await settlePrivatePayout(second.payload, second.requirements, d)).errorReason, "private_settlement_limit");
  });

  it("refuses an announcement that disagrees with the one already stored for the address", async () => {
    const { quote, requirements, payload } = sale();
    const other = privateQuote(meta, SECRET);
    const forged = { ...requirements, extra: { stealth: { ...stealthExtra(other) } } };
    // The first attempt stores the address with the forged key, then fails to settle.
    await settlePrivatePayout(payload, forged, deps({ settle: async (_p, r) => ({ success: false, errorReason: "x", transaction: "", network: r.network }) }).d);
    assert.equal((await settlePrivatePayout(payload, requirements, deps().d)).errorReason, "invalid_stealth_announcement");
    assert.notEqual(quote.ephemeralPublicKey, other.ephemeralPublicKey);
  });
});
