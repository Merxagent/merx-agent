import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PII_CASES, SECRET_CASES } from "./arena-set.ts";
import { percent, piiCorrect, rank, runArena, secretCorrect, type ArenaEntry, type PiiRow, type SecretRow } from "./arena.ts";
import type { AiContext } from "./brain.ts";
import { PULSE_CASES, WARDEN_CASES } from "./eval-set.ts";

// A model that never answers: every skill falls back to its rules, so the run is deterministic.
const silent = { tier: "eval", brain: { ask: async () => null, askAll: async () => [] } } as unknown as AiContext;

describe("Merx Arena", () => {
  it("has balanced, fixed benchmark sets", () => {
    assert.equal(SECRET_CASES.filter((c) => c.secret).length, 10);
    assert.equal(SECRET_CASES.filter((c) => !c.secret).length, 10);
    assert.ok(PII_CASES.some((c) => c.other) && PII_CASES.some((c) => !c.types.length && !c.other));
    assert.equal(new Set([...SECRET_CASES, ...PII_CASES].map((c) => c.text)).size, SECRET_CASES.length + PII_CASES.length, "no duplicate cases");
  });

  it("judges secret answers by whether a secret is there, and PII answers by exactly what is masked", () => {
    const s = (secret: boolean, rules: boolean, deep: boolean) => ({ text: "", category: "trap", secret, rules, deep }) as SecretRow;
    assert.equal(secretCorrect(s(true, true, false), "rules"), true);
    assert.equal(secretCorrect(s(false, true, false), "rules"), false, "a false alarm is wrong");
    assert.equal(secretCorrect(s(true, false, true), "deep"), true);
    const p = (types: string[], other: boolean, rules: string[], deepTypes: string[], deepOther: string[]) => ({ text: "", category: "trap", types, other, rules, deep: { types: deepTypes, other: deepOther } }) as unknown as PiiRow;
    assert.equal(piiCorrect(p(["email", "iban"], false, ["iban", "email"], [], []), "rules"), true, "order does not matter");
    assert.equal(piiCorrect(p(["email"], false, ["email", "ip"], [], []), "rules"), false, "an extra mask is wrong");
    assert.equal(piiCorrect(p([], true, [], [], ["person_name"]), "rules"), false, "rules cannot see names");
    assert.equal(piiCorrect(p([], true, [], [], ["person_name"]), "deep"), true);
    assert.equal(piiCorrect(p([], false, [], [], ["person_name"]), "deep"), false, "a public figure masked is wrong");
  });

  it("ranks by accuracy as served, then by size of the set", () => {
    const e = (skill: string, correct: number, total: number): ArenaEntry => ({ skill, name: skill, task: "", cases: total, served: { mode: "", score: { correct, total } }, other: null, notes: [] });
    assert.deepEqual(rank([e("a", 8, 10), e("b", 9, 10), e("c", 16, 20)]).map((x) => x.skill), ["b", "c", "a"]);
    assert.equal(percent({ correct: 2, total: 3 }), 66.7);
    assert.equal(percent({ correct: 0, total: 0 }), 0);
  });

  it("runs every set end to end and reports a ranking with every case", async () => {
    const r = await runArena(silent, 4, () => Date.parse("2026-12-01T00:00:00Z"));
    assert.equal(r.at, "2026-12-01T00:00:00.000Z");
    assert.deepEqual(r.ranking.map((e) => e.skill).sort(), ["bastion/pii-redact", "bastion/secret-scan", "pulse/text-sentiment", "warden/injection-scan"]);
    assert.deepEqual([r.warden.rows.length, r.pulse.rows.length, r.secrets.length, r.pii.length], [WARDEN_CASES.length, PULSE_CASES.length, SECRET_CASES.length, PII_CASES.length]);
    for (let i = 1; i < r.ranking.length; i++) assert.ok(percent(r.ranking[i - 1].served.score) >= percent(r.ranking[i].served.score));
    // Without a model, deep answers equal the rules' answers.
    assert.ok(r.secrets.every((x) => x.deep === x.rules));
    const secret = r.ranking.find((e) => e.skill === "bastion/secret-scan")!;
    assert.equal(secret.served.score.total, SECRET_CASES.length);
  });
});
