import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { Merx, MerxError } from "../src/client.ts";
import { createPaymentPayload } from "../src/eip3009.ts";
import { decodeHeader, encodeHeader } from "../src/encoding.ts";
import { MerxFacilitator, verifyExactPayment, type Facilitator } from "../src/facilitator.ts";
import { ROBINHOOD } from "../src/networks.ts";
import { buildRequirements, handlePaidRequest, type PaidSkill } from "../src/server.ts";
import type { Address, PaymentPayload, PaymentRequired, SettleResponse } from "../src/types.ts";
import { fakeClient, HASH_A, HASH_B, newChain, ScriptedProvider, spend, type FakeChainState } from "./fakes.ts";

const PAY_TO: Address = "0x1111111111111111111111111111111111111111";
const requirements = buildRequirements({ price: "0.002", payTo: PAY_TO, network: ROBINHOOD });

async function signedPayload(over: { amount?: string; payTo?: Address; now?: number } = {}) {
  const account = privateKeyToAccount(generatePrivateKey());
  const req = { ...requirements, ...(over.amount ? { amount: over.amount } : {}), ...(over.payTo ? { payTo: over.payTo } : {}) };
  const payload = await createPaymentPayload(account, req, { now: over.now });
  return { account, payload };
}

function fundedChain(payload: PaymentPayload, balance = BigInt(1_000_000)) {
  const chain = newChain();
  chain.balances.set(payload.payload.authorization.from.toLowerCase(), balance);
  return chain;
}

const verifyWith = (chain: FakeChainState, payload: unknown, now?: () => number) =>
  verifyExactPayment(payload, requirements, { client: fakeClient(chain) as never, simulateFrom: PAY_TO, now });

describe("verifyExactPayment", () => {
  it("accepts a correct, funded, unused authorization", async () => {
    const { payload, account } = await signedPayload();
    const r = await verifyWith(fundedChain(payload), payload);
    assert.deepEqual(r, { isValid: true, payer: account.address });
  });

  it("matches buildRequirements to the spec shape", () => {
    assert.deepEqual(requirements, {
      scheme: "exact",
      network: "eip155:4663",
      amount: "2000",
      asset: ROBINHOOD.usdg.address,
      payTo: PAY_TO,
      maxTimeoutSeconds: 120,
      extra: { assetTransferMethod: "eip3009", name: "Global Dollar", version: "1" },
    });
  });

  const cases: [string, (p: PaymentPayload) => void, string][] = [
    ["wrong version", (p) => (p.x402Version = 1), "invalid_x402_version"],
    ["wrong scheme", (p) => (p.accepted = { ...p.accepted, scheme: "upto" }), "invalid_scheme"],
    ["wrong network", (p) => (p.accepted = { ...p.accepted, network: "eip155:8453" }), "invalid_network"],
    ["requirements swapped", (p) => (p.accepted = { ...p.accepted, amount: "1" }), "invalid_payment_requirements"],
    ["recipient changed", (p) => (p.payload.authorization.to = "0x2222222222222222222222222222222222222222"), "invalid_exact_evm_payload_recipient_mismatch"],
    ["value changed", (p) => (p.payload.authorization.value = "1999"), "invalid_exact_evm_payload_authorization_value_mismatch"],
  ];
  for (const [name, mutate, reason] of cases) {
    it(`rejects: ${name}`, async () => {
      const { payload } = await signedPayload();
      mutate(payload);
      const r = await verifyWith(fundedChain(payload), payload);
      assert.equal(r.isValid, false);
      assert.equal(r.invalidReason, reason);
    });
  }

  it("rejects a forged signature", async () => {
    const { payload } = await signedPayload();
    const other = privateKeyToAccount(generatePrivateKey());
    payload.payload.authorization.from = other.address;
    const r = await verifyWith(fundedChain(payload), payload);
    assert.equal(r.invalidReason, "invalid_exact_evm_payload_signature");
  });

  it("rejects authorizations outside their time window", async () => {
    const now = 1_800_000_000;
    const { payload } = await signedPayload({ now });
    const early = await verifyWith(fundedChain(payload), payload, () => (now - 3_600) * 1000);
    assert.equal(early.invalidReason, "invalid_exact_evm_payload_authorization_valid_after");
    const late = await verifyWith(fundedChain(payload), payload, () => (now + 118) * 1000);
    assert.equal(late.invalidReason, "invalid_exact_evm_payload_authorization_valid_before");
  });

  it("rejects insufficient balance, a used nonce, a failing simulation and RPC outages", async () => {
    const { payload } = await signedPayload();
    assert.equal((await verifyWith(fundedChain(payload, BigInt(1999)), payload)).invalidReason, "insufficient_funds");
    const used = fundedChain(payload);
    spend(used, payload, HASH_A);
    assert.equal((await verifyWith(used, payload)).invalidReason, "invalid_transaction_state");
    const reverts = fundedChain(payload);
    reverts.simulateReverts = true;
    assert.equal((await verifyWith(reverts, payload)).invalidReason, "invalid_transaction_state");
    const down = fundedChain(payload);
    down.down = true;
    assert.equal((await verifyWith(down, payload)).invalidReason, "unexpected_verify_error");
  });

  it("rejects malformed payloads", async () => {
    assert.equal((await verifyWith(newChain(), { hello: 1 })).invalidReason, "invalid_payload");
  });
});

describe("MerxFacilitator.settle", () => {
  it("settles through the relayer and only trusts its own transaction", async () => {
    const { payload } = await signedPayload();
    const chain = fundedChain(payload);
    const relayer = {
      account: { address: "0x9999999999999999999999999999999999999999" as Address },
      writeContract: async () => {
        spend(chain, payload, HASH_A);
        return HASH_A;
      },
    };
    const f = new MerxFacilitator({ client: fakeClient(chain) as never, relayer: relayer as never, simulateFrom: PAY_TO });
    const r = await f.settle(payload, requirements);
    assert.equal(r.success, true);
    assert.equal(r.transaction, HASH_A);
    // Replaying the same authorization must fail: it is already spent.
    const again = await f.settle(payload, requirements);
    assert.equal(again.success, false);
  });

  it("fails when the relayer's transaction reverts", async () => {
    const { payload } = await signedPayload();
    const chain = fundedChain(payload);
    const relayer = {
      account: { address: "0x9999999999999999999999999999999999999999" as Address },
      writeContract: async () => {
        chain.receipts.set(HASH_A, { status: "reverted", logs: [] });
        return HASH_A;
      },
    };
    const f = new MerxFacilitator({ client: fakeClient(chain) as never, relayer: relayer as never, simulateFrom: PAY_TO });
    assert.equal((await f.settle(payload, requirements)).success, false);
  });

  it("accepts a provider success only when the receipt spends this authorization", async () => {
    const { payload } = await signedPayload();
    const chain = fundedChain(payload);
    const honest = new ScriptedProvider(async (p, req) => {
      spend(chain, p, HASH_A);
      return { success: true, transaction: HASH_A, network: req.network };
    });
    const r = await new MerxFacilitator({ client: fakeClient(chain) as never, providers: [honest], simulateFrom: PAY_TO }).settle(payload, requirements);
    assert.deepEqual([r.success, r.transaction], [true, HASH_A]);
  });

  it("does not trust a provider that claims success without settling, and tries the next one", async () => {
    const { payload } = await signedPayload();
    const chain = fundedChain(payload);
    const liar = new ScriptedProvider(async (_p, req) => ({ success: true, transaction: HASH_B, network: req.network }));
    const honest = new ScriptedProvider(async (p, req) => {
      spend(chain, p, HASH_A);
      return { success: true, transaction: HASH_A, network: req.network };
    });
    const r = await new MerxFacilitator({ client: fakeClient(chain) as never, providers: [liar, honest], simulateFrom: PAY_TO }).settle(payload, requirements);
    assert.deepEqual([r.success, r.transaction, honest.calls], [true, HASH_A, 1]);
  });

  it("treats an explicit rejection as final, even if the nonce is spent by someone else", async () => {
    const { payload } = await signedPayload();
    const chain = fundedChain(payload);
    const rejecting = new ScriptedProvider(async (p, req) => {
      spend(chain, p, HASH_B); // a concurrent duplicate spent it
      return { success: false, errorReason: "invalid_transaction_state", transaction: "", network: req.network };
    });
    const backup = new ScriptedProvider(async (_p, req) => ({ success: true, transaction: HASH_A, network: req.network }));
    const r = await new MerxFacilitator({ client: fakeClient(chain) as never, providers: [rejecting, backup], simulateFrom: PAY_TO }).settle(payload, requirements);
    assert.equal(r.success, false);
    assert.equal(backup.calls, 0);
  });

  it("recovers a settlement when the provider times out after broadcasting", async () => {
    const { payload } = await signedPayload();
    const chain = fundedChain(payload);
    const flaky = new ScriptedProvider(async (p) => {
      spend(chain, p, HASH_A);
      throw new Error("socket hang up");
    });
    const r = await new MerxFacilitator({ client: fakeClient(chain) as never, providers: [flaky], simulateFrom: PAY_TO }).settle(payload, requirements);
    assert.equal(r.success, true);
  });

  it("refuses to settle a payment that fails verification", async () => {
    const { payload } = await signedPayload();
    const provider = new ScriptedProvider(async (_p, req) => ({ success: true, transaction: HASH_A, network: req.network }));
    const r = await new MerxFacilitator({ client: fakeClient(fundedChain(payload, BigInt(1))) as never, providers: [provider], simulateFrom: PAY_TO }).settle(payload, requirements);
    assert.deepEqual([r.success, r.errorReason, provider.calls], [false, "insufficient_funds", 0]);
  });

  it("reports nothing settled when no settlement route is configured", async () => {
    const { payload } = await signedPayload();
    const f = new MerxFacilitator({ client: fakeClient(fundedChain(payload)) as never, simulateFrom: PAY_TO });
    assert.equal(f.canSettle, false);
    assert.equal((await f.settle(payload, requirements)).success, false);
  });
});

// A seller wired to the real verification logic over a fake chain.
function seller(chain: FakeChainState, opts: { handler?: () => Promise<unknown>; settleDelayMs?: number } = {}) {
  let handlerRuns = 0;
  let settles = 0;
  const facilitator: Facilitator = {
    verify: (p, r) => verifyExactPayment(p, r, { client: fakeClient(chain) as never, simulateFrom: PAY_TO }),
    settle: async (p, r): Promise<SettleResponse> => {
      settles++;
      if (opts.settleDelayMs) await new Promise((res) => setTimeout(res, opts.settleDelayMs));
      const v = await verifyExactPayment(p, r, { client: fakeClient(chain) as never, simulateFrom: PAY_TO });
      if (!v.isValid) return { success: false, errorReason: v.invalidReason, transaction: "", network: r.network };
      const paid = p as PaymentPayload;
      spend(chain, paid, HASH_A);
      return { success: true, transaction: HASH_A, network: r.network, payer: paid.payload.authorization.from };
    },
  };
  const skill: PaidSkill<{ text: string }, { verdict: string }> = {
    price: "0.002",
    payTo: PAY_TO,
    network: ROBINHOOD,
    resource: { url: "https://merx.test/api/x402/warden/injection-scan", description: "scan" },
    facilitator,
    validate: (input) =>
      input && typeof (input as { text?: unknown }).text === "string" ? { ok: true, value: input as { text: string } } : { ok: false, error: "text is required" },
    handler: async () => {
      handlerRuns++;
      if (opts.handler) return opts.handler() as Promise<{ verdict: string }>;
      return { verdict: "clean" };
    },
  };
  return { skill, stats: () => ({ handlerRuns, settles }) };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("https://merx.test/api/x402/warden/injection-scan", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

describe("handlePaidRequest", () => {
  it("answers preflight and rejects other methods", async () => {
    const { skill } = seller(newChain());
    assert.equal((await handlePaidRequest(new Request("https://x.test", { method: "OPTIONS" }), skill)).status, 204);
    assert.equal((await handlePaidRequest(new Request("https://x.test", { method: "GET" }), skill)).status, 405);
  });

  it("validates input before asking for any payment", async () => {
    const { skill } = seller(newChain());
    const bad = await handlePaidRequest(post({ nope: 1 }), skill);
    assert.equal(bad.status, 400);
    assert.equal(bad.headers.get("PAYMENT-REQUIRED"), null);
    const notJson = await handlePaidRequest(new Request("https://x.test", { method: "POST", body: "{oops" }), skill);
    assert.equal(notJson.status, 400);
  });

  it("returns a spec-conformant 402 quote", async () => {
    const { skill } = seller(newChain());
    const res = await handlePaidRequest(post({ text: "hi" }), skill);
    assert.equal(res.status, 402);
    const pr = decodeHeader<PaymentRequired>(res.headers.get("PAYMENT-REQUIRED")!);
    assert.equal(pr.x402Version, 2);
    assert.deepEqual(pr.accepts, [requirements]);
    assert.equal(pr.resource.url, skill.resource.url);
    assert.match(res.headers.get("access-control-expose-headers") ?? "", /PAYMENT-RESPONSE/);
  });

  it("serves the result only after settlement, with a receipt", async () => {
    const { payload } = await signedPayload();
    const chain = fundedChain(payload);
    const { skill, stats } = seller(chain);
    const res = await handlePaidRequest(post({ text: "hi" }, { "PAYMENT-SIGNATURE": encodeHeader(payload) }), skill);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { verdict: "clean" });
    const receipt = decodeHeader<SettleResponse>(res.headers.get("PAYMENT-RESPONSE")!);
    assert.deepEqual([receipt.success, receipt.transaction], [true, HASH_A]);
    assert.deepEqual(stats(), { handlerRuns: 1, settles: 1 });
  });

  it("never charges when the skill fails", async () => {
    const { payload } = await signedPayload();
    const { skill, stats } = seller(fundedChain(payload), { handler: async () => { throw new Error("boom"); } });
    const res = await handlePaidRequest(post({ text: "hi" }, { "PAYMENT-SIGNATURE": encodeHeader(payload) }), skill);
    assert.equal(res.status, 500);
    assert.equal(stats().settles, 0);
  });

  it("never serves without settlement", async () => {
    const { payload } = await signedPayload();
    const chain = fundedChain(payload);
    const { skill } = seller(chain);
    skill.facilitator = { ...skill.facilitator, verify: skill.facilitator.verify, settle: async (_p, r) => ({ success: false, errorReason: "insufficient_funds", transaction: "", network: r.network }) };
    const res = await handlePaidRequest(post({ text: "hi" }, { "PAYMENT-SIGNATURE": encodeHeader(payload) }), skill);
    assert.equal(res.status, 402);
    const body = await res.json();
    assert.equal(body.verdict, undefined);
  });

  it("rejects unpaid, malformed and replayed payments", async () => {
    const { payload } = await signedPayload();
    const chain = fundedChain(payload);
    const { skill } = seller(chain);
    assert.equal((await handlePaidRequest(post({ text: "hi" }, { "PAYMENT-SIGNATURE": "%%%" }), skill)).status, 400);
    const ok = await handlePaidRequest(post({ text: "hi" }, { "PAYMENT-SIGNATURE": encodeHeader(payload) }), skill);
    assert.equal(ok.status, 200);
    const replay = await handlePaidRequest(post({ text: "other input" }, { "PAYMENT-SIGNATURE": encodeHeader(payload) }), skill);
    assert.equal(replay.status, 402);
    const unfunded = await signedPayload();
    const poor = await handlePaidRequest(post({ text: "hi" }, { "PAYMENT-SIGNATURE": encodeHeader(unfunded.payload) }), skill);
    assert.equal(decodeHeader<PaymentRequired>(poor.headers.get("PAYMENT-REQUIRED")!).error, "insufficient_funds");
  });

  it("serves one result when the same payment is sent twice at once", async () => {
    const { payload } = await signedPayload();
    const { skill } = seller(fundedChain(payload), { settleDelayMs: 50 });
    const header = { "PAYMENT-SIGNATURE": encodeHeader(payload) };
    const [a, b] = await Promise.all([handlePaidRequest(post({ text: "a" }, header), skill), handlePaidRequest(post({ text: "b" }, header), skill)]);
    assert.deepEqual([a.status, b.status].sort(), [200, 402]);
  });
});

describe("Merx Agent client end-to-end", () => {
  function wire(chain: FakeChainState) {
    const { skill } = seller(chain);
    const catalog = {
      skills: [
        {
          id: "warden/injection-scan",
          name: "Prompt Injection Scan",
          summary: "scan",
          category: "Security",
          agent: "warden",
          live: true,
          price: { amount: "0.002", token: "USDG", unit: "call" },
          endpoint: skill.resource.url,
          network: "eip155:4663",
          input: { text: "string" },
          output: { verdict: "string" },
        },
        { id: "spot/quote", name: "Quote", summary: "paused", category: "Market Data", agent: "spot", live: false, price: { amount: "0.001", token: "USDG", unit: "call" }, endpoint: "", network: "eip155:4663", input: {}, output: {} },
      ],
    };
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/skills")) return new Response(JSON.stringify(catalog), { headers: { "content-type": "application/json" } });
      return handlePaidRequest(new Request(url, init), skill);
    }) as typeof fetch;
    return { fetchImpl };
  }

  it("finds live skills and pays for a call within policy", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const chain = newChain();
    chain.balances.set(account.address.toLowerCase(), BigInt(1_000_000));
    const merx = new Merx({ signer: account, policy: { maxPerCall: "0.01", maxPerDay: "1" }, fetch: wire(chain).fetchImpl, baseUrl: "https://merx.test" });
    const found = await merx.find("injection");
    assert.deepEqual(found.map((s) => s.id), ["warden/injection-scan"]);
    const r = await merx.call<{ verdict: string }>("warden/injection-scan", { text: "hello" });
    assert.equal(r.output.verdict, "clean");
    assert.equal(r.receipt?.transaction, HASH_A);
    assert.equal(r.paid, "2000");
    assert.equal(merx.policy.spentToday(), BigInt(2000));
  });

  it("sends the private-mode header on the quote and the paid retry when asked, and never otherwise", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const chain = newChain();
    chain.balances.set(account.address.toLowerCase(), BigInt(1_000_000));
    const { fetchImpl } = wire(chain);
    const seen: (string | null)[] = [];
    const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).endsWith("/api/v1/skills")) seen.push(new Headers(init?.headers).get("x-merx-private"));
      return fetchImpl(input, init);
    }) as typeof fetch;
    const merx = new Merx({ signer: account, policy: { maxPerCall: "0.01", maxPerDay: "1" }, fetch: spy, baseUrl: "https://merx.test" });
    await merx.call("warden/injection-scan", { text: "hello" }, { private: true });
    await merx.call("warden/injection-scan", { text: "hello" });
    assert.deepEqual(seen, ["1", "1", null, null]);

    seen.length = 0;
    const always = new Merx({ signer: account, policy: { maxPerCall: "0.01", maxPerDay: "1" }, fetch: spy, baseUrl: "https://merx.test", privateMode: true });
    await always.call("warden/injection-scan", { text: "hello" });
    await always.call("warden/injection-scan", { text: "hello" }, { private: false });
    assert.deepEqual(seen, ["1", "1", null, null]);
  });

  it("refuses paused skills, missing signers and payments over the cap", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const chain = newChain();
    chain.balances.set(account.address.toLowerCase(), BigInt(1_000_000));
    const { fetchImpl } = wire(chain);
    const capped = new Merx({ signer: account, policy: { maxPerCall: "0.001" }, fetch: fetchImpl, baseUrl: "https://merx.test" });
    await assert.rejects(capped.call("spot/quote", {}), (e: MerxError) => e.code === "not_live");
    await assert.rejects(capped.call("warden/injection-scan", { text: "x" }), (e: MerxError) => e.code === "policy_blocked");
    const unsigned = new Merx({ fetch: fetchImpl, baseUrl: "https://merx.test" });
    await assert.rejects(unsigned.call("warden/injection-scan", { text: "x" }), (e: MerxError) => e.code === "no_signer");
    assert.equal(capped.policy.spentToday(), BigInt(0));
  });

  it("does not count a payment the seller rejected", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const merx = new Merx({ signer: account, policy: { maxPerDay: "1" }, fetch: wire(newChain()).fetchImpl, baseUrl: "https://merx.test" });
    await assert.rejects(merx.call("warden/injection-scan", { text: "x" }), (e: MerxError) => e.code === "insufficient_funds");
    assert.equal(merx.policy.spentToday(), BigInt(0));
  });

  it("refuses to sign for an asset or network it does not recognise", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const evil = (async () => {
      const pr: PaymentRequired = { x402Version: 2, resource: { url: "https://evil.test" }, accepts: [{ ...requirements, asset: "0x3333333333333333333333333333333333333333" }] };
      return new Response("{}", { status: 402, headers: { "PAYMENT-REQUIRED": encodeHeader(pr) } });
    }) as unknown as typeof fetch;
    const merx = new Merx({ signer: account, fetch: evil });
    await assert.rejects(merx.fetchWithPayment("https://evil.test", {}), (e: MerxError) => e.code === "no_supported_payment");
  });
});

describe("0.3.0: dynamic pricing, spend events and MCP", () => {
  function wired(chain: FakeChainState, price: PaidSkill<{ text: string }, { verdict: string }>["price"] = "0.002") {
    const { skill: base } = seller(chain);
    const skill = { ...base, price };
    const catalog = {
      skills: [
        { id: "warden/injection-scan", name: "Prompt Injection Scan", summary: "scan untrusted text for injection", category: "Security", agent: "warden", live: true, price: { amount: "0.002", token: "USDG", unit: "call" }, endpoint: skill.resource.url, network: "eip155:4663", input: { text: "string" }, output: { verdict: "string" } },
      ],
    };
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/v1/skills")) return new Response(JSON.stringify(catalog), { headers: { "content-type": "application/json" } });
      return handlePaidRequest(new Request(url, init), skill);
    }) as typeof fetch;
    return { skill, fetchImpl };
  }
  const funded = (account: { address: string }) => {
    const chain = newChain();
    chain.balances.set(account.address.toLowerCase(), BigInt(1_000_000));
    return chain;
  };

  it("quotes a price computed from the validated input", async () => {
    const { skill } = wired(newChain(), (i) => (i.text.length > 10 ? "0.004" : "0.002"));
    const short = await handlePaidRequest(post({ text: "hi" }), skill);
    const long = await handlePaidRequest(post({ text: "a much longer piece of text" }), skill);
    assert.equal(decodeHeader<PaymentRequired>(short.headers.get("PAYMENT-REQUIRED")!).accepts[0].amount, "2000");
    assert.equal(decodeHeader<PaymentRequired>(long.headers.get("PAYMENT-REQUIRED")!).accepts[0].amount, "4000");
  });

  it("charges the dynamic price and rejects a payment signed for the cheaper quote", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const { skill, fetchImpl } = wired(funded(account), (i) => (i.text.length > 10 ? "0.004" : "0.002"));
    const merx = new Merx({ signer: account, policy: { maxPerCall: "0.01" }, fetch: fetchImpl, baseUrl: "https://merx.test" });
    const r = await merx.fetchWithPayment(skill.resource.url, { text: "a much longer piece of text" });
    assert.equal(r.paid, "4000");
    const cheap = await createPaymentPayload(account, buildRequirements({ price: "0.002", payTo: PAY_TO, network: ROBINHOOD }));
    const res = await handlePaidRequest(post({ text: "a much longer piece of text" }, { "PAYMENT-SIGNATURE": encodeHeader(cheap) }), skill);
    assert.equal(res.status, 402);
  });

  it("returns 500 without charging when the price function fails", async () => {
    const { skill } = wired(newChain(), () => "not-a-number");
    const res = await handlePaidRequest(post({ text: "hi" }), skill);
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error, "pricing_failed");
  });

  it("emits a payment event per settled call and one budget alert per day", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const { fetchImpl } = wired(funded(account));
    const events: bigint[] = [];
    const alerts: number[] = [];
    const merx = new Merx({
      signer: account,
      policy: { maxPerCall: "0.01", maxPerDay: "0.004" },
      fetch: fetchImpl,
      baseUrl: "https://merx.test",
      alertAt: 0.5,
      onPayment: (e) => events.push(e.spentToday),
      onBudgetAlert: (a) => alerts.push(a.share),
    });
    await merx.call("warden/injection-scan", { text: "one" });
    await merx.call("warden/injection-scan", { text: "two" });
    assert.deepEqual(events, [BigInt(2000), BigInt(4000)]);
    assert.deepEqual(alerts, [0.5]);
    await assert.rejects(merx.call("warden/injection-scan", { text: "three" }), (e: MerxError) => e.code === "policy_blocked");
  });

  it("never turns a delivered call into an error when a listener throws", async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const { fetchImpl } = wired(funded(account));
    const merx = new Merx({ signer: account, fetch: fetchImpl, baseUrl: "https://merx.test", onPayment: () => { throw new Error("listener bug"); } });
    const r = await merx.call<{ verdict: string }>("warden/injection-scan", { text: "hi" });
    assert.equal(r.output.verdict, "clean");
  });

  it("speaks MCP: initialize, list tools, search, pay, and report errors", async () => {
    const { handleMcpMessage } = await import("../src/mcp.ts");
    const account = privateKeyToAccount(generatePrivateKey());
    const { fetchImpl } = wired(funded(account));
    const merx = new Merx({ signer: account, policy: { maxPerCall: "0.01", maxPerDay: "1" }, fetch: fetchImpl, baseUrl: "https://merx.test" });
    const opts = { merx, limits: { maxPerCall: "0.01", maxPerDay: "1" }, canPay: true };
    const call = (id: number, method: string, params?: object) => handleMcpMessage({ jsonrpc: "2.0", id, method, params }, opts) as Promise<any>;

    const init = await call(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    assert.equal(init.result.serverInfo.name, "merx");
    assert.equal(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, opts), null);
    const list = await call(2, "tools/list");
    assert.deepEqual(list.result.tools.map((t: { name: string }) => t.name), ["find_skills", "call_skill", "seller_reputation", "arena_ranking", "spending"]);

    const found = await call(3, "tools/call", { name: "find_skills", arguments: { query: "injection" } });
    assert.match(found.result.content[0].text, /warden\/injection-scan/);
    const paid = await call(4, "tools/call", { name: "call_skill", arguments: { skill_id: "warden/injection-scan", input: { text: "hi" } } });
    const body = JSON.parse(paid.result.content[0].text);
    assert.equal(body.output.verdict, "clean");
    assert.equal(body.paid, "0.002 USDG");
    assert.equal(body.transaction, HASH_A);
    const spending = JSON.parse((await call(5, "tools/call", { name: "spending", arguments: {} })).result.content[0].text);
    assert.equal(spending.spentTodayUSDG, "0.002");

    const unknownSkill = await call(6, "tools/call", { name: "call_skill", arguments: { skill_id: "nope/nothing", input: {} } });
    assert.equal(unknownSkill.result.isError, true);
    assert.equal((await call(7, "tools/call", { name: "no_such_tool", arguments: {} })).error.code, -32602);
    assert.equal((await call(8, "resources/list")).error.code, -32601);
    const noWallet = await handleMcpMessage({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "call_skill", arguments: { skill_id: "warden/injection-scan", input: { text: "x" } } } }, { ...opts, canPay: false }) as any;
    assert.match(noWallet.result.content[0].text, /MERX_AGENT_KEY/);
  });
});
