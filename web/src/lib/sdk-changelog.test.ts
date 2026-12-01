import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { changelogMarkdown, SDK_RELEASES } from "./sdk-changelog.ts";
import { SDK_VERSION } from "./site.ts";

const semver = (v: string) => v.split(".").map(Number);
const newer = (a: string, b: string) => {
  const [x, y] = [semver(a), semver(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

describe("SDK changelog", () => {
  it("starts with the version the site offers", () => {
    assert.equal(SDK_RELEASES[0].version, SDK_VERSION);
  });

  it("lists each version once, newest first, with dates that never go forward", () => {
    for (let i = 1; i < SDK_RELEASES.length; i++) {
      assert.ok(newer(SDK_RELEASES[i - 1].version, SDK_RELEASES[i].version), `${SDK_RELEASES[i - 1].version} before ${SDK_RELEASES[i].version}`);
      assert.ok(SDK_RELEASES[i - 1].date >= SDK_RELEASES[i].date);
    }
    for (const r of SDK_RELEASES) {
      assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(r.changes.length > 0);
    }
  });

  it("offers a download for every release it lists", () => {
    for (const r of SDK_RELEASES) assert.ok(existsSync(new URL(`../../public/sdk/merxagent-sdk-${r.version}.tgz`, import.meta.url)), r.version);
  });

  it("matches the package's CHANGELOG.md", () => {
    assert.equal(readFileSync(new URL("../../sdk/CHANGELOG.md", import.meta.url), "utf8"), changelogMarkdown());
  });
});

describe("SDK features", () => {
  it("each feature arrived in a listed release, and titles are unique", async () => {
    const { SDK_FEATURES } = await import("./sdk-changelog.ts");
    const versions = new Set(SDK_RELEASES.map((r) => r.version));
    for (const f of SDK_FEATURES) assert.ok(versions.has(f.since), `${f.title}: ${f.since}`);
    assert.equal(new Set(SDK_FEATURES.map((f) => f.title)).size, SDK_FEATURES.length);
  });

  it("shows the newest release that added features, skipping releases that only fixed things", async () => {
    const { newestFeatures, SDK_FEATURES } = await import("./sdk-changelog.ts");
    assert.equal(newestFeatures()?.version, SDK_RELEASES.find((r) => SDK_FEATURES.some((f) => f.since === r.version))?.version);
    const patch = { ...SDK_RELEASES[0], version: "9.9.9" };
    assert.equal(newestFeatures(SDK_FEATURES, [patch, ...SDK_RELEASES])?.version, newestFeatures()?.version);
    assert.equal(newestFeatures([], SDK_RELEASES), null);
  });
});
