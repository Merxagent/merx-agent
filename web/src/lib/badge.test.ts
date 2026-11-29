import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { badgeSvg, badgeValue, textWidth } from "./badge.ts";

describe("badge", () => {
  it("shows real buyers once there are any, otherwise the price", () => {
    assert.deepEqual(badgeValue(0, 0.002), { value: "live · 0.002 USDG/call", tone: "idle" });
    assert.deepEqual(badgeValue(1, "0.5"), { value: "1 buyer · 30d", tone: "live" });
    assert.deepEqual(badgeValue(12, 0.002), { value: "12 buyers · 30d", tone: "live" });
  });

  it("escapes text and sizes both halves", () => {
    const svg = badgeSvg("merx", `<b>&"x"`);
    assert.ok(svg.includes("&lt;b&gt;&amp;&quot;x&quot;"));
    assert.ok(!svg.includes("<b>"));
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="20"/);
    assert.ok(textWidth("12 buyers · 30d") > textWidth("1 buyer"));
  });
});
