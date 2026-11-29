import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { trimTrailingSlashes } from "../src/url.ts";

describe("trimTrailingSlashes", () => {
  it("drops only trailing slashes, and stays fast on a long run of them", () => {
    assert.equal(trimTrailingSlashes("https://merxagent.com///"), "https://merxagent.com");
    assert.equal(trimTrailingSlashes("https://merxagent.com/api"), "https://merxagent.com/api");
    assert.equal(trimTrailingSlashes("/".repeat(100_000) + "x" + "/".repeat(100_000)), "/".repeat(100_000) + "x");
  });
});
