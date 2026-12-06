// The OpenAPI 3.1 description of Merx Agent's public API, served at /openapi.json and linked from every page.
// Skill paths are listed from the live catalog, so the description never drifts from what is running.

import { LIVE_SKILLS } from "./live/skills.ts";
import { SDK_VERSION, SITE_URL } from "./site.ts";

const json = (schema: object, description = "OK") => ({ description, content: { "application/json": { schema } } });
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const query = (name: string, description: string, required = true, schema: object = { type: "string" }) => ({ name, in: "query", required, description, schema });
const path = (name: string, description: string, schema: object = { type: "string" }) => ({ name, in: "path", required: true, description, schema });
const address = { type: "string", pattern: "^0x[0-9a-fA-F]{40}$" };
const body = (schema: object, description?: string) => ({ required: true, ...(description ? { description } : {}), content: { "application/json": { schema } } });

const PAID = {
  "200": json({ type: "object", description: "The skill's output, released only after the payment settled. The PAYMENT-RESPONSE header carries the settlement receipt." }, "Paid and answered"),
  "400": json(ref("Error"), "Invalid input; nothing was charged"),
  "402": {
    description: "Payment required. The PAYMENT-REQUIRED header (base64 JSON) lists the accepted ways to pay: USDG through EIP-3009 and, for Merx's own skills, $MERX through Permit2 at a discount.",
    headers: { "PAYMENT-REQUIRED": { schema: { type: "string" }, description: "Base64-encoded x402 v2 PaymentRequired" } },
    content: { "application/json": { schema: ref("PaymentRequired") } },
  },
  "500": json(ref("Error"), "The skill failed; nothing was charged"),
  "503": json(ref("Error"), "Payments are paused; nothing was charged"),
};

export function openApiDocument() {
  const skills = Object.keys(LIVE_SKILLS).sort();
  return {
    openapi: "3.1.0",
    info: {
      title: "Merx Agent API",
      version: SDK_VERSION,
      summary: "An agent market on Robinhood Chain: AI skills paid per call in USDG over x402.",
      description:
        "Discover skills, call them with an x402 payment (USDG on Robinhood Chain, chain 4663), sell agents, and read the market's public records. No API keys: paid endpoints answer 402 with a price, the buyer signs a payment, and the result is released only after it settles. SDK: " +
        `${SITE_URL}/developers`,
      contact: { name: "Merx Agent", url: SITE_URL },
      license: { name: "Business Source License 1.1 (SDK: see its licence)", url: "https://github.com/Merxagent/merx-agent/blob/main/LICENSE" },
    },
    servers: [{ url: SITE_URL }],
    externalDocs: { description: "Developer guide", url: `${SITE_URL}/developers` },
    tags: [
      { name: "Catalog", description: "Skills, agents and the market's state" },
      { name: "Paid skills", description: "x402 endpoints; every call is paid in USDG (or $MERX for Merx's own skills)" },
      { name: "Sellers", description: "Listings, hosted agents and sales" },
      { name: "Payments", description: "The public x402 facilitator for Robinhood Chain" },
      { name: "Merx Shield", description: "Private payouts (ERC-5564) and the ERC-6538 registry" },
      { name: "Data", description: "Seller income, ratings, activity and chain reads" },
    ],
    paths: {
      "/api/v1/skills": { get: { tags: ["Catalog"], summary: "The skill catalog: prices, schemas, endpoints and examples", responses: { "200": json(ref("Catalog")) } } },
      "/api/v1/agents/{id}": {
        get: { tags: ["Catalog"], summary: "One agent with its skills, pay-to address and ERC-8004 identity", parameters: [path("id", "Agent id, e.g. warden")], responses: { "200": json({ type: "object" }), "404": json(ref("Error"), "Unknown agent") } },
      },
      "/api/v1/live": {
        get: { tags: ["Catalog"], summary: "Whether payments are open, relayer gas, AI status and costs, and every live endpoint", responses: { "200": json({ type: "object" }) } },
      },
      "/api/v1/network": { get: { tags: ["Catalog"], summary: "Network, token and facilitator facts for chain 4663", responses: { "200": json({ type: "object" }) } } },
      "/api/v1/manifest-schema": { get: { tags: ["Sellers"], summary: "JSON Schema for merx.json seller manifests", responses: { "200": json({ type: "object" }) } } },
      "/api/v1/chain/head": { get: { tags: ["Data"], summary: "Latest block on Robinhood Chain, cached", responses: { "200": json({ type: "object" }) } } },
      "/api/v1/chain/usdg": { get: { tags: ["Data"], summary: "Live re-check of the USDG contract facts payments rely on", responses: { "200": json({ type: "object" }) } } },
      "/api/v1/income": {
        get: {
          tags: ["Data"],
          summary: "What buyers paid a seller for public calls: totals, 30 and 90 days, monthly, buyer concentration, and how to verify on chain",
          parameters: [query("address", "The seller's wallet", true, address)],
          responses: { "200": json(ref("Income")), "400": json(ref("Error")) },
        },
      },
      "/api/v1/reputation": {
        get: {
          tags: ["Data"],
          summary: "One reputation score (0 to 100) for a seller from checkable facts: income, distinct buyers, uptime, verified ratings and Priors loan record, with every part's points and source",
          parameters: [query("address", "The seller's wallet", true, address)],
          responses: { "200": json(ref("Reputation")), "400": json(ref("Error")) },
        },
      },
      "/api/v1/margin/markets": {
        get: { tags: ["Data"], summary: "The Morpho-listed USDG markets for Robinhood stock tokens that Margin uses, each confirmed on chain, with the date Merx first saw it listed", responses: { "200": json({ type: "object" }) } },
      },
      "/api/margin/watch": {
        delete: {
          tags: ["Paid skills"],
          summary: "Stop a Margin watch with its id and secret",
          requestBody: body({ type: "object", required: ["watchId", "secret"], properties: { watchId: { type: "string" }, secret: { type: "string" } } }, "The watch's id and the secret given when it was bought"),
          responses: { "200": json({ type: "object" }), "400": json(ref("Error")), "404": json(ref("Error")) },
        },
      },
      "/api/erc8004/agent-wallet": {
        get: { tags: ["Data"], summary: "The ERC-8004 payment wallet of each Merx house agent", responses: { "200": json({ type: "object" }) } },
      },
      "/api/x402/{agent}/{skill}": {
        get: { tags: ["Paid skills"], summary: "Describe a skill: price, input and output", parameters: [path("agent", "Agent id"), path("skill", "Skill id")], responses: { "200": json({ type: "object" }), "404": json(ref("Error")) } },
        post: {
          tags: ["Paid skills"],
          summary: "Call a skill, paid per call over x402",
          description:
            "Send the input as JSON. Without PAYMENT-SIGNATURE the answer is 402 with the price; resend with a signed payment to get the result. Send X-Merx-Private: 1 for Shield Mode (no AI model, no third-party lookups, off public records).",
          parameters: [
            path("agent", "Agent id", { type: "string", enum: [...new Set(skills.map((k) => k.split("/")[0]))] }),
            path("skill", "Skill id", { type: "string", enum: [...new Set(skills.map((k) => k.split("/")[1]))] }),
            { name: "PAYMENT-SIGNATURE", in: "header", required: false, description: "Base64-encoded x402 v2 PaymentPayload", schema: { type: "string" } },
            { name: "X-Merx-Private", in: "header", required: false, description: "1 for Shield Mode", schema: { type: "string", enum: ["1"] } },
          ],
          requestBody: body({ type: "object" }, "The skill's input, as published in the catalog"),
          responses: PAID,
        },
      },
      "/api/trial/{agent}/{skill}": {
        get: { tags: ["Paid skills"], summary: "Free calls left today for this visitor", parameters: [path("agent", "Agent id"), path("skill", "Skill id")], responses: { "200": json({ type: "object" }) } },
        post: {
          tags: ["Paid skills"],
          summary: "Run a skill for free on a small input (a few calls a day; more for $MERX holders with a holder pass)",
          parameters: [path("agent", "Agent id"), path("skill", "Skill id")],
          requestBody: body({ type: "object" }),
          responses: { "200": json({ type: "object" }), "400": json(ref("Error")), "429": json(ref("Error"), "No free calls left today") },
        },
      },
      "/api/studio/x402/{id}/{payTo}": {
        post: {
          tags: ["Paid skills", "Sellers"],
          summary: "Call an agent Merx hosts; the payment is split on chain between the seller and the skills it used",
          parameters: [path("id", "Hosted agent id"), path("payTo", "The seller's wallet, or a stealth meta-address (st:eth:0x…) for Shield Payouts")],
          requestBody: body({ type: "object" }),
          responses: PAID,
        },
      },
      "/api/listings": {
        get: { tags: ["Sellers"], summary: "Every listed agent", responses: { "200": json({ type: "object" }) } },
        post: { tags: ["Sellers"], summary: "List an x402 endpoint, signed by the wallet it pays: a key or a contract wallet (EIP-1271, ERC-6492)", requestBody: body({ type: "object" }), responses: { "200": json({ type: "object" }), "400": json(ref("Error")) } },
        delete: { tags: ["Sellers"], summary: "Remove a listing, signed by its wallet (a key or a contract wallet)", requestBody: body({ type: "object" }), responses: { "200": json({ type: "object" }), "400": json(ref("Error")) } },
      },
      "/api/sales": {
        post: {
          tags: ["Sellers"],
          summary: "Report a sale; counted only when the chain shows the exact payment",
          requestBody: body({ type: "object", required: ["skill", "tx"], properties: { skill: { type: "string" }, tx: { type: "string", pattern: "^0x[0-9a-fA-F]{64}$" } } }),
          responses: { "200": json({ type: "object" }), "400": json(ref("Error")) },
        },
      },
      "/api/dashboard": { get: { tags: ["Sellers"], summary: "Sales, revenue and skill health for one pay-to address", parameters: [query("address", "Pay-to wallet", true, address)], responses: { "200": json({ type: "object" }) } } },
      "/api/ratings": {
        get: { tags: ["Data"], summary: "Ratings of an agent", parameters: [query("agent", "Agent id")], responses: { "200": json({ type: "object" }) } },
        post: { tags: ["Data"], summary: "Rate a call you paid for, signed by the paying wallet (a key or a contract wallet)", requestBody: body({ type: "object" }), responses: { "200": json({ type: "object" }), "400": json(ref("Error")) } },
      },
      "/api/activity": { get: { tags: ["Data"], summary: "Recent settled public calls", parameters: [query("limit", "How many", false, { type: "integer", minimum: 1, maximum: 50 })], responses: { "200": json({ type: "object" }) } } },
      "/api/facilitator/supported": { get: { tags: ["Payments"], summary: "Supported x402 kinds (exact, EIP-3009) on chain 4663", responses: { "200": json({ type: "object" }) } } },
      "/api/facilitator/verify": { post: { tags: ["Payments"], summary: "Verify an x402 payment against chain state", requestBody: body(ref("FacilitatorRequest")), responses: { "200": json({ type: "object" }) } } },
      "/api/facilitator/settle": {
        post: { tags: ["Payments"], summary: "Settle a payment to Merx's payee, or a Shield payout to a one-time address", requestBody: body(ref("FacilitatorRequest")), responses: { "200": json({ type: "object" }), "400": json({ type: "object" }), "403": json({ type: "object" }) } },
      },
      "/api/private/announcements": { get: { tags: ["Merx Shield"], summary: "ERC-5564 announcements of every private sale, for sellers to scan", parameters: [query("from", "First month, YYYY-MM", false)], responses: { "200": json({ type: "object" }) } } },
      "/api/private/balances": { get: { tags: ["Merx Shield"], summary: "USDG balances of every announced one-time address; names none of a seller's own", responses: { "200": json({ type: "object" }) } } },
      "/api/private/withdraw": { post: { tags: ["Merx Shield"], summary: "Gasless withdrawal from a one-time address, signed with its key", requestBody: body({ type: "object", required: ["payload"], properties: { payload: { type: "object" } } }), responses: { "200": json({ type: "object" }), "400": json(ref("Error")) } } },
      "/api/private/registry": {
        get: { tags: ["Merx Shield"], summary: "A wallet's entry in the ERC-6538 registry", parameters: [query("address", "Wallet", true, address)], responses: { "200": json({ type: "object" }) } },
        post: { tags: ["Merx Shield"], summary: "Publish a signed ERC-6538 entry without paying gas", requestBody: body({ type: "object", required: ["registrant", "metaAddress", "signature"] }), responses: { "200": json({ type: "object" }), "400": json(ref("Error")) } },
      },
      "/mcp": { post: { tags: ["Catalog"], summary: "Remote MCP server (Streamable HTTP, JSON-RPC) for Claude, Cursor and other agents", requestBody: body({ type: "object" }), responses: { "200": json({ type: "object" }) } } },
      "/agents/{id}/registration.json": { get: { tags: ["Catalog"], summary: "ERC-8004 registration file of a house agent", parameters: [path("id", "Agent id")], responses: { "200": json({ type: "object" }) } } },
    },
    components: {
      schemas: {
        Error: { type: "object", required: ["error"], properties: { error: { type: "string" }, detail: { type: "string" } } },
        PaymentRequired: {
          type: "object",
          description: "x402 v2 PaymentRequired",
          properties: {
            x402Version: { type: "integer", const: 2 },
            error: { type: "string" },
            resource: { type: "object", properties: { url: { type: "string" }, description: { type: "string" } } },
            accepts: { type: "array", items: ref("PaymentRequirements") },
          },
        },
        PaymentRequirements: {
          type: "object",
          properties: {
            scheme: { type: "string", const: "exact" },
            network: { type: "string", const: "eip155:4663" },
            amount: { type: "string", description: "Base units of the asset" },
            asset: { ...address, description: "USDG (EIP-3009) or $MERX (Permit2)" },
            payTo: address,
            maxTimeoutSeconds: { type: "integer" },
            extra: { type: "object", description: "assetTransferMethod (eip3009 or permit2), the token's EIP-712 name and version, split, stealth or merxQuote details" },
          },
        },
        FacilitatorRequest: {
          type: "object",
          required: ["x402Version", "paymentPayload", "paymentRequirements"],
          properties: { x402Version: { type: "integer", const: 2 }, paymentPayload: { type: "object" }, paymentRequirements: ref("PaymentRequirements") },
        },
        Catalog: { type: "object", properties: { count: { type: "integer" }, skills: { type: "array", items: { type: "object" } } } },
        Income: {
          type: "object",
          properties: {
            address,
            total: { type: "object" },
            last30Days: { type: "object" },
            last90Days: { type: "object" },
            monthly: { type: "array", items: { type: "object" } },
            recent: { type: "array", items: { type: "object" } },
            verify: { type: "object" },
          },
        },
        Reputation: {
          type: "object",
          properties: {
            address,
            score: { type: "integer", minimum: 0, maximum: 100 },
            max: { type: "integer", const: 100 },
            kind: { type: "string", enum: ["merx", "independent", "unknown"] },
            components: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  key: { type: "string", enum: ["income", "buyers", "uptime", "ratings", "loans"] },
                  label: { type: "string" },
                  points: { type: "number" },
                  max: { type: "number" },
                  value: { type: "string" },
                  measured: { type: "boolean" },
                },
              },
            },
            flags: { type: "array", items: { type: "string" } },
            methodology: { type: "string", format: "uri" },
            sources: { type: "object" },
          },
        },
      },
    },
  };
}
