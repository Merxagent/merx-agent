import assert from "node:assert/strict";
import { test } from "node:test";
import { claudeCostUsd, CostLedger } from "./ai-cost.ts";

const DAY = 86_400_000;
const NOW = Date.parse("2026-11-30T12:00:00Z");

test("claude calls are priced from their token counts", () => {
  // 1,000 input and 200 output tokens on Opus 5.5 at $4 / $20 per million.
  assert.equal(claudeCostUsd("claude-opus-5-5", { input_tokens: 1_000, output_tokens: 200 }), 0.008);
  assert.equal(claudeCostUsd("claude-haiku-5-5", { input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: null }), 0.1);
  assert.equal(claudeCostUsd("claude-unknown-9", { input_tokens: 1, output_tokens: 1 }), null);
});

test("the summary averages cost per call by skill and keeps unpriced calls out of the average", () => {
  const ledger = new CostLedger();
  ledger.record({ provider: "claude", task: "warden/injection-scan", tier: "paid", usd: 0.01, inputTokens: 900, outputTokens: 100 }, NOW);
  ledger.record({ provider: "claude", task: "warden/injection-scan", tier: "trial", usd: 0.03, inputTokens: 1_100, outputTokens: 300 }, NOW);
  ledger.record({ provider: "grok", task: "warden/injection-scan", tier: "paid", usd: null }, NOW);
  ledger.record({ provider: "grok", task: "herald/x-pulse (X search)", tier: "holder", usd: 0.13 }, NOW - DAY);

  const s = ledger.summary(7, NOW);
  assert.equal(s.calls, 4);
  assert.equal(s.totalUsd, 0.17);
  assert.deepEqual(s.byTier, { paid: 0.01, trial: 0.03, holder: 0.13 });
  const claude = s.byTask.find((r) => r.provider === "claude")!;
  assert.equal(claude.avgUsdPerCall, 0.02);
  assert.equal(claude.avgInputTokens, 1_000);
  const unpriced = s.byTask.find((r) => r.provider === "grok" && r.task === "warden/injection-scan")!;
  assert.equal(unpriced.avgUsdPerCall, null);
  assert.equal(unpriced.unpriced, 1);
  assert.equal(s.byTask[0].task, "herald/x-pulse (X search)");

  assert.equal(ledger.summary(1, NOW).calls, 3, "yesterday falls outside a one-day window");
});

test("restoring a saved ledger adds to calls recorded since startup", () => {
  const before = new CostLedger();
  before.record({ provider: "claude", task: "pulse/text-sentiment", tier: "paid", usd: 0.005 }, NOW);
  const saved = before.snapshot();

  const after = new CostLedger();
  after.record({ provider: "claude", task: "pulse/text-sentiment", tier: "paid", usd: 0.005 }, NOW);
  after.restore(saved);
  after.restore({ "not-a-date": { lines: {}, tiers: {} } } as never);
  const row = after.summary(7, NOW).byTask[0];
  assert.equal(row.calls, 2);
  assert.equal(row.usd, 0.01);
});

test("days older than the retention window are dropped", () => {
  const ledger = new CostLedger();
  ledger.record({ provider: "claude", task: "a", tier: "paid", usd: 1 }, NOW - 40 * DAY);
  ledger.record({ provider: "claude", task: "a", tier: "paid", usd: 1 }, NOW);
  assert.deepEqual(Object.keys(ledger.snapshot()), ["2026-11-30"]);
});

test("each model that answered gets its own row, so fallback answers are priced at their own rates", () => {
  const ledger = new CostLedger();
  ledger.record({ provider: "claude", task: "warden/injection-scan", tier: "paid", model: "claude-opus-5-5", usd: claudeCostUsd("claude-opus-5-5", { input_tokens: 1_000, output_tokens: 100 }) }, NOW);
  ledger.record({ provider: "claude", task: "warden/injection-scan", tier: "paid", model: "claude-opus-4-8", usd: claudeCostUsd("claude-opus-4-8", { input_tokens: 1_000, output_tokens: 100 }) }, NOW);
  const rows = ledger.summary(7, NOW).byTask;
  assert.deepEqual(rows.map((r) => [r.model, r.usd]), [["claude-opus-4-8", 0.0075], ["claude-opus-5-5", 0.006]]);
});
