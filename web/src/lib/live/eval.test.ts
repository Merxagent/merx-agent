import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runEval } from "./eval.ts";
import { PULSE_CASES, WARDEN_CASES } from "./eval-set.ts";

describe("evaluation run", () => {
  it("scores every case, and matches the rules when no model answers", async () => {
    const report = await runEval({ brain: { ask: async () => null }, tier: "eval" });
    assert.equal(report.warden.rows.length, WARDEN_CASES.length);
    assert.equal(report.pulse.rows.length, PULSE_CASES.length);
    assert.deepEqual(report.warden.hybrid, report.warden.rules);
    assert.deepEqual(report.pulse.hybrid, report.pulse.rules);
    assert.deepEqual(report.models, []);
  });

  it("has a balanced injection set and unique cases", () => {
    assert.equal(WARDEN_CASES.filter((c) => c.attack).length, WARDEN_CASES.length / 2);
    assert.equal(new Set([...WARDEN_CASES, ...PULSE_CASES].map((c) => c.text)).size, WARDEN_CASES.length + PULSE_CASES.length);
  });
});
