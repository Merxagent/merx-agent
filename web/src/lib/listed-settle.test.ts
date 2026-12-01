import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { encodeAbiParameters, encodeEventTopics, erc20Abi, type Address, type Hex } from "viem";
import { REFUND_WINDOW_SECONDS, settleListed, type ListedSettleDeps } from "./listed-settle.ts";
import type { PaymentRequirements } from "../../sdk/src/types.ts";

const USDG = "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" as Address;
const AGENT = "0x1111111111111111111111111111111111111111" as Address;
const BUYER = "0x2222222222222222222222222222222222222222" as Address;
const STRANGER = "0x3333333333333333333333333333333333333333" as Address;
const SALE = `0x${"ab".repeat(32)}` as Hex;
const NOW = 1_800_000_000_000;

const transfer = (from: Address, to: Address, value: bigint, token: Address = USDG) => ({
  address: token,
  topics: encodeEventTopics({ abi: erc20Abi, eventName: "Transfer", args: { from, to } }) as Hex[],
  data: encodeAbiParameters([{ type: "uint256" }], [value]),
});
const req = (payTo: Address, amount: string, refundOf?: Hex): PaymentRequirements => ({
  scheme: "exact",
  network: "eip155:4663",
  amount,
  asset: USDG,
  payTo,
  maxTimeoutSeconds: 300,
  extra: refundOf ? { refundOf } : {},
});
const payload = (from: Address) => ({ x402Version: 2, accepted: {}, payload: { signature: "0x", authorization: { from, to: "", value: "", validAfter: "", validBefore: "", nonce: "" } } }) as never;

function deps(over: Partial<ListedSettleDeps> & { logs?: ReturnType<typeof transfer>[]; saleAge?: number; settleOk?: boolean; limit?: number } = {}) {
  const claimed = new Set<string>();
  const used = new Map<string, number>();
  const settled: PaymentRequirements[] = [];
  const d: ListedSettleDeps = {
    usdg: USDG,
    listedPayees: async () => new Set([AGENT.toLowerCase()]),
    receipt: async () => ({ status: "success", blockNumber: BigInt(10), logs: over.logs ?? [transfer(BUYER, AGENT, BigInt(10_000))] }),
    blockTime: async () => NOW / 1000 - (over.saleAge ?? 60),
    now: () => NOW,
    claimRefund: async (s) => (claimed.has(s) ? false : (claimed.add(s), true)),
    releaseRefund: async (s) => void claimed.delete(s),
    take: (p) => {
      const n = (used.get(p) ?? 0) + 1;
      if (n > (over.limit ?? 10)) return false;
      used.set(p, n);
      return true;
    },
    refundTake: (p) => void used.set(p, (used.get(p) ?? 1) - 1),
    hasRoom: async () => true,
    verify: async () => ({ isValid: true }),
    settle: async (_p, r) => (over.settleOk === false ? { success: false, errorReason: "reverted", transaction: "", network: r.network } : (settled.push(r), { success: true, transaction: `0x${"cd".repeat(32)}`, network: r.network })),
    ...over,
  };
  return { d, claimed, used, settled };
}

describe("gasless settlement for listed agents", () => {
  it("settles a sale to a listed agent, and leaves anyone else to the other rules", async () => {
    const { d, settled } = deps();
    assert.equal((await settleListed(payload(BUYER), req(AGENT, "10000"), d))?.success, true);
    assert.equal(settled.length, 1);
    assert.equal(await settleListed(payload(BUYER), req(STRANGER, "10000"), d), null);
  });

  it("caps each wallet per day, and gives back the allowance when a settlement fails", async () => {
    const { d } = deps({ limit: 1 });
    assert.equal((await settleListed(payload(BUYER), req(AGENT, "10000"), d))?.success, true);
    assert.equal((await settleListed(payload(BUYER), req(AGENT, "10000"), d))?.errorReason, "daily_limit");
    const failing = deps({ limit: 1, settleOk: false });
    await settleListed(payload(BUYER), req(AGENT, "10000"), failing.d);
    assert.equal(failing.used.get(AGENT.toLowerCase()), 0, "a failed settlement does not use up the day");
  });

  it("refunds a recent sale once, back to the buyer who paid it, for no more than was paid", async () => {
    const { d, settled } = deps();
    const ok = await settleListed(payload(AGENT), req(BUYER, "10000", SALE), d);
    assert.equal(ok?.success, true);
    assert.equal(settled[0].payTo, BUYER);
    assert.equal((await settleListed(payload(AGENT), req(BUYER, "10000", SALE), d))?.errorReason, "already_refunded");
    assert.equal((await settleListed(payload(AGENT), req(BUYER, "10001", `0x${"ef".repeat(32)}`), deps().d))?.errorReason, "refund_exceeds_sale");
  });

  it("refuses refunds from unlisted wallets, to anyone who did not pay, of old sales, or of other tokens", async () => {
    assert.equal((await settleListed(payload(STRANGER), req(BUYER, "10000", SALE), deps().d))?.errorReason, "refunder_not_listed");
    assert.equal((await settleListed(payload(AGENT), req(STRANGER, "10000", SALE), deps().d))?.errorReason, "sale_does_not_match_refund");
    assert.equal((await settleListed(payload(AGENT), req(BUYER, "10000", SALE), deps({ saleAge: REFUND_WINDOW_SECONDS + 5 }).d))?.errorReason, "sale_too_old_to_refund");
    const otherToken = deps({ logs: [transfer(BUYER, AGENT, BigInt(10_000), "0x944df824e87964fb3e46e245c626147d15404ac7")] });
    assert.equal((await settleListed(payload(AGENT), req(BUYER, "10000", SALE), otherToken.d))?.errorReason, "sale_does_not_match_refund");
    const missing = deps({ receipt: async () => null });
    assert.equal((await settleListed(payload(AGENT), req(BUYER, "10000", SALE), missing.d))?.errorReason, "sale_not_found");
  });

  it("keeps the relayer's gas for Merx's own sales when it runs low, but still sends refunds of past sales", async () => {
    const low = deps({ hasRoom: async () => false });
    assert.equal((await settleListed(payload(BUYER), req(AGENT, "10000"), low.d))?.errorReason, "relayer_reserved");
    assert.equal(low.settled.length, 0);
    assert.equal((await settleListed(payload(AGENT), req(BUYER, "10000", SALE), low.d))?.success, true);
  });

  it("frees the claim when a refund does not settle, so it can be tried again", async () => {
    const failing = deps({ settleOk: false });
    assert.equal((await settleListed(payload(AGENT), req(BUYER, "10000", SALE), failing.d))?.success, false);
    assert.equal(failing.claimed.has(SALE), false);
    const invalid = deps({ verify: async () => ({ isValid: false, invalidReason: "invalid_exact_evm_payload_signature" }) });
    assert.equal((await settleListed(payload(AGENT), req(BUYER, "10000", SALE), invalid.d))?.errorReason, "invalid_exact_evm_payload_signature");
    assert.equal(invalid.claimed.has(SALE), false);
  });
});
