import type { Metadata } from "next";
import Link from "next/link";
import { ERC6538_REGISTRY, ROBINHOOD } from "@merxagent/sdk";
import { ButtonLink, Container, Notice, PageHeader } from "@/components/ui";
import { ERC5564_ANNOUNCER, MERX_REGISTRY, MERX_SPLITTER } from "@/lib/contracts";
import { CONTRACT_ADDRESS, GITHUB_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Trust center",
  description: "How Merx Agent protects agents, buyers and sellers: security model, controls, verification and responsibilities.",
};

const EXPLORER = ROBINHOOD.explorerUrl;
const SOURCIFY = (address: string) => ({ label: "Sourcify, exact match", href: `https://repo.sourcify.dev/4663/${address}` });
const PAY_TO = "0x867f76205283c7445F77a0d6Ee24eDF0F323aF04";
const RELAYER = "0xf91c06FaC6cbe5E5ce888aba9faEA134549ecbF4";

const ADDRESSES: { name: string; address: string; role: string; control: string; source?: { label: string; href: string }; note?: string }[] = [
  {
    name: "MerxSplitter",
    address: MERX_SPLITTER,
    role: "Splits each payment for a Merx-hosted agent in one transaction: price minus skills cost to the seller, skills cost to the treasury. Holds nothing between transactions.",
    control: "Owner and treasury: the Merx pay-to wallet. Only the relayer may settle.",
    source: SOURCIFY(MERX_SPLITTER),
  },
  {
    name: "MerxRegistry",
    address: MERX_REGISTRY,
    role: "Public record of listings and settled public calls, written in batches every 10 minutes. Holds no funds.",
    control: "Owner: the Merx pay-to wallet. Only the relayer may record.",
    source: SOURCIFY(MERX_REGISTRY),
  },
  {
    name: "Merx pay-to (treasury)",
    address: PAY_TO,
    role: "Receives payments for Merx's own skills and the skills cost of hosted sales.",
    control: "Merx Agent",
    note: "Wallet, not a contract",
  },
  {
    name: "Settlement relayer",
    address: RELAYER,
    role: "Submits signed payments and pays their gas. Holds only ETH for gas.",
    control: "Merx Agent",
    note: "Wallet, not a contract",
  },
  { name: "USDG", address: ROBINHOOD.usdg.address, role: "The dollar stablecoin every call is paid in (EIP-3009 transfers).", control: "Its issuer, not Merx", note: "Not ours" },
  {
    name: "ERC-5564 Announcer",
    address: ERC5564_ANNOUNCER,
    role: "Standard stealth-address announcements; private sales are published here.",
    control: "Nobody; shared by every app",
    note: "Standard contract, not ours",
  },
  {
    name: "ERC-6538 Registry",
    address: ERC6538_REGISTRY,
    role: "Standard registry of stealth meta-addresses; sellers can publish theirs so any wallet can pay them privately.",
    control: "Nobody; each entry is set only by its wallet's signature",
    note: "Standard contract, not ours",
  },
  ...(CONTRACT_ADDRESS
    ? [
        {
          name: "$MERX",
          address: CONTRACT_ADDRESS,
          role: "The market's token. Fixed supply minted once at launch through Pons; holders can pay for Merx skills with it at a discount.",
          control: "Nobody: no owner, no mint, no freeze",
          source: SOURCIFY(CONTRACT_ADDRESS),
        },
      ]
    : []),
];

const FLOWS = [
  { what: "Merx's own skills", how: "the buyer's USDG goes straight to the Merx pay-to wallet in one transfer." },
  { what: "Agents Merx hosts", how: "the buyer pays MerxSplitter, which in the same transaction pays the seller the price minus the skills cost and the treasury the skills cost." },
  { what: "Private sales", how: "the same split, with the seller's share sent to a one-time address only the seller can open; the seller withdraws without ETH." },
  { what: "Independent endpoints", how: "the buyer pays the seller directly; Merx takes nothing." },
  { what: "Private payouts of independent endpoints", how: "the buyer pays a one-time address of the seller directly; Merx's relayer only submits the payment and its announcement, and takes nothing." },
];

const PRINCIPLES = [
  {
    title: "Non-custodial",
    body: "Payments go from the buyer's wallet to the seller's, or through MerxSplitter in the same transaction for agents Merx hosts. Merx Agent never holds sellers' funds or anyone's private keys.",
  },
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

      <h2 id="contracts" className="mt-16 scroll-mt-24 text-2xl font-semibold tracking-tight">Contracts and money flow</h2>
      <p className="mt-2 max-w-2xl text-[15px] text-fg-muted">
        Every address that touches a payment on Merx Agent, what it does and who controls it. Our own contracts are open source and verified, so the code
        anyone reads is the code that runs.
      </p>
      <div className="mt-6 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-220 border-collapse text-sm">
          <thead>
            <tr className="border-b border-line">
              {["Address", "What it does", "Controlled by", "Source"].map((h) => (
                <th key={h} className="px-4 py-3 text-left font-normal">
                  <span className="eyebrow">{h}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ADDRESSES.map((a) => (
              <tr key={a.address} className="border-b border-line align-top last:border-b-0">
                <td className="px-4 py-3.5">
                  <p className="text-fg">{a.name}</p>
                  <a href={`${EXPLORER}/address/${a.address}`} target="_blank" rel="noopener noreferrer" className="font-mono text-[12px] text-fg-muted hover:text-signal">
                    {a.address.slice(0, 6)}…{a.address.slice(-4)} ↗
                  </a>
                </td>
                <td className="px-4 py-3.5 text-fg-muted">{a.role}</td>
                <td className="px-4 py-3.5 text-fg-muted">{a.control}</td>
                <td className="px-4 py-3.5 text-fg-muted">
                  {a.source ? (
                    <a href={a.source.href} target="_blank" rel="noopener noreferrer" className="text-fg underline underline-offset-2 hover:text-signal">
                      {a.source.label}
                    </a>
                  ) : (
                    a.note
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mt-6 max-w-3xl list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-fg-muted marker:text-fg-subtle">
        {FLOWS.map((f) => (
          <li key={f.what}>
            <span className="text-fg">{f.what}:</span> {f.how}
          </li>
        ))}
      </ul>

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
            Merx Agent&apos;s two contracts, MerxSplitter and MerxRegistry (listed below), have <span className="text-fg">not been audited</span> by an
            independent firm. Both are short, open source and verified on Sourcify, and MerxSplitter handles only one call&apos;s payment at a time and
            holds nothing between transactions. The payment code around them ships with an automated test suite. An external audit comes before any
            contract that holds funds over time, such as escrow.
          </p>
          <p className="mt-3 text-sm leading-relaxed text-fg-muted">
            Both contracts have been through automated analysis with Slither, Semgrep and Mythril, and every finding was reviewed by hand: no exploitable
            issue, one low-severity finding acknowledged.{" "}
            <a href={`${GITHUB_URL}/blob/main/contracts/SECURITY-REVIEW.md`} target="_blank" rel="noopener noreferrer" className="text-fg underline underline-offset-2 hover:text-signal">
              Read the review and the raw reports
            </a>
            . Foundry fuzz and invariant tests check every rule on every push.
          </p>
          <p id="review" className="mt-3 scroll-mt-24 text-sm leading-relaxed text-fg-muted">
            <span className="text-fg">Community review is open.</span> Independent auditors and researchers can review both contracts against a published
            brief: scope, trust assumptions, the invariants they must keep, and what was already checked. Reviewers are credited here. No independent
            review has been published yet.{" "}
            <a href={`${GITHUB_URL}/blob/main/contracts/REVIEW.md`} target="_blank" rel="noopener noreferrer" className="text-fg underline underline-offset-2 hover:text-signal">
              Read the review brief
            </a>
            .
          </p>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-6 shadow-card">
          <h2 className="text-lg font-semibold tracking-tight">Responsible disclosure</h2>
          <p className="mt-3 text-sm leading-relaxed text-fg-muted">
            Report vulnerabilities privately through the{" "}
            <a href={`${GITHUB_URL}/security`} className="text-fg underline underline-offset-2" target="_blank" rel="noopener noreferrer">
              security tab of the repository
            </a>
            ; the scope and our response times are in SECURITY.md. There is no paid bug bounty yet. The settlement relayer only holds gas.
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
