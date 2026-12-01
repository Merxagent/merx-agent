import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { skillByKey } from "../data.ts";
import { CRYPTO_MOOD, order, recordOutcome, resetOutcomes, route, TOKEN_CHECK, type RouteDeps } from "./router.ts";
import { LIVE_SKILLS, type LiveContext, type LiveSkill } from "./skills.ts";

const TOKEN = "0x944df824e87964fb3e46e245c626147d15404ac7";
const ctx = { ai: { brain: {} as never, tier: "paid" } } as unknown as LiveContext;

/** A fake skill that answers with a fixed output, or fails. */
function fake(key: string, behaviour: unknown | Error, extra: Partial<LiveSkill<never, unknown>> = {}): LiveSkill<never, unknown> {
  let calls = 0;
  const s = {
    key,
    price: "0.01",
    description: "",
    validate: (i: unknown) => ({ ok: true as const, value: i as never }),
    run: async () => {
      calls++;
      if (behaviour instanceof Error) throw behaviour;
      return behaviour;
    },
    get calls() {
      return calls;
    },
    ...extra,
  };
  return s as unknown as LiveSkill<never, unknown>;
}
const calls = (s: LiveSkill<never, unknown>) => (s as unknown as { calls: number }).calls;
const example = (key: string) => skillByKey[key].example.output;

describe("skill router", () => {
  beforeEach(() => resetOutcomes());

  it("answers in one shape from the real outputs of each skill", () => {
    const swarm = TOKEN_CHECK.candidates[0].answer(example("swarm/token-report"));
    assert.deepEqual([swarm.coverage, swarm.symbol, swarm.verdict], ["full", "MERX", "caution"]);
    assert.ok(swarm.findings.length > 0 && swarm.findings.every((f) => f.text && f.level));
    const scope = TOKEN_CHECK.candidates[1].answer(example("scope/token-inspector"));
    assert.deepEqual([scope.coverage, scope.symbol, scope.verdict], ["contract only", "USDG", "caution"]);
    assert.match(scope.findings.at(-1)!.text, /Only the contract was checked/);
    assert.equal(TOKEN_CHECK.candidates[1].answer({ isContract: false }).verdict, "not_a_token");
    assert.equal(TOKEN_CHECK.candidates[1].answer({ isContract: true, standard: "ERC-20", risks: [] }).verdict, "no_red_flags");

    const x = CRYPTO_MOOD.candidates[0].answer(example("herald/x-pulse"));
    assert.deepEqual([x.mood, x.source, typeof x.summary], ["mixed", "X, read by Grok", "string"]);
    assert.ok(x.posts.length > 0 && x.posts.every((p) => p.url.startsWith("https://x.com/") && p.text));
    const bsky = CRYPTO_MOOD.candidates[1].answer(example("herald/social-search"));
    assert.equal(bsky.source, "Bluesky");
    assert.ok(bsky.posts.length > 0 && bsky.posts.every((p) => p.url.startsWith("https://bsky.app/") && p.text.length <= 280));
  });

  it("uses the fuller skill first, and moves to the backup when it fails, recording both", async () => {
    const swarm = fake("swarm/token-report", new Error("rpc down"));
    const scope = fake("scope/token-inspector", { isContract: true, standard: "ERC-20", symbol: "MERX", risks: [] });
    const r = await route(TOKEN_CHECK, { token: TOKEN }, ctx, { skills: { "swarm/token-report": swarm, "scope/token-inspector": scope }, uptime: () => 99.9 });
    assert.deepEqual([r.servedBy.skill, r.answer.coverage, r.tried], ["scope/token-inspector", "contract only", [{ skill: "swarm/token-report", outcome: "failed" }]]);
    assert.deepEqual([calls(swarm), calls(scope)], [1, 1]);
  });

  it("does not try the backup when the first skill answers", async () => {
    const swarm = fake("swarm/token-report", example("swarm/token-report"));
    const scope = fake("scope/token-inspector", {});
    const r = await route(TOKEN_CHECK, { token: TOKEN }, ctx, { skills: { "swarm/token-report": swarm, "scope/token-inspector": scope }, uptime: () => 99.9 });
    assert.deepEqual([r.servedBy.skill, r.tried.length, calls(scope)], ["swarm/token-report", 0, 0]);
  });

  it("puts a skill with a poor record behind a healthy one", async () => {
    assert.deepEqual(order(TOKEN_CHECK, (k) => (k === "swarm/token-report" ? 80 : 99.9)).map((o) => o.candidate.skill), ["scope/token-inspector", "swarm/token-report"]);
    assert.deepEqual(order(TOKEN_CHECK, () => null).map((o) => o.candidate.skill), ["swarm/token-report", "scope/token-inspector"], "no data yet counts as healthy");
    for (let i = 0; i < 3; i++) recordOutcome("swarm/token-report", false);
    const o = order(TOKEN_CHECK, () => 99.9);
    assert.deepEqual([o[0].candidate.skill, o[1].record.recentFailures, o[1].record.healthy], ["scope/token-inspector", 3, false]);
    for (let i = 0; i < 5; i++) recordOutcome("swarm/token-report", true);
    assert.equal(order(TOKEN_CHECK, () => 99.9)[0].candidate.skill, "swarm/token-report", "recovers after good calls");
  });

  it("fails, so nothing is charged, when every skill fails", async () => {
    const deps: RouteDeps = { skills: { "swarm/token-report": fake("a", new Error("x")), "scope/token-inspector": fake("b", new Error("y")) }, uptime: () => null };
    await assert.rejects(route(TOKEN_CHECK, { token: TOKEN }, ctx, deps), /No skill could do token-check right now .*Nothing was charged/);
  });

  it("never answers an off-topic mood question from another source, and does not count it against X Pulse", async () => {
    const x = fake("herald/x-pulse", new Error("X Pulse covers crypto and web3 topics only"), { needsAi: true });
    const bsky = fake("herald/social-search", example("herald/social-search"));
    await assert.rejects(route(CRYPTO_MOOD, { query: "football", days: 2 }, ctx, { skills: { "herald/x-pulse": x, "herald/social-search": bsky }, uptime: () => null }), /crypto and web3 topics only/);
    assert.equal(calls(bsky), 0);
    assert.equal(order(CRYPTO_MOOD, () => null)[0].record.recentFailures, 0);
  });

  it("skips skills that need an AI model in Shield Mode or when no model is available, and says so", async () => {
    const x = fake("herald/x-pulse", example("herald/x-pulse"), { needsAi: true });
    const bsky = fake("herald/social-search", example("herald/social-search"));
    const skills = { "herald/x-pulse": x, "herald/social-search": bsky };
    const shield = await route(CRYPTO_MOOD, { query: "eth", days: 2 }, { ...ctx, private: true, ai: null }, { skills, uptime: () => null });
    assert.deepEqual([shield.servedBy.skill, shield.tried[0].outcome, calls(x)], ["herald/social-search", "skipped in Shield Mode", 0]);
    const noModel = await route(CRYPTO_MOOD, { query: "eth", days: 2 }, { ...ctx, ai: null }, { skills, uptime: () => null });
    assert.equal(noModel.tried[0].outcome, "skipped: no AI model available");
  });

  it("is listed as two paid skills that check their input before payment", () => {
    assert.equal(LIVE_SKILLS["router/token-check"].validate({ token: TOKEN }).ok, true);
    assert.equal(LIVE_SKILLS["router/token-check"].validate({ token: "MERX" }).ok, false);
    assert.equal(LIVE_SKILLS["router/crypto-mood"].validate({ query: "ethereum" }).ok, true);
    assert.equal(LIVE_SKILLS["router/crypto-mood"].validate({ query: "ethereum", days: 30 }).ok, false);
    assert.equal(LIVE_SKILLS["router/crypto-mood"].needsAi, undefined, "a backup answers without an AI model");
  });
});
