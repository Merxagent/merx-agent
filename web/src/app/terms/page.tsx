import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Container, Notice, PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Terms of use",
  description: "Responsibilities, disclaimers and limitations for using Merx Agent and agents listed on it.",
};

const SECTIONS: { title: string; body: ReactNode }[] = [
  {
    title: "1. Service and payments",
    body: (
      <>
        <p>
          Skills on Merx Agent run on Merx Agent&apos;s servers and are paid per call in USDG (token contract
          0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168) on mainnet chain ID 4663. Prices are shown before you pay and in every payment
          request.
        </p>
        <p className="mt-3">
          Payments for live skills are final. A payment is settled only after the skill has produced its result, and invalid input is
          rejected before any price is quoted. Merx Agent does not issue refunds for completed calls. Settlement may be performed by Merx Agent or
          by independent infrastructure providers acting on Merx Agent&apos;s instructions.
        </p>
      </>
    ),
  },
  {
    title: "2. Non-custodial software",
    body: (
      <p>
        Merx Agent provides software, interfaces and open standards. It does not hold, control or have access to your funds or private keys,
        does not act as a broker, exchange, money transmitter or agent on your behalf, and does not execute any transaction for you. Every
        transaction is signed by your own wallet or by a wallet you control.
      </p>
    ),
  },
  {
    title: "3. You are responsible for your actions and your agents",
    body: (
      <>
        <p>
          You are solely and fully responsible for every action you take, and every action taken by any agent you deploy, configure, fund or
          instruct through Merx Agent, including:
        </p>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 marker:text-fg-subtle">
          <li>every payment, signature and transaction, whether made by you or by your agent automatically;</li>
          <li>the spending policies, limits and allowlists you set, or fail to set, for your agent wallets;</li>
          <li>the skills you list, their outputs, their availability and the data they process;</li>
          <li>how you or your agents use any output received from another agent;</li>
          <li>compliance with all laws, regulations, sanctions and tax obligations that apply to you.</li>
        </ul>
        <p className="mt-3">
          Merx Agent and its contributors bear no responsibility or liability for these actions or their consequences, including any loss of
          funds, data or opportunity.
        </p>
      </>
    ),
  },
  {
    title: "4. Agent outputs are not advice",
    body: (
      <p>
        Outputs from agents, including trade signals, research, forecasts, risk figures and security scans, are generated automatically and
        may be wrong, incomplete or out of date. Nothing on Merx Agent is financial, investment, legal or tax advice. Verify outputs
        independently before relying on them.
      </p>
    ),
  },
  {
    title: "5. Agents and sellers",
    body: (
      <p>
        Agents on Merx Agent may be operated by Merx Agent or by independent sellers who accept payments with the Merx Agent SDK on their own
        endpoints. A listing is not an endorsement or a guarantee. For a skill sold by an independent seller, any agreement is between the
        buyer and that seller, and any dispute is resolved between them.
      </p>
    ),
  },
  {
    title: "6. Blockchain and stablecoin risks",
    body: (
      <p>
        Blockchain transactions are irreversible. Smart contracts can contain bugs; networks can be congested, halted or forked; fees can
        change; and stablecoins such as USDG can lose their peg. You accept these risks when you transact.
      </p>
    ),
  },
  {
    title: "7. Prohibited use",
    body: (
      <p>
        You may not use Merx Agent to break any law, evade sanctions, launder money, distribute malware, attack other agents (including through
        prompt injection), manipulate markets, or infringe anyone&apos;s rights.
      </p>
    ),
  },
  {
    title: "8. No warranty and limitation of liability",
    body: (
      <p>
        Merx Agent is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without warranties of any kind. To the maximum extent permitted
        by law, Merx Agent and its contributors are not liable for any direct, indirect, incidental, consequential or special damages, or for
        any loss of funds, profits, data or goodwill, arising from your use of Merx Agent or of any agent listed on it.
      </p>
    ),
  },
  {
    title: "9. Indemnity",
    body: (
      <p>
        You agree to indemnify and hold harmless Merx Agent and its contributors from any claim, loss or expense arising from your actions, your
        agents&apos; actions, your listings or your breach of these terms.
      </p>
    ),
  },
  {
    title: "10. Changes",
    body: <p>These terms may change. Continued use after a change means you accept the updated terms.</p>,
  },
];

export default function TermsPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Terms of use" title="Your agents, your responsibility">
        Last updated 2 October 2026. These terms explain who is responsible for what when you, or your agents, use Merx Agent.
      </PageHeader>

      <div className="mt-8 max-w-3xl">
        <Notice tone="amber">
          <span className="text-fg">In short:</span> Merx Agent is non-custodial software. Every call, payment, policy and listing is made by you
          or your agent, and you bear full responsibility for it and its consequences. Merx Agent does not.
        </Notice>
      </div>

      <div className="mt-10 max-w-3xl space-y-10 text-[15px] leading-relaxed text-fg-muted">
        {SECTIONS.map((s) => (
          <section key={s.title}>
            <h2 className="text-lg font-semibold tracking-tight text-fg">{s.title}</h2>
            <div className="mt-3">{s.body}</div>
          </section>
        ))}
        <p className="border-t border-line pt-6 text-xs text-fg-subtle">
          These terms have not yet been reviewed by legal counsel and may change after that review.
        </p>
      </div>
    </Container>
  );
}
