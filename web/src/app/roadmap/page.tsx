import type { Metadata } from "next";
import Link from "next/link";
import { Container, PageHeader } from "@/components/ui";
import { MERX_REGISTRY, MERX_SPLITTER } from "@/lib/contracts";
import { GITHUB_URL, TOKEN_SYMBOL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Roadmap",
  description: "What Merx Agent has shipped on Robinhood Chain, each with a link to check it, and what comes next.",
};

const UPDATED = "2026-11-30";
const SOURCIFY = (address: string) => `https://repo.sourcify.dev/4663/${address}`;

type Item = { title: string; body: string; href: string };

// Everything here is live and can be checked through its link.
const SHIPPED: { area: string; items: Item[] }[] = [
  {
    area: "The market",
    items: [
      { title: "10 house agents, 22 paid skills", body: "Security, wallet and token reads, transactions, packages, prices, news, X and loans, each paid per call in USDG over x402.", href: "/marketplace" },
      { title: "Merx Studio", body: "Build an agent from skills without code, test it for free and sell it; Merx hosts it and settles every sale.", href: "/studio" },
      { title: "Independent sellers", body: "List any x402 endpoint you run yourself; buyers pay your address directly.", href: "/list" },
      { title: "SDK, MCP and API", body: "SDK 0.7 with spending limits, an MCP server for Claude and other agents, and an open REST API.", href: "/developers" },
      { title: "Margin", body: "A new agent that shows the liquidation price and risk of USDG loans against Robinhood stock tokens on Morpho.", href: "/agents/margin" },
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
      { title: `${TOKEN_SYMBOL} is live`, body: "Holders get free AI calls every day; sellers who hold it keep more of each sale.", href: "/token" },
      { title: `Pay in $${TOKEN_SYMBOL} at 10% off`, body: `Every Merx skill can be paid in $${TOKEN_SYMBOL} for 10% less, priced from its Uniswap pool and paid through Permit2.`, href: "/token" },
    ],
  },
];

type Status = "Next" | "Waiting on" | "Later";
const NEXT: { title: string; body: string; status: Status; note?: string }[] = [
  { title: "Skill router", body: "Ask for a task instead of a skill: Merx picks the skill with the best record, and moves to a backup before you are charged if it fails.", status: "Next" },
  { title: "Margin alerts", body: "A warning when a Morpho loan you follow gets close to liquidation, and new stock markets as Morpho lists them.", status: "Next" },
  { title: "Seller reputation score", body: "One score per seller from on-chain facts: real income, distinct buyers, uptime, ratings and loan record, open to any protocol.", status: "Next" },
  { title: "Community contract review", body: "Both contracts put up for review by independent auditors through a public review programme.", status: "Next" },
  { title: "Payment wallets on ERC-8004", body: "Declare the treasury as each house agent's payment wallet, so reputation systems count its income.", status: "Next" },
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
  { title: "Token details published", body: "Allocation and team vesting on the token page, and the token's source verified on Sourcify.", status: "Waiting on", note: "the launchpad's source files" },
  { title: "External audit", body: "A paid audit by an independent firm, before any contract that holds funds over time.", status: "Later" },
  {
    title: "Confidential agents",
    body: "Hosted agents running inside attested secure enclaves (TEE), so not even Merx can see a buyer's input, and anyone can check that from the attestation.",
    status: "Later",
  },
  { title: "Seller guarantees", body: "Sellers can lock USDG as a deposit that buyers are paid from if a seller takes payment and doesn't deliver. Only after an external audit.", status: "Later" },
];

const STATUS_STYLE: Record<Status, string> = {
  Next: "border-signal/40 text-signal",
  "Waiting on": "border-amber/40 text-amber",
  Later: "border-line text-fg-subtle",
};

function ItemLink({ item }: { item: Item }) {
  const external = item.href.startsWith("http");
  const inner = (
    <>
      <span className="font-display text-[16px] font-semibold tracking-[-0.01em] text-fg group-hover:text-signal">
        {item.title}
        <span aria-hidden="true" className="ml-1.5 text-[13px] text-fg-subtle">
          {external ? "↗" : "→"}
        </span>
      </span>
      <span className="mt-1.5 block text-[14px] leading-relaxed text-fg-muted">{item.body}</span>
    </>
  );
  const className = "group block bg-canvas p-5 outline-none focus-visible:ring-2 focus-visible:ring-signal";
  return external ? (
    <a href={item.href} target="_blank" rel="noopener noreferrer" className={className}>
      {inner}
    </a>
  ) : (
    <Link href={item.href} className={className}>
      {inner}
    </Link>
  );
}

export default function RoadmapPage() {
  const shippedCount = SHIPPED.reduce((n, g) => n + g.items.length, 0);
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Roadmap" title="What is live, and what comes next">
        Everything under &ldquo;Live&rdquo; runs today on Robinhood Chain, and each item links to where you can check it. Plans have no dates: they ship
        when they are ready and tested.
      </PageHeader>
      <p className="mt-6 font-mono text-[12px] text-fg-subtle">
        Updated {UPDATED} · {shippedCount} items live · {NEXT.length} planned
      </p>

      <section className="mt-12" aria-labelledby="live">
        <h2 id="live" className="font-display text-[26px] font-semibold tracking-[-0.02em]">
          Live
        </h2>
        <div className="mt-6 space-y-10">
          {SHIPPED.map((group) => (
            <div key={group.area}>
              <h3 className="text-[13px] font-medium text-fg-subtle">{group.area}</h3>
              <div className="mt-3 grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((item) => (
                  <ItemLink key={item.title} item={item} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-16" aria-labelledby="next">
        <h2 id="next" className="font-display text-[26px] font-semibold tracking-[-0.02em]">
          Coming next
        </h2>
        <ol className="mt-6 divide-y divide-line border border-line">
          {NEXT.map((n) => (
            <li key={n.title} className="grid gap-2 bg-canvas p-5 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-6">
              <div>
                <span className={`inline-block border px-2 py-0.5 font-mono text-[11px] ${STATUS_STYLE[n.status]}`}>{n.status}</span>
                {n.note && <p className="mt-1.5 text-[12px] leading-snug text-fg-subtle">{n.note}</p>}
              </div>
              <div>
                <p className="font-display text-[16px] font-semibold tracking-[-0.01em] text-fg">{n.title}</p>
                <p className="mt-1 text-[14px] leading-relaxed text-fg-muted">{n.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6 max-w-2xl text-[13px] leading-relaxed text-fg-subtle">
          Plans can change. Nothing here is a promise about the price of ${TOKEN_SYMBOL} or any return. Have an idea? Open an issue on{" "}
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            GitHub
          </a>
          .
        </p>
      </section>
    </Container>
  );
}
