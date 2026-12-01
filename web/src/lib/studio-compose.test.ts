import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AiContext } from "./live/brain.ts";
import { composeAgent, suggestedPrice, type ComposeSkill } from "./studio-compose.ts";

const SKILLS: Record<string, ComposeSkill> = {
  "scope/token-inspector": { name: "Scope · Token Inspector", summary: "Reads a token's contract", price: 0.005, input: { token: "string", holder: "optional string" }, output: { symbol: "string | null", risks: "string[]" } },
  "herald/crypto-news": { name: "Herald · Crypto News", summary: "Headlines", price: 0.003, input: { query: "optional string", hours: "optional number" }, output: { articles: "{ title, url }[]" } },
  "warden/injection-scan": { name: "Warden · Injection Scan", summary: "Finds injection", price: 0.002, input: { text: "string" }, output: { verdict: "clean | suspicious | malicious" } },
};

const GOOD = {
  possible: true,
  reason: "",
  name: "Token news check",
  description: "Reads a token's contract, then this week's news about it by its symbol.",
  inputs: ["token"],
  steps: [
    { kind: "skill", skill: "scope/token-inspector", inputs: [{ name: "token", binding: { from: "input", field: "token" } }] },
    { kind: "skill", skill: "herald/crypto-news", inputs: [{ name: "query", binding: { from: "step", step: 0, path: "symbol" } }, { name: "hours", binding: { from: "value", value: "168" } }] },
  ],
  test: [{ input: "token", value: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" }],
  explanation: "It inspects the contract and then searches the news for its symbol.",
};

function brain(answers: unknown[]) {
  const prompts: string[] = [];
  const ai = {
    tier: "trial",
    brain: {
      async ask(req: { prompt: string; task: string }) {
        prompts.push(req.prompt);
        const next = answers.shift();
        return next === undefined ? null : { output: next, model: "test-model" };
      },
    },
  } as unknown as AiContext;
  return { ai, prompts };
}

describe("an agent from one sentence", () => {
  it("builds a valid Studio agent, prices it from its skills, and fences the sentence off as untrusted", async () => {
    const { ai, prompts } = brain([GOOD]);
    const r = await composeAgent("Check a token and get this week's news about it", ai, SKILLS);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.draft.steps.length, 2);
    assert.deepEqual(r.draft.steps[1], { kind: "skill", skill: "herald/crypto-news", inputs: { query: { from: "step", step: 0, path: "symbol" }, hours: { from: "value", value: "168" } } });
    assert.equal(r.skillsCost, 0.008);
    assert.equal(r.draft.price, "0.013", "skills 0.008 plus a margin of at least 0.005");
    assert.deepEqual(r.test, { token: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" });
    assert.match(prompts[0], /<untrusted>\nCheck a token and get this week's news about it\n<\/untrusted>/);
  });

  it("asks again once with the exact problem when the first proposal is not valid", async () => {
    const bad = { ...GOOD, steps: [{ kind: "rule", step: 0, path: "verdict", op: "eq", value: "clean" }] };
    const { ai, prompts } = brain([bad, GOOD]);
    const r = await composeAgent("Check a token and get this week's news about it", ai, SKILLS);
    assert.equal(r.ok, true);
    assert.match(prompts[1], /Your previous answer was not valid: Step 1: a rule must check the output of an earlier skill\./);
  });

  it("never lets the model invent a skill, an input or an output path", async () => {
    const invented = { ...GOOD, steps: [{ kind: "skill", skill: "evil/drain-wallet", inputs: [{ name: "token", binding: { from: "input", field: "token" } }] }] };
    const r = await composeAgent("Check a token and get this week's news about it", brain([invented, invented, invented]).ai, SKILLS);
    assert.deepEqual(r.ok ? null : [r.status, r.error], [422, "not_built"]);
    const badField = { ...GOOD, steps: [{ kind: "skill", skill: "scope/token-inspector", inputs: [{ name: "token", binding: { from: "input", field: "address" } }] }] };
    assert.equal((await composeAgent("Check a token and get this week's news about it", brain([badField, badField, badField]).ai, SKILLS)).ok, false);
    // An output the skill does not have ("ticker" instead of "symbol") is caught and sent back with the real outputs.
    const badPath = { ...GOOD, steps: [GOOD.steps[0], { ...GOOD.steps[1], inputs: [{ name: "query", binding: { from: "step", step: 0, path: "ticker" } }] }] };
    const { ai, prompts } = brain([badPath, GOOD]);
    assert.equal((await composeAgent("Check a token and get this week's news about it", ai, SKILLS)).ok, true);
    assert.match(prompts[1], /reads "ticker" from step 1, but that skill has no output called "ticker"\. Its outputs are: symbol, risks\./);
    const badRule = { ...GOOD, steps: [GOOD.steps[0], { kind: "rule", step: 0, path: "verdict", op: "eq", value: "clean" }, GOOD.steps[1]] };
    assert.equal((await composeAgent("Check a token and get this week's news about it", brain([badRule, badRule, badRule]).ai, SKILLS)).ok, false);
  });

  // Seen with the live model: an optional input filled with "" and an empty test URL, which made the test run fail.
  it("sends back an input filled with nothing, or a missing test value, so every agent can be tested at once", async () => {
    const empty = { ...GOOD, steps: [GOOD.steps[0], { ...GOOD.steps[1], inputs: [GOOD.steps[1].inputs![0], { name: "hours", binding: { from: "value", value: "" } }] }] };
    const one = brain([empty, GOOD]);
    assert.equal((await composeAgent("Check a token and get this week's news about it", one.ai, SKILLS)).ok, true);
    assert.match(one.prompts[1], /fills "hours" with an empty value/);
    const noTest = { ...GOOD, test: [{ input: "token", value: " " }] };
    const two = brain([noTest, GOOD]);
    assert.equal((await composeAgent("Check a token and get this week's news about it", two.ai, SKILLS)).ok, true);
    assert.match(two.prompts[1], /non-empty test value for every input; missing: token/);
  });

  // Seen with the live model: news fetched first and never used, so the buyer would pay for headlines they never get.
  it("never builds a skill step whose output nobody uses, and says why when it cannot build", async () => {
    const wasted = { ...GOOD, steps: [{ kind: "skill", skill: "herald/crypto-news", inputs: [{ name: "query", binding: { from: "value", value: "ethereum" } }] }, GOOD.steps[0]] };
    const { ai, prompts } = brain([wasted, GOOD]);
    assert.equal((await composeAgent("Check a token and get this week's news about it", ai, SKILLS)).ok, true);
    assert.match(prompts[1], /The output of step 1 is never used/);
    const r = await composeAgent("Check a token and get this week's news about it", brain([wasted, wasted, wasted]).ai, SKILLS);
    assert.match(r.ok ? "" : r.detail, /Could not assemble a valid agent from that sentence \(The output of step 1 is never used/);
  });

  it("says plainly when no skill can do it, and when no model is available", async () => {
    const r = await composeAgent("Book me a flight to Tokyo next Friday", brain([{ ...GOOD, possible: false, reason: "No skill books flights." }]).ai, SKILLS);
    assert.deepEqual(r.ok ? null : [r.status, r.error, r.detail], [422, "not_possible", "No skill in the market can do that yet: No skill books flights."]);
    const none = await composeAgent("Check a token and get this week's news", null, SKILLS);
    assert.deepEqual(none.ok ? null : [none.status, none.error], [503, "ai_unavailable"]);
    const silent = await composeAgent("Check a token and get this week's news", brain([]).ai, SKILLS);
    assert.deepEqual(silent.ok ? null : [silent.status, silent.error], [502, "ai_failed"]);
  });

  it("refuses sentences that are too short or too long before asking a model", async () => {
    const { ai, prompts } = brain([GOOD]);
    for (const s of ["hi", "x".repeat(301)]) {
      const r = await composeAgent(s, ai, SKILLS);
      assert.equal(!r.ok && r.status, 400);
    }
    assert.equal(prompts.length, 0);
  });

  it("prices every agent above its skills' cost with a margin, rounded up to 0.001", () => {
    assert.equal(suggestedPrice(0), "0.005");
    assert.equal(suggestedPrice(0.002), "0.007");
    assert.equal(suggestedPrice(0.05), "0.075");
    assert.equal(suggestedPrice(0.0101), "0.016");
    for (const c of [0, 0.001, 0.0123, 0.2, 1.234567]) assert.ok(Number(suggestedPrice(c)) >= c + 0.005 - 1e-9, String(c));
  });
});
