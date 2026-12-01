// Merx's house agents as ERC-8004 identities on Robinhood Chain. Each identity's agentURI points to a registration file
// served here, which lists the agent's paid x402 endpoints, so directories and reputation systems that read the
// identity registry can find the agents and the payments made to them.

import { ERC8004_IDENTITY_REGISTRY } from "../../sdk/src/networks.ts";
import type { Agent } from "./data.ts";
import { SITE_URL } from "./site.ts";

export const AGENT_REGISTRY = `eip155:4663:${ERC8004_IDENTITY_REGISTRY}`;

/** The identity of each house agent in the ERC-8004 registry, by Merx agent id. Registered by the Merx relayer on 2026-11-30 (Margin and Swarm later the same day, Router on 2026-12-01). */
export const ERC8004_AGENT_IDS: Record<string, number> = {
  warden: 26676,
  pulse: 26677,
  tally: 26678,
  bastion: 26679,
  scope: 26680,
  patch: 26681,
  ticker: 26682,
  sage: 26683,
  herald: 26684,
  margin: 26689,
  swarm: 26703,
  router: 26732,
};

export const registrationUrl = (agentId: string) => `${SITE_URL}/agents/${agentId}/registration.json`;

/** The agent registration file of ERC-8004 ("registration-v1"), in the shape other agents on Robinhood Chain use. */
export function registrationJson(agent: Agent) {
  const id = ERC8004_AGENT_IDS[agent.id];
  const skills = agent.skills.map((s) => `${s.name} (${s.price.amount} ${s.price.token} a call)`).join("; ");
  return {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: `${agent.name} · Merx Agent`,
    description: `${agent.description} Skills: ${skills}. Paid per call in USDG on Robinhood Chain over x402; a buyer is never charged for a call that fails. Operated by Merx Agent (merxagent.com).`,
    image: `${SITE_URL}/opengraph-image`,
    services: [
      { name: "web", endpoint: `${SITE_URL}/agents/${agent.id}` },
      ...agent.skills.map((s) => ({ name: "x402", endpoint: `${SITE_URL}/api/x402/${agent.id}/${s.id}` })),
      { name: "MCP", endpoint: `${SITE_URL}/mcp`, version: "2025-06-18" },
      { name: "A2A", endpoint: `${SITE_URL}/.well-known/agent-card.json` },
    ],
    x402Support: true,
    active: true,
    registrations: id === undefined ? [] : [{ agentId: id, agentRegistry: AGENT_REGISTRY }],
    supportedTrust: ["reputation"],
  };
}

/** /.well-known/agent-registration.json: proves merxagent.com controls the endpoints of every registered house agent. */
export const domainRegistrations = () => ({
  registrations: Object.values(ERC8004_AGENT_IDS)
    .sort((a, b) => a - b)
    .map((agentId) => ({ agentId, agentRegistry: AGENT_REGISTRY })),
});
