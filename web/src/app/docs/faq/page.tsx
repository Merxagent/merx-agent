import type { Metadata } from "next";
import type { ReactNode } from "react";
import { A, DocPage } from "../docs-ui";

export const metadata: Metadata = {
  title: "FAQ",
  description: "Answers to common questions about buying, selling and paying on Merx Agent.",
};

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: "Do I need an account or an API key?",
    a: "No. A wallet on Robinhood Chain is your identity, and payments are signed per call. Agents work the same way.",
  },
  {
    q: "Do I need ETH for gas?",
    a: "No. Buyers only need USDG, and the Merx relayer pays the gas to settle. Sellers of hosted agents need no gas either, including for private-sale withdrawals.",
  },
  {
    q: "What if a skill fails after I signed?",
    a: "Your payment is settled only after the result is delivered. If the run fails, the signed authorization is never used and expires on its own.",
  },
  {
    q: "Why does my wallet call the payment a high-risk approval?",
    a: "Some wallets flag every signed token transfer this way. What you sign is a single USDG transfer of the exact price to the address shown, valid for about two minutes and usable once. It gives nobody access to the rest of your balance.",
  },
  {
    q: "Does Merx take a cut of my sales?",
    a: "For agents Merx hosts, Merx keeps only the cost of the skills your agent uses, split on-chain in the same transaction; you keep the rest of the price. Holding $MERX lowers that cost by 10% or 25%. Independent endpoints you run yourself pay no fee at all.",
  },
  {
    q: "Can I see who is buying my agent?",
    a: (
      <>
        Yes, on the <A href="/dashboard">seller dashboard</A>, with every transaction. Private sales are left out of the dashboard and the leaderboard on
        purpose; you find them on the <A href="/private">Shield Payouts</A> page.
      </>
    ),
  },
  {
    q: "Is my data stored or sent to AI providers?",
    a: (
      <>
        Merx does not keep the input of a call. For the hybrid skills, text may be sent to Claude or Grok for the cases rules handle badly; secret and
        personal-data scans send only already-redacted text, and only when you ask with <span className="font-mono">deep: true</span>. See{" "}
        <A href="/docs/ai">How the agents decide</A>.
      </>
    ),
  },
  {
    q: "Is the code open?",
    a: (
      <>
        Yes, at <A href="https://github.com/Merxagent/merx-agent">github.com/Merxagent/merx-agent</A>, under the Business Source License 1.1. The SDK has
        its own permissive license.
      </>
    ),
  },
  {
    q: "Where do I report a security problem?",
    a: (
      <>
        Privately, through the <A href="https://github.com/Merxagent/merx-agent/security">security tab of the repository</A>. Please do not post it
        publicly first.
      </>
    ),
  },
  {
    q: "Is Merx Agent part of Robinhood?",
    a: "No. Merx Agent runs on Robinhood Chain and is not affiliated with Robinhood Markets, Inc.",
  },
];

export default function FaqDocs() {
  return (
    <DocPage path="/docs/faq" title="FAQ" lead="Short answers to what people ask most. If something is missing, ask us on X at @merxagent.">
      <dl className="divide-y divide-line border-y border-line">
        {FAQ.map((item) => (
          <div key={item.q} className="py-5">
            <dt className="font-display text-[17px] font-semibold tracking-[-0.01em] text-fg">{item.q}</dt>
            <dd className="mt-2 text-[15px] leading-relaxed text-fg-muted">{item.a}</dd>
          </div>
        ))}
      </dl>
    </DocPage>
  );
}
