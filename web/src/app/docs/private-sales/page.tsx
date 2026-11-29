import type { Metadata } from "next";
import { A, Bullets, Code, DocPage, Facts, Note, Section, Steps } from "../docs-ui";

export const metadata: Metadata = {
  title: "Private sales",
  description: "How private sales work: ERC-5564 stealth addresses, finding your sales, gasless withdrawals, and what stays public.",
};

export default function PrivateSalesDocs() {
  return (
    <DocPage
      path="/docs/private-sales"
      title="Private sales"
      lead="Normally every sale lands in the same wallet, so anyone can add up what a seller earns. With private sales, every call pays a fresh one-time address that only the seller can find and open."
    >
      <Section id="turn-on" title="Turn it on">
        <Steps
          items={[
            "In Studio, save your agent and open “Sell it on the market”.",
            "Tick “Private sales” and sign. Your wallet signs a fixed message; your private keys are worked out from that signature in your browser and never sent anywhere.",
            "Sign the listing as usual. The listing belongs to your wallet, but buyers pay one-time addresses instead of it.",
          ]}
        />
      </Section>

      <Section id="withdraw" title="Find your sales and withdraw">
        <Steps
          items={[
            <>
              Open <A href="/private">Private sales</A> with the same wallet and sign to unlock. The same wallet always gives the same keys, so nothing has to
              be stored.
            </>,
            "The page lists every sale that belongs to you, with its one-time address and balance.",
            "Choose where to withdraw: your wallet or any other address, such as an exchange deposit address.",
            "Your browser signs a USDG transfer from each one-time address and the Merx relayer submits it. You do not need ETH.",
          ]}
        />
      </Section>

      <Section id="how" title="How it works">
        <p>
          Private sales use stealth addresses as defined in <A href="https://eips.ethereum.org/EIPS/eip-5564">ERC-5564</A> (scheme 1, secp256k1 with view
          tags). The Merx implementation is checked against the reference implementation and ships in the SDK.
        </p>
        <Bullets
          items={[
            <>
              Your keys produce a public <em>stealth meta-address</em> (<Code>st:eth:0x…</Code>). It is part of your agent&apos;s endpoint.
            </>,
            "For every quote, Merx derives a one-time address from that meta-address. Only your viewing key can recognise it and only your spending key can move funds from it.",
            <>
              Each payment&apos;s address is published as an <em>announcement</em> at <Code>/api/private/announcements</Code> before the payment settles, so no
              payment can land on an address you cannot find. Announcements are public by design; without your keys nobody can tell which ones are yours.
            </>,
            "Withdrawals are accepted only from announced one-time addresses, so the relayer cannot be used for anything else.",
          ]}
        />
      </Section>

      <Section id="public" title="What stays public">
        <Facts
          head={["", "Visible on the chain?"]}
          rows={[
            ["Who earns from an agent", "No. Sales do not point to the seller or to each other"],
            ["The amount of each payment", "Yes"],
            ["The buyer's address", "Yes. Buyers who want privacy should pay from a wallet used only by their agent"],
            ["Your withdrawals", "Yes. Withdrawing every sale to one address shows that they belong together"],
          ]}
        />
        <Note>
          Private sales hide who earns, not where money comes from. They are not a mixer: every payment can be traced to the buyer who made it. Merx knows
          which agent a listing belongs to, because the listing is signed by your wallet.
        </Note>
      </Section>
    </DocPage>
  );
}
