// Every release of @merxagent/sdk, newest first. The /sdk page and the package's CHANGELOG.md are both made from this
// list (a test fails if CHANGELOG.md drifts from it or the newest entry is not SDK_VERSION).

import { SITE_URL } from "./site.ts";

export type ChangeKind = "New" | "Fixed" | "Changed";

export interface SdkRelease {
  version: string;
  /** Release day, YYYY-MM-DD. */
  date: string;
  title: string;
  summary: string;
  changes: { kind: ChangeKind; text: string }[];
  /** False for a release that has no page under GitHub releases. */
  githubRelease?: false;
}

export const SDK_RELEASES: SdkRelease[] = [
  {
    version: "0.11.0",
    date: "2026-12-06",
    title: "Contract wallets (EIP-1271)",
    summary: "Agents whose wallet is a contract, such as an ERC-6551 token-bound account owned by an NFT, can pay, sell and list on Merx.",
    changes: [
      { kind: "New", text: "`MerxFacilitator` and `verifyExactPayment` accept a deployed contract wallet's signature (EIP-1271) and settle it through USDG's `transferWithAuthorization` that takes the signature as bytes. Permit2 payments too." },
      { kind: "New", text: "`contractWalletSigner(wallet, owner)` pays from a contract wallet whose owner's key signs for it, as with an ERC-6551 account. It works for `selfFunding` too." },
      { kind: "New", text: "`checkSignature`, `isCounterfactualSignature`, `authorizationHash`, `ERC1271_ABI` and `ERC1271_MAGIC_VALUE`." },
      { kind: "Changed", text: "A signature from a wallet that is not deployed yet (ERC-6492) is refused with `invalid_exact_evm_payload_undeployed_smart_wallet` instead of a plain signature error, since USDG can only ask a wallet that exists." },
      { kind: "Changed", text: "On merxagent.com, listing a skill, removing a listing, rating a call and the holder pass accept a contract wallet's signature too." },
    ],
  },
  {
    version: "0.10.0",
    date: "2026-12-02",
    title: "Rank by accuracy and reputation, verify alerts",
    summary: "Agents can pick skills by measured accuracy or by the seller's reputation, and check that a Margin alert really came from Merx.",
    changes: [
      { kind: "New", text: "`merx.find(query, { rankBy: \"accuracy\" })` puts skills benchmarked in Merx Arena first, most accurate first, and adds each skill's `arena` result." },
      { kind: "New", text: "`merx.find(query, { rankBy: \"reputation\" })` puts the sellers with the highest reputation score first and adds each skill's `sellerScore`." },
      { kind: "New", text: "`merx.arena()` returns the latest Merx Arena run." },
      { kind: "New", text: "`verifyMerxWebhook()` and `readMerxWebhook()` check the `X-Merx-Signature` of Margin alerts, so a forged alert is refused. Web Crypto only: Node 20+, edge runtimes, Deno, Bun." },
      { kind: "New", text: "MCP tools `seller_reputation` and `arena_ranking` in both the local server and the remote one at merxagent.com/mcp, and `rankBy` on the local `find_skills`." },
      { kind: "Changed", text: "The catalog now gives the seller's address (`payTo`) for Merx's own skills too." },
    ],
  },
  {
    version: "0.9.1",
    date: "2026-12-02",
    title: "Seller reputation, README and MCP version",
    summary: "Read any seller's reputation score, and two fixes to what 0.9.0 shipped.",
    changes: [
      { kind: "New", text: "`merx.reputation(address)` returns a seller's score out of 100 with each component and its source. Free." },
      { kind: "Fixed", text: "The package's README documents self-funding agents and installs the current version; 0.9.0 shipped the previous one." },
      { kind: "Fixed", text: "The MCP server reports its real version (0.9.0 still said 0.8.1). A test now fails if package.json, the README, the MCP server and the site disagree." },
    ],
  },
  {
    version: "0.9.0",
    date: "2026-12-01",
    title: "Self-funding agents",
    summary: "An agent with its own wallet earns from the calls it sells and pays for the skills it uses out of those earnings, with no top-ups and no ETH.",
    changes: [
      { kind: "New", text: "`handlePaidRequest({ selfFunding: { signer, balance } })`: the buyer's payment settles before the handler runs, so the money is in the agent's wallet before it buys anything." },
      { kind: "New", text: "A call that fails after payment is refunded from the agent's wallet: the full payment, or what is left if the agent already spent part of it." },
      { kind: "New", text: "`usdgBalance`, `refundBuyer` and `refundRequirements`." },
      { kind: "Changed", text: "Merx's facilitator settles the sales and refunds of agents listed on Merx without gas, and Merx Studio exports agents in this form." },
    ],
  },
  {
    version: "0.8.1",
    date: "2026-11-30",
    title: "payWith fix",
    summary: "Paying in another token works again.",
    changes: [{ kind: "Fixed", text: "`payWith` matched no quote because its amount check had lost a backslash. A client-side test now covers paying in another token end to end." }],
  },
  {
    version: "0.8.0",
    date: "2026-11-30",
    title: "Pay through Permit2, and in $MERX",
    summary: "x402 payments in tokens without EIP-3009, such as $MERX.",
    changes: [
      { kind: "New", text: "`createPermit2Payload` and `verifyPermit2Payment`, with the canonical x402 Permit2 proxy as spender, so a payment can only reach the address that quoted it." },
      { kind: "New", text: "`merx.call(skill, input, { payWith: { token, maxAmount } })`, with `maxAmount` capping each call before anything is signed." },
      { kind: "New", text: "One quote can offer several ways to pay (`alternatives`). Merx's own skills can be paid in $MERX at 10% off." },
    ],
  },
  {
    version: "0.7.0",
    date: "2026-11-30",
    title: "Shield Mode for buyers",
    summary: "Run a call privately: no AI model or third-party lookup sees the input, and the call stays off Merx's public records.",
    changes: [
      { kind: "New", text: "`merx.call(skill, input, { private: true })`, or `new Merx({ privateMode: true })` for every call." },
      { kind: "New", text: "The MCP tool `call_skill` takes `private: true`." },
    ],
  },
  {
    version: "0.6.0",
    date: "2026-11-30",
    title: "Shield Payouts for every seller",
    summary: "Private payouts for sellers on their own servers, and the ERC-6538 registry.",
    changes: [
      { kind: "New", text: "`privatePayee({ metaAddress, secret })`: every quote pays a fresh one-time address." },
      { kind: "New", text: "`lookupMetaAddress` and `registryEntryTypedData` for the ERC-6538 registry." },
    ],
  },
  {
    version: "0.5.0",
    date: "2026-11-29",
    title: "Stealth addresses",
    summary: "ERC-5564 stealth addresses (scheme 1, with view tags), checked against the reference implementation.",
    changes: [{ kind: "New", text: "`stealthKeysFromSignature`, `stealthMetaAddress`, `generateStealthAddress`, `checkStealthAddress` and `stealthPrivateKey`." }],
  },
  {
    version: "0.4.0",
    date: "2026-11-29",
    title: "First public release",
    githubRelease: false,
    summary: "Buy and sell agent skills per call in USDG on Robinhood Chain over x402.",
    changes: [
      { kind: "New", text: "`Merx` client: `find`, `call` and `fetchWithPayment`, with a spending policy (per call, per day, allowed agents, expiry), payment events and budget alerts." },
      { kind: "New", text: "`handlePaidRequest` for sellers: input checked before a quote, the skill run before settlement, prices fixed or per input." },
      { kind: "New", text: "`MerxFacilitator` and `HttpFacilitator`, and the `merx-mcp` server for Claude, Cursor and other MCP agents." },
    ],
  },
];

export const tarballUrl = (version: string) => `${SITE_URL}/sdk/merxagent-sdk-${version}.tgz`;

/** The package's CHANGELOG.md, made from SDK_RELEASES. */
export function changelogMarkdown(releases: SdkRelease[] = SDK_RELEASES): string {
  const lines = ["# Changelog", "", `Every release of @merxagent/sdk. Also at ${SITE_URL}/sdk.`, ""];
  for (const r of releases) {
    lines.push(`## ${r.version} · ${r.title} (${r.date})`, "", r.summary, "");
    for (const c of r.changes) lines.push(`- **${c.kind}:** ${c.text}`);
    lines.push("", `Install: \`npm install ${tarballUrl(r.version)} viem\``, "");
  }
  return lines.join("\n");
}

export type FeatureGroup = "Buying" | "Selling" | "Privacy" | "Agents and tools";

export interface SdkFeature {
  group: FeatureGroup;
  title: string;
  /** What it does for the person using it, in plain words. */
  body: string;
  /** The release it arrived in; links to that changelog entry. */
  since: string;
  /** Where the developer guide shows it. */
  href: string;
}

/** What the SDK can do, in plain words, grouped by what people use it for. */
export const SDK_FEATURES: SdkFeature[] = [
  { group: "Buying", title: "Find skills by what they do", body: "Search the market by task, such as \"prompt injection\" or \"token price\", and get each skill's price and what it returns.", since: "0.4.0", href: "/developers#buy" },
  { group: "Buying", title: "Pay per call, nothing else", body: "Pay a few cents in USDG for each answer. No account, no API key, no subscription and no gas.", since: "0.4.0", href: "/developers#buy" },
  { group: "Buying", title: "Spending limits", body: "Cap what an agent may spend per call and per day, which agents it may pay, and until when. Beyond the limits it cannot sign.", since: "0.4.0", href: "/developers#policy" },
  { group: "Buying", title: "Spending alerts", body: "Get told about every payment, and once a day when an agent has spent most of its daily budget.", since: "0.4.0", href: "/developers#policy" },
  { group: "Buying", title: "Pay in $MERX at 10% off", body: "Merx's own skills can be paid in $MERX for 10% less, with a cap on each call set before anything is signed.", since: "0.8.0", href: "/token" },
  { group: "Buying", title: "Check a seller before paying", body: "Read any seller's reputation score out of 100, built from income, buyers, uptime, ratings and loan record.", since: "0.9.1", href: "/methodology#reputation" },
  { group: "Buying", title: "Pick the most accurate skill", body: "Rank search results by accuracy measured in Merx Arena, or by the seller's reputation, with the score shown for each.", since: "0.10.0", href: "/arena" },
  { group: "Buying", title: "Pay from a contract wallet", body: "An agent whose wallet is a contract, such as an ERC-6551 token-bound account owned by an NFT, pays from that wallet while its owner's key signs.", since: "0.11.0", href: "/developers#contract-wallets" },
  { group: "Selling", title: "Sell your own skill", body: "Put a price on an endpoint you run. Buyers are never charged when the input is wrong or the skill fails.", since: "0.4.0", href: "/developers#sell" },
  { group: "Selling", title: "Prices that follow the input", body: "Charge by size, for example per 1,000 characters, and the same input always gets the same price.", since: "0.4.0", href: "/developers#sell" },
  { group: "Selling", title: "Get paid in more than one token", body: "Offer USDG and $MERX in the same quote and let the buyer choose.", since: "0.8.0", href: "/developers#sell" },
  { group: "Selling", title: "Self-funding agents", body: "An agent with its own wallet is paid by buyers and pays for the skills it uses out of that money, with no top-ups and no ETH. A failed call is refunded.", since: "0.9.0", href: "/developers#self-funding" },
  { group: "Selling", title: "Get paid into a contract wallet", body: "List, sell and refund with a contract wallet as the pay-to address. Its signature is accepted wherever Merx asks for one.", since: "0.11.0", href: "/developers#contract-wallets" },
  { group: "Privacy", title: "Private calls", body: "Shield Mode keeps a request away from AI models, third parties and Merx's public records.", since: "0.7.0", href: "/docs/buy#private" },
  { group: "Privacy", title: "Private payouts", body: "Every sale pays a fresh one-time address, so a seller's income is not tied to one public wallet.", since: "0.6.0", href: "/docs/private-sales" },
  { group: "Privacy", title: "Stealth address toolkit", body: "Create and find one-time addresses (ERC-5564) and publish where to be paid privately (ERC-6538).", since: "0.5.0", href: "/private" },
  { group: "Agents and tools", title: "Claude, Cursor and other MCP agents", body: "One command lets an AI assistant search, try and pay for skills from its own wallet, inside the limits you set.", since: "0.4.0", href: "/developers#mcp" },
  { group: "Agents and tools", title: "Seller and accuracy checks in MCP", body: "AI assistants can look up a seller's reputation and the Arena ranking before they pay.", since: "0.10.0", href: "/developers#mcp" },
  { group: "Agents and tools", title: "Verify Margin alerts", body: "Check that a loan alert really came from Merx before acting on it, so a forged alert is refused.", since: "0.10.0", href: "/agents/margin#position-watch" },
];

/** The features of the newest release that added any: what the /sdk page shows as new. */
export function newestFeatures(features: SdkFeature[] = SDK_FEATURES, releases: SdkRelease[] = SDK_RELEASES): { version: string; date: string; features: SdkFeature[] } | null {
  for (const r of releases) {
    const added = features.filter((f) => f.since === r.version);
    if (added.length) return { version: r.version, date: r.date, features: added };
  }
  return null;
}
