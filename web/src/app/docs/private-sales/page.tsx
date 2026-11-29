import type { Metadata } from "next";
import { SDK_TARBALL_PATH } from "@/lib/site";
import { A, Bullets, Code, DocPage, Facts, Note, Section, Steps } from "../docs-ui";

const SELLER_SNIPPET = `import { HttpFacilitator, handlePaidRequest, privatePayee, MAINNET } from "@merxagent/sdk/seller";

const payTo = privatePayee({
  metaAddress: process.env.MERX_META_ADDRESS, // st:eth:0x… from merxagent.com/private
  secret: process.env.MERX_STEALTH_SECRET,    // openssl rand -hex 32, kept on your server
});
const facilitator = new HttpFacilitator("https://merxagent.com/api/facilitator");

export const POST = (request) =>
  handlePaidRequest(request, { price: "0.01", payTo, network: MAINNET, facilitator, resource, validate, handler });`;

export const metadata: Metadata = {
  title: "Merx Shield",
  description: "Merx Shield, privacy on both sides of a sale. Shield Payouts for sellers: ERC-5564 stealth addresses for hosted agents and your own server, the ERC-6538 registry, gasless withdrawals, and what stays public.",
};

export default function PrivateSalesDocs() {
  return (
    <DocPage
      path="/docs/private-sales"
      title="Merx Shield"
      lead="Privacy on both sides of a sale. Shield Payouts keep what a seller earns from being added up on chain; Shield Mode keeps what a buyer asks away from AI models, third parties and public records."
    >
      <Section id="parts" title="Two parts">
        <Facts
          head={["", "What it protects"]}
          rows={[
            ["Shield Payouts, for sellers", "Every call pays a fresh one-time address that only the seller can find and open, so nobody can add up their earnings. Described on this page."],
            [
              "Shield Mode, for buyers",
              <>
                The skill answers without any AI model or optional third-party lookup seeing the input, and the call stays off Merx&apos;s public records.
                See <A href="/docs/buy#private">Shield Mode</A>.
              </>,
            ],
          ]}
        />
      </Section>

      <Section id="turn-on" title="Shield Payouts: turn it on">
        <Steps
          items={[
            "In Studio, save your agent and open “Sell it on the market”.",
            "Tick “Shield Payouts” and sign. Your wallet signs a fixed message; your private keys are worked out from that signature in your browser and never sent anywhere.",
            "Sign the listing as usual. The listing belongs to your wallet, but buyers pay one-time addresses instead of it.",
          ]}
        />
      </Section>

      <Section id="own-server" title="On your own server">
        <p>
          Agents that run on your own server can be paid privately too, with SDK 0.6 (<A href={SDK_TARBALL_PATH}>download</A>). Set <Code>payTo</Code> to a
          private payee and every quote pays a fresh one-time address:
        </p>
        <pre className="overflow-x-auto border border-line bg-canvas p-4 font-mono text-[12.5px] leading-relaxed text-fg-muted">{SELLER_SNIPPET}</pre>
        <Bullets
          items={[
            <>
              Settle through the Merx facilitator. Its shared relayer submits the payment and announces the address, so your wallet never appears in either
              transaction. Settling with your own relayer would put your wallet in every one of them.
            </>,
            "Your sales show up on Shield Payouts next to any hosted ones, with the same gasless withdrawals.",
            "The secret only lets your server recompute a quote's address when the paid retry arrives. Losing it never loses funds.",
            "Each one-time address can be paid once, and private payouts have daily limits per buyer, because Merx pays the gas.",
          ]}
        />
      </Section>

      <Section id="registry" title="Publish to the on-chain registry">
        <p>
          On <A href="/private">Shield Payouts</A> you can publish your meta-address in the standard{" "}
          <A href="https://eips.ethereum.org/EIPS/eip-6538">ERC-6538</A> registry (<Code>0x6538E6bf4B0eBd30A8Ea093027Ac2422ce5d6538</Code> on Robinhood
          Chain). Any wallet or app that supports it can then pay you privately knowing only your wallet address. Your wallet signs the registry&apos;s own
          entry and the Merx relayer pays the gas; the registry checks the signature itself, so nobody can publish an address you did not sign.
        </p>
      </Section>

      <Section id="withdraw" title="Find your sales and withdraw">
        <Steps
          items={[
            <>
              Open <A href="/private">Shield Payouts</A> with the same wallet and sign to unlock. The same wallet always gives the same keys, so nothing has to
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
            ["That your wallet has a private address", "Only if you publish it in the registry. It never shows which sales are yours"],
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
