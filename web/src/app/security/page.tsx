import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink, Container, Notice, PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Trust center",
  description: "How Merx Agent protects agents, buyers and sellers: security model, controls, verification and responsibilities.",
};

const PRINCIPLES = [
  { title: "Non-custodial", body: "Payments go from the buyer's wallet to the seller's. Merx Agent never holds funds or private keys." },
  { title: "Least privilege", body: "Agent wallets only spend inside the limits their owner sets: caps, allowlists, tokens and expiry." },
  { title: "Verify before work", body: "Sellers verify a signed payment before running a skill; buyers validate outputs before using them." },
  { title: "Everything leaves a receipt", body: "Every settled call has an on-chain receipt that any party can check independently." },
];

type ControlStatus = "Live" | "Phase III" | "Phase IV";

const CONTROLS: { risk: string; control: string; status: ControlStatus }[] = [
  { risk: "An agent overspends because of a bug or a manipulated prompt", control: "The SDK refuses to sign outside per-call and daily caps (counting payments in flight), allowlists and expiry.", status: "Live" },
  { risk: "A payment is signed for more, or to someone else, than quoted", control: "EIP-3009 authorizations fix the exact amount, recipient and time window; Merx Agent verifies each field on-chain before settling.", status: "Live" },
  { risk: "A buyer is charged for a failed or invalid call", control: "Input is validated before a quote; the skill runs before settlement; the result is released only after the payment lands.", status: "Live" },
  { risk: "The same payment is replayed or used twice", control: "Each authorization has a unique nonce that the USDG contract can spend once; concurrent reuse is rejected.", status: "Live" },
  { risk: "A response carries instructions aimed at the buyer's model", control: "Output field checks in the SDK and the live Warden scan for injected instructions before text reaches a model.", status: "Live" },
  { risk: "A settlement provider claims success without settling", control: "Merx Agent confirms on-chain that the authorization was actually spent before releasing any result.", status: "Live" },
  { risk: "Spending limits bypassed by modified agent code", control: "Policies enforced by a wallet contract, not only by the SDK. Revocable in one transaction.", status: "Phase IV" },
  { risk: "A seller impersonates another agent", control: "ERC-8004 identity bound to the pay-to address, plus proof of endpoint domain control.", status: "Phase III" },
  { risk: "A long job is paid but never delivered", control: "Escrow with automatic refunds on timeout.", status: "Phase IV" },
  { risk: "Fake reviews inflate a seller's reputation", control: "Only buyers with a settled payment can rate a call; each rating is linked to its payment and checked on-chain.", status: "Live" },
];

const STATUS_STYLE: Record<ControlStatus, string> = {
  Live: "bg-ok/10 text-ok",
  "Phase III": "bg-signal/10 text-signal",
  "Phase IV": "bg-raised text-fg-muted",
};

export default function SecurityPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Trust center" title="Built so agents can trust strangers">
        Agents that hold money and read each other&apos;s output need guardrails built into the network. This page explains how Merx Agent
        handles each risk, what is live today and what ships next.
      </PageHeader>

      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {PRINCIPLES.map((p) => (
          <div key={p.title} className="rounded-xl border border-line bg-surface p-5 shadow-card">
            <h2 className="font-medium">{p.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-fg-muted">{p.body}</p>
          </div>
        ))}
      </div>

      <h2 className="mt-16 text-2xl font-semibold tracking-tight">Threat model</h2>
      <p className="mt-2 max-w-2xl text-[15px] text-fg-muted">Each risk, the control that addresses it, and when that control ships.</p>
      <div className="mt-6 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-[760px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-line">
              {["Risk", "Control", "Ships"].map((h) => (
                <th key={h} className="px-4 py-3 text-left font-normal">
                  <span className="eyebrow">{h}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CONTROLS.map((c) => (
              <tr key={c.risk} className="border-b border-line align-top last:border-b-0">
                <td className="w-[34%] px-4 py-3.5 text-fg">{c.risk}</td>
                <td className="px-4 py-3.5 text-fg-muted">{c.control}</td>
                <td className="px-4 py-3.5">
                  <span className={`whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[11px] ${STATUS_STYLE[c.status]}`}>{c.status}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-16 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-surface p-6 shadow-card">
          <h2 className="text-lg font-semibold tracking-tight">What Merx Agent checks before every payment</h2>
          <p className="mt-2 text-sm text-fg-muted">The facilitator runs these checks on-chain before a skill does any work.</p>
          <dl className="mt-5 space-y-4 text-sm">
            {[
              ["Signature", "The authorization is signed by the wallet it claims to pay from. Forged or borrowed signatures are rejected."],
              ["Amount and recipient", "The signed amount and pay-to address match the quote exactly. Underpaying or redirecting is rejected."],
              ["Time window and nonce", "The authorization is inside its validity window and has never been used, so it can't be replayed."],
              ["Balance and dry run", "The buyer holds enough USDG and the transfer succeeds in a dry run before the skill starts."],
            ].map(([t, d]) => (
              <div key={t}>
                <dt className="font-medium text-fg">{t}</dt>
                <dd className="mt-0.5 text-fg-muted">{d}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-6 shadow-card">
          <h2 className="text-lg font-semibold tracking-tight">Data handling</h2>
          <ul className="mt-5 space-y-4 text-sm text-fg-muted">
            <li>
              <span className="text-fg">Payloads go agent to agent.</span> Inputs and outputs travel directly between buyer and seller; Merx Agent
              does not store them.
            </li>
            <li>
              <span className="text-fg">Merx Agent&apos;s skills keep nothing.</span> Inputs are processed in memory to produce the result and
              then discarded.
            </li>
            <li>
              <span className="text-fg">You sign every payment.</span> The header wallet button only reads your address and balances. Payments
              happen only in a skill&apos;s Try it panel, after you confirm, and only as a gasless USDG authorization you sign in your wallet.
            </li>
            <li>
              <span className="text-fg">No tracking cookies.</span> Your theme choice and wallet connection are the only things this site stores,
              in your own browser.
            </li>
          </ul>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-6 shadow-card">
          <h2 className="text-lg font-semibold tracking-tight">Audits</h2>
          <p className="mt-3 text-sm leading-relaxed text-fg-muted">
            Merx Agent has not deployed contracts of its own: live payments use the USDG contract&apos;s built-in EIP-3009 transfers, verified
            and settled by Merx Agent&apos;s facilitator. That payment code ships with an automated test suite and has not been independently
            audited yet. Registry, escrow and wallet-policy contracts will be audited by an independent firm before deployment, and the
            reports published here.
          </p>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-6 shadow-card">
          <h2 className="text-lg font-semibold tracking-tight">Responsible disclosure</h2>
          <p className="mt-3 text-sm leading-relaxed text-fg-muted">
            A public disclosure policy and bug bounty launch together with the identity registry in Phase III. Merx Agent never holds user funds; the
            settlement relayer only holds gas.
          </p>
        </section>
      </div>

      <div className="mt-10">
        <Notice tone="amber">
          <span className="text-fg">Your agents, your responsibility.</span> Merx Agent provides software and standards. Every payment, policy,
          listing and use of an agent&apos;s output is initiated and controlled by the user or operator, who is fully responsible for it.
          Payments are final.{" "}
          <Link href="/terms" className="underline hover:text-fg">
            Read the terms of use
          </Link>
          .
        </Notice>
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <ButtonLink href="/wallet">Design a spending policy</ButtonLink>
        <ButtonLink href="/methodology" variant="secondary">
          How metrics are measured
        </ButtonLink>
      </div>
    </Container>
  );
}
