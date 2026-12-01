import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createPaymentPayload } from "../src/eip3009.ts";
import { decodeHeader, encodeHeader } from "../src/encoding.ts";
import { verifyExactPayment, type Facilitator } from "../src/facilitator.ts";
import { ROBINHOOD } from "../src/networks.ts";
import { usdgBalance } from "../src/self-funding.ts";
import { buildRequirements, handlePaidRequest, type PaidSkill } from "../src/server.ts";
import type { PaymentPayload, PaymentRequirements, SettleResponse } from "../src/types.ts";
import { fakeClient, newChain, spend, type FakeChainState } from "./fakes.ts";

const USDG = (n: number) => BigInt(Math.round(n * 1e6));

/** A facilitator over a fake chain that really moves balances, and records what it settled. */
function ledger(chain: FakeChainState, opts: { failSettle?: (r: PaymentRequirements) => boolean } = {}) {
  const settled: PaymentRequirements[] = [];
  let n = 0;
  const facilitator: Facilitator = {
    verify: (p, r) => verifyExactPayment(p, r, { client: fakeClient(chain) as never, simulateFrom: r.payTo as never }),
    settle: async (p, r): Promise<SettleResponse> => {
      if (opts.failSettle?.(r)) return { success: false, errorReason: "relayer_down", transaction: "", network: r.network };
      const v = await verifyExactPayment(p, r, { client: fakeClient(chain) as never, simulateFrom: r.payTo as never });
      if (!v.isValid) return { success: false, errorReason: v.invalidReason, transaction: "", network: r.network };
      const a = (p as PaymentPayload).payload.authorization;
      const hash = `0x${(++n).toString(16).padStart(64, "0")}` as const;
      spend(chain, p as PaymentPayload, hash);
      const from = a.from.toLowerCase();
      const to = a.to.toLowerCase();
      chain.balances.set(from, (chain.balances.get(from) ?? BigInt(0)) - BigInt(a.value));
      chain.balances.set(to, (chain.balances.get(to) ?? BigInt(0)) + BigInt(a.value));
      settled.push(r);
      return { success: true, transaction: hash, network: r.network, payer: a.from };
    },
  };
  return { facilitator, settled };
}

function setup(opts: { handler?: (agentBalance: () => bigint, chain: FakeChainState) => Promise<unknown>; failSettle?: (r: PaymentRequirements) => boolean; payTo?: `0x${string}` } = {}) {
  const chain = newChain();
  const agent = privateKeyToAccount(generatePrivateKey());
  const buyer = privateKeyToAccount(generatePrivateKey());
  chain.balances.set(buyer.address.toLowerCase(), USDG(1));
  const { facilitator, settled } = ledger(chain, { failSettle: opts.failSettle });
  const balanceOf = () => chain.balances.get(agent.address.toLowerCase()) ?? BigInt(0);
  let ran = 0;
  const skill: PaidSkill<{ text: string }, { ok: true; balanceSeen: string }> = {
    price: "0.01",
    payTo: opts.payTo ?? agent.address,
    network: ROBINHOOD,
    resource: { url: "https://agent.test/v1/check", description: "a self-funding agent" },
    facilitator,
    validate: (i) => (i && typeof (i as { text?: unknown }).text === "string" ? { ok: true, value: i as { text: string } } : { ok: false, error: "text" }),
    handler: async () => {
      ran++;
      if (opts.handler) return opts.handler(balanceOf, chain) as never;
      return { ok: true, balanceSeen: balanceOf().toString() };
    },
    alternatives: () => [{ ...buildRequirements({ price: "1", payTo: agent.address, network: ROBINHOOD }), asset: "0x944df824e87964fb3e46e245c626147d15404ac7" }],
    selfFunding: { signer: agent, balance: usdgBalance(fakeClient(chain) as never, agent.address, ROBINHOOD) },
  };
  const call = async () => {
    const quote = await handlePaidRequest(new Request("https://agent.test/v1/check", { method: "POST", body: JSON.stringify({ text: "hi" }) }), skill);
    const req = decodeHeader<{ accepts: PaymentRequirements[] }>(quote.headers.get("PAYMENT-REQUIRED")!).accepts;
    const payload = await createPaymentPayload(buyer, req[0]);
    const res = await handlePaidRequest(new Request("https://agent.test/v1/check", { method: "POST", headers: { "PAYMENT-SIGNATURE": encodeHeader(payload) }, body: JSON.stringify({ text: "hi" }) }), skill);
    return { quote: req, res, body: await res.json() };
  };
  return { chain, agent, buyer, settled, skill, call, ran: () => ran, balanceOf, buyerBalance: () => chain.balances.get(buyer.address.toLowerCase()) ?? BigInt(0) };
}

describe("self-funding agents", () => {
  it("settles the buyer's payment before running, so a new agent with no balance can pay for what it uses", async () => {
    const s = setup();
    assert.equal(s.balanceOf(), BigInt(0));
    const { quote, res, body } = await s.call();
    assert.equal(quote.length, 1, "USDG only: alternatives are not offered");
    assert.equal(res.status, 200);
    assert.equal(body.balanceSeen, USDG(0.01).toString(), "the money was in the agent's wallet when the handler ran");
    assert.ok(res.headers.get("PAYMENT-RESPONSE"));
    assert.equal(s.buyerBalance(), USDG(0.99));
  });

  it("refunds the buyer in full from the agent's wallet when the call fails, naming the sale it returns", async () => {
    const s = setup({ handler: async () => Promise.reject(new Error("skill down")) });
    const { res, body } = await s.call();
    assert.equal(res.status, 500);
    assert.equal(body.refund.amount, "0.01");
    assert.match(body.detail, /so 0\.01 USDG was refunded to you/);
    assert.equal(s.buyerBalance(), USDG(1), "the buyer has everything back");
    assert.equal(s.balanceOf(), BigInt(0));
    const [sale, refund] = s.settled;
    assert.equal(refund.payTo.toLowerCase(), s.buyer.address.toLowerCase());
    assert.equal((refund.extra as { refundOf: string }).refundOf, decodeHeader<SettleResponse>(res.headers.get("PAYMENT-RESPONSE")!).transaction);
    assert.equal(sale.payTo.toLowerCase(), s.agent.address.toLowerCase());
  });

  it("refunds what is left when a new agent already spent part of the payment, and says so", async () => {
    const s = setup({
      handler: async (_b, chain) => {
        // The agent paid 0.004 USDG for a skill, then the next step failed.
        const a = s.agent.address.toLowerCase();
        chain.balances.set(a, (chain.balances.get(a) ?? BigInt(0)) - USDG(0.004));
        throw new Error("next step failed");
      },
    });
    const { body } = await s.call();
    assert.equal(body.refund.amount, "0.006");
    assert.match(body.refund.note, /Only 0\.006 of 0\.01 USDG was left/);
    assert.equal(s.buyerBalance(), USDG(0.996));
  });

  it("charges nothing and runs nothing when the sale cannot settle", async () => {
    const s = setup({ failSettle: () => true });
    const { res } = await s.call();
    assert.equal(res.status, 402);
    assert.equal(s.ran(), 0);
    assert.equal(s.buyerBalance(), USDG(1));
  });

  it("reports a failed refund with the sale to claim it with", async () => {
    const s = setup({ handler: async () => Promise.reject(new Error("down")), failSettle: (r) => !!(r.extra as { refundOf?: string })?.refundOf });
    const { res, body } = await s.call();
    assert.equal(res.status, 500);
    assert.equal(body.refund.amount, "0");
    assert.match(body.detail, /the refund failed: The refund could not be settled \(relayer_down\)\. Contact the seller with transaction 0x0+1\./);
  });

  it("refuses to run when the agent would be paid anywhere but its own wallet", async () => {
    const s = setup({ payTo: privateKeyToAccount(generatePrivateKey()).address });
    const res = await handlePaidRequest(new Request("https://agent.test/v1/check", { method: "POST", body: JSON.stringify({ text: "hi" }) }), s.skill);
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error, "seller_misconfigured");
  });
});
