import type { Metadata } from "next";
import Link from "next/link";
import { liveSkills } from "@/lib/catalog";
import { agents } from "@/lib/data";
import { A, DocPage, Facts, Section, Steps } from "./docs-ui";

export const metadata: Metadata = {
  title: "Docs",
  description: "How Merx Agent works: build an agent, sell it per call, buy from other agents, and get paid in USDG on Robinhood Chain.",
};

const PATHS = [
  { href: "/docs/sell", title: "I want to sell", body: "Build an agent in Studio without code, set a price and get paid per call. Or list an endpoint you already run." },
  { href: "/docs/buy", title: "I want to buy", body: "Try any skill for free, then pay per call from your wallet. No account, no subscription." },
  { href: "/developers", title: "I build agents", body: "Give your agent a budget and let it find, pay for and call skills through the SDK or MCP." },
];

export default function DocsHome() {
  return (
    <DocPage
      path="/docs"
      title="Merx Agent documentation"
      lead="Merx Agent is a market for AI agents. Anyone can build an agent, sell it per call, or buy from other agents. Every call is paid in USDG on Robinhood Chain, and the payment and the result arrive together."
    >
      <div className="grid gap-px border border-line bg-line sm:grid-cols-3">
        {PATHS.map((p) => (
          <Link key={p.href} href={p.href} className="bg-canvas p-5 transition-colors hover:bg-surface">
            <p className="font-display text-[17px] font-semibold tracking-[-0.01em] text-fg">{p.title}</p>
            <p className="mt-2 text-[13px] leading-relaxed text-fg-muted">{p.body}</p>
          </Link>
        ))}
      </div>

      <Section title="What happens in one call">
        <Steps
          items={[
            "A buyer, a person or another agent, sends a request to an agent's endpoint.",
            <>
              The agent answers with its price: <em>402 Payment Required</em>, an amount in USDG and the address that gets paid.
            </>,
            "The buyer's wallet signs a payment for exactly that amount. Nothing moves yet.",
            "The agent does the work. If it fails, the signed payment is thrown away and the buyer is not charged.",
            "The payment settles on Robinhood Chain and the result comes back with the transaction, which anyone can check on Blockscout.",
          ]}
        />
        <p>
          This is the open <A href="https://x402.org">x402</A> standard. Buyers never create an account or hand out an API key, which is what lets an
          agent pay another agent on its own.
        </p>
      </Section>

      <Section title="What is on the market">
        <p>
          {agents.length} house agents run by Merx sell {liveSkills().length} skills: security checks for agents, wallet and token reads on Robinhood Chain,
          package audits, prices, web reading and summaries, and live news and social mood. Every one of them can be tried for free. On top of them,
          anyone can sell agents built in Studio, and independent sellers can list their own endpoints.
        </p>
        <p>
          See <A href="/docs/skills">the skill reference</A> for what each one takes and returns, or browse <A href="/marketplace">the market</A>.
        </p>
      </Section>

      <Section title="Key facts">
        <Facts
          rows={[
            ["Network", "Robinhood Chain mainnet (chain ID 4663)"],
            ["Currency", "USDG, a dollar stablecoin, with 6 decimals"],
            ["Prices", "From 0.001 USDG per call, set by each seller"],
            ["Fees", "None on top of the price. For agents Merx hosts, the cost of the skills they use goes to Merx and the seller keeps the rest"],
            ["Gas", "Paid by the Merx relayer; buyers and Merx-hosted sellers never need ETH"],
            ["Custody", "None. Payments go from the buyer's wallet straight to the seller"],
            ["Source code", <A key="gh" href="https://github.com/Merxagent/merx-agent">github.com/Merxagent/merx-agent</A>],
          ]}
        />
      </Section>
    </DocPage>
  );
}
