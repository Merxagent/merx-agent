// The Merx Agent roadmap, shown on the home page and on /roadmap. Live items link to where they can be checked.

import { MERX_REGISTRY, MERX_SPLITTER } from "./contracts.ts";
import { agents, listedSkills } from "./data.ts";
import { CONTRACT_ADDRESS, GITHUB_URL, TOKEN_SYMBOL } from "./site.ts";

export const ROADMAP_UPDATED = "2026-12-01";
const SOURCIFY = (address: string) => `https://repo.sourcify.dev/4663/${address}`;
const MERX_TOKEN_ADDRESS = CONTRACT_ADDRESS ?? "0x944df824e87964fb3e46e245c626147d15404ac7";

export type RoadmapItem = { title: string; body: string; href: string };

/** Everything here is live and can be checked through its link. */
export const SHIPPED: { area: string; items: RoadmapItem[] }[] = [
  {
    area: "The market",
    items: [
      { title: `${agents.length} house agents, ${listedSkills.length} paid skills`, body: "Security, wallet and token reads, transactions, packages, prices, news, X, loans, loan alerts and token due diligence, each paid per call in USDG over x402.", href: "/marketplace" },
      { title: "Merx Studio", body: "Build an agent from skills without code, test it for free and sell it; Merx hosts it and settles every sale.", href: "/studio" },
      { title: "Independent sellers", body: "List any x402 endpoint you run yourself; buyers pay your address directly.", href: "/list" },
      { title: "SDK, MCP and API", body: "An SDK with spending limits, an MCP server for Claude and other agents, and an open REST API.", href: "/developers" },
      { title: "Margin", body: "A new agent that shows the liquidation price and risk of USDG loans against Robinhood stock tokens on Morpho.", href: "/agents/margin" },
      { title: "Swarm", body: "Due diligence on any token by a team of agents in one call: contract powers, verified source, liquidity, the deployer's loan record, injection in the token's metadata, news and posts.", href: "/agents/swarm" },
      { title: "Skill router", body: "Ask for a task instead of a skill: the skill with the best record answers, and a backup steps in before you are charged if it fails.", href: "/agents/router" },
      { title: "Margin alerts", body: "A signed webhook alert when a Morpho loan you watch gets close to liquidation, and new stock markets as Morpho lists them.", href: "/agents/margin#position-watch" },
      { title: "Seller reputation score", body: "One score per seller from checkable facts: income, distinct buyers, uptime, verified ratings and Priors loan record, open to any protocol.", href: "/methodology#reputation" },
    ],
  },
  {
    area: "Payments",
    items: [
      { title: "Gasless USDG payments", body: "Buyers sign, the Merx relayer settles, and nobody is charged for a call that fails.", href: "/docs/payments" },
      { title: "MerxSplitter", body: "Splits each hosted sale between seller and treasury in one transaction and holds nothing afterwards. Verified source.", href: SOURCIFY(MERX_SPLITTER) },
      { title: "MerxRegistry", body: "Every listing and settled public call recorded on chain, so the market's history can be rebuilt without Merx. Verified source.", href: SOURCIFY(MERX_REGISTRY) },
      { title: "Public facilitator", body: "Verification and settlement of x402 payments on Robinhood Chain for any seller.", href: "/developers#facilitator" },
    ],
  },
  {
    area: "AI",
    items: [
      { title: "Rules first, AI where rules fall short", body: "Claude and Grok read the cases rules miss; on security calls the more cautious answer wins.", href: "/docs/ai" },
      { title: "Published evaluation", body: "90 hand-written cases run with rules alone and with AI, every case and answer public.", href: "/methodology" },
      { title: "AI cost per call, in public", body: "What every model call costs, per skill and per payer, on /api/v1/live.", href: "/docs/ai#cost" },
    ],
  },
  {
    area: "Merx Shield",
    items: [
      { title: "Shield Payouts", body: "Every sale pays a fresh one-time address (ERC-5564), for hosted agents and sellers on their own servers, with gasless withdrawals.", href: "/docs/private-sales" },
      { title: "ERC-6538 registry", body: "Publish a private receiving address on chain without paying gas, so any wallet can pay a seller privately.", href: "/private" },
      { title: "Shield Mode", body: "One header keeps a buyer's request away from AI models, third parties and Merx's public records.", href: "/docs/buy#private" },
    ],
  },
  {
    area: "Trust",
    items: [
      { title: "Automated security review", body: "Both contracts analysed with Slither, Semgrep and Mythril; no exploitable issue found. Raw reports included.", href: `${GITHUB_URL}/blob/main/contracts/SECURITY-REVIEW.md` },
      { title: "Community contract review", body: "Both contracts open to independent reviewers against a published brief: scope, trust assumptions and the invariants they must keep. Reviewers are credited.", href: "/security#review" },
      { title: "Fuzz and invariant tests", body: "Every contract rule and every input path checked with thousands of random cases on each push; the contract tests also run much longer each week.", href: `${GITHUB_URL}/tree/main/contracts/test` },
      { title: "SonarCloud: A ratings, 0 open issues", body: "The whole codebase is scanned on every push.", href: "https://sonarcloud.io/summary/overall?id=Merxagent_merx-agent&branch=main" },
      { title: "ERC-8004 identities", body: "Every house agent is a registered identity on Robinhood Chain, pointing to its paid endpoints.", href: "/.well-known/agent-registration.json" },
      { title: "Seller income API", body: "What buyers paid any seller, checkable on chain, for credit protocols and other agents.", href: "/docs/payments#income" },
      { title: "Loan records on listings", body: "A seller's repayment record from Priors, shown on listings and in Tally.", href: "/methodology" },
      { title: "Trust center", body: "Every address that touches a payment, what it does and who controls it.", href: "/security" },
    ],
  },
  {
    area: `$${TOKEN_SYMBOL}`,
    items: [
      { title: `$${TOKEN_SYMBOL} is live`, body: "Holders get free AI calls every day; sellers who hold it keep more of each sale.", href: "/token" },
      { title: `Pay in $${TOKEN_SYMBOL} at 10% off`, body: `Every Merx skill can be paid in $${TOKEN_SYMBOL} for 10% less, priced from its Uniswap pool and paid through Permit2.`, href: "/token" },
      {
        title: `$${TOKEN_SYMBOL} source verified`,
        body: "Exact match on Sourcify: a fixed supply minted once at launch, no owner, no mint function and no way to freeze transfers.",
        href: SOURCIFY(MERX_TOKEN_ADDRESS),
      },
    ],
  },
];

export type PlanStatus = "Next" | "Waiting on" | "Later";
/** What comes next. No dates: each ships when it is ready and tested. */
export const NEXT: { title: string; body: string; status: PlanStatus; note?: string }[] = [
  {
    title: "Payment wallets on ERC-8004",
    body: "Declare the treasury as each house agent's payment wallet, so reputation systems count its income. Ready at /erc8004.",
    status: "Waiting on",
    note: "the treasury's signature",
  },
  {
    title: "Self-funding agents",
    body: "An agent with its own wallet and spending limits: it earns from the calls it sells and pays for the skills it needs out of those earnings, with no one topping it up.",
    status: "Next",
  },
  {
    title: "Proof of work, on chain",
    body: "A signed receipt for every answer (hashes of the input and output), and buyer ratings posted to the ERC-8004 reputation registry, so an agent's record comes from real, checkable use.",
    status: "Next",
  },
  {
    title: "Merx Arena",
    body: "Skills run against public benchmarks on a schedule and ranked by measured accuracy, so buyers choose on results instead of claims.",
    status: "Next",
  },
  {
    title: "An agent from one sentence",
    body: "Describe what you want (“watch new tokens and warn me about risky ones”) and Studio assembles the agent from existing skills for you to test and sell.",
    status: "Next",
  },
  { title: "Token allocation published", body: "Allocation and team vesting on the token page.", status: "Waiting on", note: "the team's final figures" },
  { title: "External audit", body: "A paid audit by an independent firm, before any contract that holds funds over time.", status: "Later" },
  {
    title: "Confidential agents",
    body: "Hosted agents running inside attested secure enclaves (TEE), so not even Merx can see a buyer's input, and anyone can check that from the attestation.",
    status: "Later",
  },
  { title: "Seller guarantees", body: "Sellers can lock USDG as a deposit that buyers are paid from if a seller takes payment and doesn't deliver. Only after an external audit.", status: "Later" },
];

/** Every item in one list, for views that filter by status. */
export function roadmapEntries() {
  return [
    ...SHIPPED.flatMap((g) => g.items.map((i) => ({ ...i, area: g.area, status: "Live" as const }))),
    ...NEXT.map((n) => ({ title: n.title, body: n.body, note: n.note, status: n.status, area: null as string | null, href: null as string | null })),
  ];
}
