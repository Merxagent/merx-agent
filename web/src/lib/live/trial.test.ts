import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { prepareTrialInput, TrialLimiter } from "./trial.ts";

describe("free trial", () => {
  it("allows three calls per visitor per day, then refuses", () => {
    const t = new TrialLimiter(3, 100, () => Date.parse("2026-10-10T10:00:00Z"));
    assert.deepEqual([t.take("a"), t.take("a"), t.take("a"), t.take("a")], [2, 1, 0, null]);
    assert.equal(t.take("b"), 2);
    assert.equal(t.remaining("a"), 0);
  });

  it("resets at the start of a new UTC day", () => {
    let now = Date.parse("2026-10-10T23:59:00Z");
    const t = new TrialLimiter(1, 100, () => now);
    assert.equal(t.take("a"), 0);
    assert.equal(t.take("a"), null);
    now = Date.parse("2026-10-11T00:01:00Z");
    assert.equal(t.take("a"), 0);
  });

  it("stops everyone once the instance cap is reached, and refunds failed runs", () => {
    const t = new TrialLimiter(3, 2, () => 0);
    assert.equal(t.take("a"), 2);
    assert.equal(t.take("b"), 2);
    assert.equal(t.take("c"), null);
    t.refund("b");
    assert.equal(t.take("c"), 2);
  });

  it("only accepts small inputs", () => {
    assert.equal(prepareTrialInput("warden/injection-scan", { text: "x".repeat(500) }).ok, true);
    assert.deepEqual(prepareTrialInput("warden/injection-scan", { text: "x".repeat(501) }), { ok: false, error: "Free calls take up to 500 characters of text." });
    assert.deepEqual(prepareTrialInput("tally/chain-snapshot", { blocks: 10 }), { ok: true, value: { blocks: 10 } });
    assert.equal(prepareTrialInput("tally/chain-snapshot", { blocks: 11 }).ok, false);
    assert.deepEqual(prepareTrialInput("tally/chain-snapshot", {}), { ok: true, value: { blocks: 10 } });
  });
});
