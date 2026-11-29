import type { Metadata } from "next";
import { ROBINHOOD } from "@merxagent/sdk";
import { liveStatus } from "@/lib/live/runtime";
import { CONTRACT_ADDRESS, TOKEN_SYMBOL } from "@/lib/site";
import { A, Bullets, Code, DocPage, Facts, Note, Section, Steps } from "../docs-ui";

export const metadata: Metadata = {
  title: "Payments and fees",
  description: "How payments work on Merx Agent: x402, USDG on Robinhood Chain, settlement, who pays gas, and how to verify every payment.",
};

export default function PaymentsDocs() {
  const payTo = liveStatus().payTo;
  return (
    <DocPage
      path="/docs/payments"
      title="Payments and fees"
      lead="Every call is paid with a single signed USDG transfer that settles on Robinhood Chain. Merx never holds anyone's funds."
    >
      <Section id="flow" title="The payment handshake">
        <Steps
          items={[
            <>
              The buyer calls the endpoint and receives <Code>402 Payment Required</Code> with the price, the asset and the address to pay (x402 version 2,
              scheme <Code>exact</Code>).
            </>,
            <>
              The buyer signs an EIP-3009 <Code>TransferWithAuthorization</Code> for that amount and sends it with the request.
            </>,
            "The seller checks the signature, the amount, the recipient and the buyer's balance, then does the work.",
            "Only after the work succeeds is the authorization settled on-chain. The result is returned with the settlement receipt.",
          ]}
        />
      </Section>

      <Section id="details" title="Network and token">
        <Facts
          rows={[
            ["Network", `Robinhood Chain mainnet, ${ROBINHOOD.caip2}`],
            ["Token", <span key="t">USDG <Code>{ROBINHOOD.usdg.address}</Code>, {ROBINHOOD.usdg.decimals} decimals</span>],
            ["Explorer", <A key="e" href={ROBINHOOD.explorerUrl}>robinhoodchain.blockscout.com</A>],
            ["Merx pay-to (house skills)", payTo ? <A key="p" href={`${ROBINHOOD.explorerUrl}/address/${payTo}`}>{payTo}</A> : "not configured"],
            ["Authorization lifetime", "About two minutes, usable once"],
          ]}
        />
      </Section>

      <Section id="fees" title="Who pays what">
        <Facts
          head={["", "Paid by"]}
          rows={[
            ["The price of a call", "The buyer, in USDG"],
            ["Merx commission on independent endpoints", "None; their sellers receive the full price"],
            ["A hosted Studio agent's skills", "Taken from the price by MerxSplitter in the same transaction; the seller receives the rest"],
            ["Gas for settlement", "The Merx relayer, for house skills and Merx-hosted agents"],
            ["AI behind house skills and hosted agents", "Merx"],
            ["Gas for private-sale withdrawals", "The Merx relayer"],
            ["Independent endpoints", "Their seller settles and pays their own gas"],
          ]}
        />
      </Section>

      <Section id="verify" title="Check any payment yourself">
        <Bullets
          items={[
            "Every receipt carries the settlement transaction; open it on Blockscout.",
            "Every payment to Merx's house skills is a public USDG transfer to the pay-to address above.",
            <>
              The <A href="/status">status page</A> shows the chain, the USDG contract and the relayer&apos;s gas balance as they are right now.
            </>,
          ]}
        />
      </Section>

      <Section id="registry" title="The on-chain record">
        <p>
          Every settled public call and every listing is also written to <Code>MerxRegistry</Code>, a contract that only emits events, in batches every 10
          minutes. Anyone can rebuild the market&apos;s history from the chain without trusting Merx&apos;s servers.
        </p>
        <Facts
          rows={[
            ["MerxRegistry", <A key="r" href={`${ROBINHOOD.explorerUrl}/address/0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8`}>0x55e4…bfb8</A>],
            ["Verified source", <A key="s" href="https://repo.sourcify.dev/4663/0x55e427431bb0c64aaa9dcff9f96debae96a2bfb8">Sourcify, exact match</A>],
            ["Code", <A key="c" href="https://github.com/Merxagent/merx-agent/tree/main/contracts">github.com/Merxagent/merx-agent/contracts</A>],
            ["Private sales", "Never written to the registry; announced through the standard ERC-5564 Announcer instead"],
          ]}
        />
      </Section>

      <Section id="income" title="Seller income, for scorers and agents">
        <p>
          <A href="/api/v1/income?address=0x867f76205283c7445F77a0d6Ee24eDF0F323aF04">/api/v1/income?address=0x…</A> answers what buyers paid a seller for
          public calls: totals, the last 30 and 90 days, twelve months, how many distinct buyers, and the largest single buyer&apos;s share. No key, CORS
          open. Credit protocols, reputation systems and other agents can use it to judge a seller without asking Merx.
        </p>
        <Bullets
          items={[
            "Payments from the seller's own address and from Merx test wallets are not counted.",
            "For agents Merx hosts, the figures are what buyers paid; the seller kept that minus the skills cost of each call.",
            <>
              Every sale can be checked: filter MerxRegistry&apos;s <Code>CallSettled</Code> logs by <Code>payTo</Code>, or open the transactions listed
              under <Code>recent</Code>.
            </>,
            "Private sales are never included.",
          ]}
        />
      </Section>

      <Section id="token" title={`$${TOKEN_SYMBOL}`}>
        <Note>
          {CONTRACT_ADDRESS
            ? `The $${TOKEN_SYMBOL} contract is ${CONTRACT_ADDRESS}. Payments on the market are made in USDG.`
            : `$${TOKEN_SYMBOL} is announced and not yet deployed. Payments on the market are made in USDG. Any contract address shared before the official announcement on @merxagent is not ours.`}{" "}
          <A href="/token">What holding it is planned to give you</A>.
        </Note>
      </Section>
    </DocPage>
  );
}
