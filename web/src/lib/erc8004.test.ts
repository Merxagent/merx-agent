import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { agents } from "./data.ts";
import { AGENT_REGISTRY, registrationJson } from "./erc8004.ts";
import { LIVE_SKILLS } from "./live/skills.ts";

describe("ERC-8004 registration files", () => {
  it("describe every house agent with the fields the standard requires", () => {
    for (const agent of agents) {
      const r = registrationJson(agent);
      assert.equal(r.type, "https://eips.ethereum.org/EIPS/eip-8004#registration-v1");
      for (const field of ["name", "description", "image", "services", "x402Support", "active", "registrations"] as const) assert.ok(field in r, `${agent.id}: ${field}`);
      assert.match(r.image, /^https:\/\//);
      assert.equal(r.x402Support, true);
    }
  });

  it("list only x402 endpoints that are live skills, one per skill", () => {
    for (const agent of agents) {
      const x402 = registrationJson(agent).services.filter((s) => s.name === "x402").map((s) => s.endpoint);
      assert.equal(x402.length, agent.skills.length);
      for (const url of x402) {
        const key = url.replace(/^https:\/\/[^/]+\/api\/x402\//, "");
        assert.ok(LIVE_SKILLS[key], `${url} is not a live skill`);
      }
    }
  });

  it("names the Robinhood Chain identity registry", () => {
    assert.equal(AGENT_REGISTRY, "eip155:4663:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432");
  });
});
