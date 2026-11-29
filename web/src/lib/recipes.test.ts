import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { skillByKey } from "./data.ts";
import { RECIPES, recipeCost } from "./recipes.ts";

describe("recipes", () => {
  it("only use skills that exist, and every call in the code is a listed step", () => {
    for (const r of RECIPES) {
      for (const s of r.steps) assert.ok(skillByKey[s.skill], `${r.id}: ${s.skill} is not in the catalog`);
      const called = [...r.code.matchAll(/merx\.call\("([a-z-]+\/[a-z-]+)"/g)].map((m) => m[1]);
      assert.deepEqual([...new Set(called)].sort(), r.steps.map((s) => s.skill).sort(), `${r.id}: code and steps differ`);
    }
  });

  it("prices a run from the catalog", () => {
    const vet = RECIPES.find((r) => r.id === "vet-a-token")!;
    assert.equal(recipeCost(vet), 0.014);
    assert.ok(RECIPES.every((r) => recipeCost(r) > 0 && recipeCost(r) < 0.05));
  });

  it("has unique ids", () => {
    assert.equal(new Set(RECIPES.map((r) => r.id)).size, RECIPES.length);
  });
});
