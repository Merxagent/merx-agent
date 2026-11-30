import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { decodeHeader, encodeHeader } from "../src/encoding.ts";
import type { Facilitator } from "../src/facilitator.ts";
import { ROBINHOOD } from "../src/networks.ts";
import { createPermit2Payload, MERX_TOKEN, permit2Domain, recoverPermit2Payer, verifyPermit2Payment, X402_PERMIT2_PROXY } from "../src/permit2.ts";
import { handlePaidRequest, type PaidSkill } from "../src/server.ts";
import { Merx } from "../src/client.ts";
import type { PaymentRequired, PaymentRequirements } from "../src/types.ts";

const PAY_TO = "0x867f76205283c7445F77a0d6Ee24eDF0F323aF04";
const REQ: PaymentRequirements = { scheme: "exact", network: "eip155:4663", amount: "55000000000000000000", asset: MERX_TOKEN, payTo: PAY_TO, maxTimeoutSeconds: 600, extra: { assetTransferMethod: "permit2" } };

// The typed data was also checked against Robinhood Chain on 2026-11-30: Permit2's DOMAIN_SEPARATOR() matches
// permit2Domain(4663), and a mainnet simulation of the x402 proxy's settle with a payload from createPermit2Payload
// succeeded, then reverted once the recipient was changed.

function chain(over: { balance?: bigint; allowance?: bigint; usedBit?: boolean; reverts?: boolean } = {}) {
  return {
    async readContract(args: { functionName: string }) {
      if (args.functionName === "balanceOf") return over.balance ?? BigInt(10) ** BigInt(21);
      if (args.functionName === "allowance") return over.allowance ?? BigInt(10) ** BigInt(30);
      if (args.functionName === "nonceBitmap") return over.usedBit ? (BigInt(1) << BigInt(256)) - BigInt(1) : BigInt(0);
      throw new Error(args.functionName);
    },
    async simulateContract() {
      if (over.reverts) throw new Error("reverted");
      return { request: {} };
    },
  };
}

describe("Permit2 payments", () => {
  it("signs a witness transfer the payer can be recovered from, spent by the x402 proxy", async () => {
    const buyer = privateKeyToAccount(generatePrivateKey());
    const p = await createPermit2Payload(buyer, REQ);
    assert.equal(p.payload.permit2Authorization.spender, X402_PERMIT2_PROXY);
    assert.equal(p.payload.permit2Authorization.witness.to, PAY_TO);
    assert.equal(await recoverPermit2Payer(p, 4663), buyer.address);
    assert.deepEqual(permit2Domain(4663), { name: "Permit2", chainId: 4663, verifyingContract: "0x000000000022D473030F116dDEE9F6B43aC78BA3" });
  });

  it("verifies a good payment and refuses tampering, missing approval, low balance and reused nonces", async () => {
    const buyer = privateKeyToAccount(generatePrivateKey());
    const p = await createPermit2Payload(buyer, REQ);
    const opts = (c = chain()) => ({ client: c as never, simulateFrom: PAY_TO as Hex });
    assert.deepEqual(await verifyPermit2Payment(p, REQ, opts()), { isValid: true, payer: buyer.address });

    const redirected = structuredClone(p);
    redirected.payload.permit2Authorization.witness.to = "0x0000000000000000000000000000000000000bad";
    assert.equal((await verifyPermit2Payment(redirected, REQ, opts())).invalidReason, "invalid_exact_evm_payload_recipient_mismatch");
    const cheaper = structuredClone(p);
    cheaper.payload.permit2Authorization.permitted.amount = "1";
    assert.equal((await verifyPermit2Payment(cheaper, REQ, opts())).invalidReason, "invalid_exact_evm_payload_authorization_value_mismatch");
    const otherSpender = structuredClone(p);
    otherSpender.payload.permit2Authorization.spender = buyer.address;
    assert.equal((await verifyPermit2Payment(otherSpender, REQ, opts())).invalidReason, "invalid_permit2_spender");

    assert.equal((await verifyPermit2Payment(p, REQ, opts(chain({ allowance: BigInt(0) })))).invalidReason, "permit2_allowance_required");
    assert.equal((await verifyPermit2Payment(p, REQ, opts(chain({ balance: BigInt(1) })))).invalidReason, "insufficient_funds");
    assert.equal((await verifyPermit2Payment(p, REQ, opts(chain({ usedBit: true })))).invalidReason, "invalid_transaction_state");
    assert.equal((await verifyPermit2Payment(p, REQ, opts(chain({ reverts: true })))).invalidReason, "invalid_transaction_state");
  });
});

describe("several ways to pay", () => {
  it("offers USDG first, then the alternatives, and verifies the paid retry against the option the buyer chose", async () => {
    const seen: PaymentRequirements[] = [];
    const facilitator: Facilitator = {
      async verify(_p, r) {
        seen.push(r);
        return { isValid: true };
      },
      async settle(_p, r) {
        return { success: true, transaction: "0xabc", network: r.network };
      },
    };
    const skill: PaidSkill<{ text: string }, { ok: true }> = {
      price: "0.002",
      payTo: PAY_TO,
      network: ROBINHOOD,
      resource: { url: "https://merx.test/skill" },
      facilitator,
      validate: (i) => ({ ok: true, value: i as { text: string } }),
      handler: async () => ({ ok: true }),
      alternatives: async () => [REQ],
    };
    const post = (headers: Record<string, string> = {}) => new Request("https://merx.test/skill", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ text: "hi" }) });

    const quote = decodeHeader<PaymentRequired>((await handlePaidRequest(post(), skill)).headers.get("PAYMENT-REQUIRED")!);
    assert.deepEqual(quote.accepts.map((a) => a.asset), [ROBINHOOD.usdg.address, MERX_TOKEN]);

    const buyer = privateKeyToAccount(generatePrivateKey());
    const payload = await createPermit2Payload(buyer, quote.accepts[1]);
    const paid = await handlePaidRequest(post({ "PAYMENT-SIGNATURE": encodeHeader(payload) }), skill);
    assert.equal(paid.status, 200);
    assert.equal(seen[0].asset, MERX_TOKEN);

    // An alternative that cannot be priced leaves the USDG price standing.
    const broken = { ...skill, alternatives: async () => Promise.reject(new Error("pool down")) };
    const q2 = decodeHeader<PaymentRequired>((await handlePaidRequest(post(), broken)).headers.get("PAYMENT-REQUIRED")!);
    assert.equal(q2.accepts.length, 1);
  });
});

describe("buying in another token", () => {
  function market() {
    const facilitator: Facilitator = {
      verify: (p, r) => verifyPermit2Payment(p, r, { client: chain() as never, simulateFrom: PAY_TO as Hex }),
      async settle(_p, r) {
        return { success: true, transaction: `0x${"cd".repeat(32)}`, network: r.network, amount: r.amount };
      },
    };
    const skill: PaidSkill<{ text: string }, { verdict: string }> = {
      price: "0.002",
      payTo: PAY_TO,
      network: ROBINHOOD,
      resource: { url: "https://merx.test/api/x402/warden/injection-scan" },
      facilitator,
      validate: (i) => ({ ok: true, value: i as { text: string } }),
      handler: async () => ({ verdict: "clean" }),
      alternatives: async () => [REQ],
    };
    const catalog = { skills: [{ id: "warden/injection-scan", name: "Scan", summary: "", category: "Security", agent: "warden", live: true, price: { amount: "0.002", token: "USDG", unit: "call" }, endpoint: skill.resource.url, network: "eip155:4663", input: {}, output: { verdict: "string" } }] };
    return (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith("/api/v1/skills") ? new Response(JSON.stringify(catalog)) : handlePaidRequest(new Request(String(input), init), skill)) as typeof fetch;
  }

  it("pays with payWith through Permit2, and refuses a price above maxAmount before signing", async () => {
    const merx = new Merx({ signer: privateKeyToAccount(generatePrivateKey()), fetch: market(), baseUrl: "https://merx.test" });
    const r = await merx.call<{ verdict: string }>("warden/injection-scan", { text: "hi" }, { payWith: { token: MERX_TOKEN, maxAmount: REQ.amount } });
    assert.deepEqual([r.output.verdict, r.paid], ["clean", REQ.amount]);
    await assert.rejects(merx.call("warden/injection-scan", { text: "hi" }, { payWith: { token: MERX_TOKEN, maxAmount: "1" } }), (e: { code?: string }) => e.code === "policy_blocked");
    await assert.rejects(
      merx.call("warden/injection-scan", { text: "hi" }, { payWith: { token: "0x0000000000000000000000000000000000000001", maxAmount: REQ.amount } }),
      (e: { code?: string }) => e.code === "no_supported_payment",
    );
  });
});
