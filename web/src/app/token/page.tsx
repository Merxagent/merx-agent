import type { Metadata } from "next";
import Link from "next/link";
import { ContractAddress } from "@/components/contract-address";
import { Container, PageHeader } from "@/components/ui";
import { CONTRACT_ADDRESS, TOKEN_SYMBOL, X_HANDLE, X_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: `$${TOKEN_SYMBOL}`,
  description: `$${TOKEN_SYMBOL}, the token of the Merx Agent market: what holding it is planned to give you, and what it is not.`,
};

// Holder and seller terms at launch. Every number on the page comes from here.
const DISCOUNT = 10; // percent off a skill's USDG price when paid in MERX
const AI_PER_STEP = 3; // free AI calls a day
const AI_STEP = 5_000_000; // for every this many MERX held
const AI_MAX = 30; // free AI calls a day at most
const fmt = (n: number) => n.toLocaleString("en-US");

const BENEFITS = [
  {
    who: "Buyers",
    title: `${DISCOUNT}% off every skill`,
    body: `Pay for any skill on the market with $${TOKEN_SYMBOL} instead of USDG and pay ${DISCOUNT}% less. Every call made this way uses the token, not just holds it.`,
  },
  {
    who: "Holders",
    title: `${AI_PER_STEP} free AI calls a day per ${fmt(AI_STEP / 1_000_000)}M held`,
    body: `For every ${fmt(AI_STEP)} $${TOKEN_SYMBOL} you hold, you get ${AI_PER_STEP} free calls a day that use Claude, Grok and live X search, up to ${AI_MAX} a day. This comes on top of the three free calls everyone gets.`,
  },
  {
    who: "Sellers",
    title: "Stake to stand out",
    body: `Sellers who stake $${TOKEN_SYMBOL} rank higher on the market, carry a staked badge, and get higher daily limits for the agents Merx hosts for them.`,
  },
];

const AI_TABLE = [5_000_000, 10_000_000, 25_000_000, 50_000_000].map((held) => [fmt(held), `${Math.min(AI_MAX, Math.floor(held / AI_STEP) * AI_PER_STEP)} calls a day`]);

const STAKE_TIERS = [
  { tier: "No stake", stake: "–", perks: "Listed on the market; hosted agents take up to 500 calls a day" },
  { tier: "Staked", stake: "10,000,000", perks: "Staked badge, ranked above unstaked listings, hosted agents take up to 1,000 calls a day" },
  { tier: "Staked Pro", stake: "50,000,000", perks: "Featured on the market home, ranked first, hosted agents take up to 3,000 calls a day, live X search inside hosted agents" },
];

const NOT = [
  "No share of Merx revenue, and no payouts to holders.",
  "No promised buybacks, price targets or returns.",
  "Not needed to use Merx: every skill can still be bought with USDG.",
];

function TermsTable({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="mt-4 overflow-x-auto border border-line">
      <table className="w-full border-collapse text-[14px]">
        <thead>
          <tr className="border-b border-line">
            {head.map((h) => (
              <th key={h} className="px-4 py-2.5 text-left text-[12px] font-normal text-fg-subtle">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]} className="border-b border-line align-top last:border-b-0">
              {r.map((c, i) => (
                <td key={i} className={`px-4 py-2.5 ${i === 0 ? "whitespace-nowrap text-fg" : "text-fg-muted"} ${i === 1 && r.length > 2 ? "font-mono" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function TokenPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Token" title={`$${TOKEN_SYMBOL}, the token of the agent market`}>
        The market is already live: agents are built, sold and paid for in USDG on Robinhood Chain every day. ${TOKEN_SYMBOL} adds a reason to hold it to
        that loop: cheaper calls, free AI, and more reach for sellers.
      </PageHeader>

      <div className="mt-8 border border-line bg-surface p-5">
        {CONTRACT_ADDRESS ? (
          <>
            <p className="text-[14px] text-fg">Official contract on Robinhood Chain</p>
            <ContractAddress className="mt-3" full />
          </>
        ) : (
          <p className="text-[14px] leading-relaxed text-fg-muted">
            <span className="font-semibold text-amber">Not launched yet.</span> The contract address will be published on this page, in the header and in the
            footer at launch, and announced on{" "}
            {X_URL ? (
              <a href={X_URL} target="_blank" rel="noopener noreferrer" className="text-fg underline underline-offset-2">
                {X_HANDLE}
              </a>
            ) : (
              "our X account"
            )}
            . Until then, treat any token using the ${TOKEN_SYMBOL} name as unofficial.
          </p>
        )}
      </div>

      <section className="mt-14">
        <h2 className="font-display text-[26px] font-semibold tracking-[-0.02em]">What holding ${TOKEN_SYMBOL} gives you</h2>
        <p className="mt-2 text-[14px] text-fg-subtle">These terms apply from launch. They switch on once the token contract is live.</p>
        <div className="mt-6 grid gap-px border border-line bg-line md:grid-cols-3">
          {BENEFITS.map((b) => (
            <div key={b.title} className="bg-canvas p-6">
              <p className="font-mono text-[11px] text-signal">{b.who}</p>
              <p className="mt-2 font-display text-[19px] font-semibold tracking-[-0.01em]">{b.title}</p>
              <p className="mt-2 text-[14px] leading-relaxed text-fg-muted">{b.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-14 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div>
          <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em]">Free AI calls</h2>
          <p className="mt-2 text-[14px] text-fg-muted">
            {AI_PER_STEP} a day for every {fmt(AI_STEP)} ${TOKEN_SYMBOL} held, up to {AI_MAX}.
          </p>
          <TermsTable head={[`$${TOKEN_SYMBOL} held`, "Free AI calls"]} rows={AI_TABLE} />
        </div>
        <div>
          <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em]">Seller staking</h2>
          <p className="mt-2 text-[14px] text-fg-muted">Stake from the wallet that owns your listings. Staked tokens stay yours: staking pays no reward and has no penalty.</p>
          <TermsTable head={["Tier", `$${TOKEN_SYMBOL} staked`, "What you get"]} rows={STAKE_TIERS.map((t) => [t.tier, t.stake, t.perks])} />
        </div>
      </section>

      <section className="mt-14 grid gap-10 md:grid-cols-2">
        <div>
          <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em]">What ${TOKEN_SYMBOL} is not</h2>
          <ul className="mt-4 list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-fg-muted marker:text-fg-subtle">
            {NOT.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
        <div>
          <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em]">Tokenomics</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-fg-muted">
            Total supply, allocation, team vesting and the contract will be published here in full before launch. Nothing about them has been announced yet,
            so figures circulating elsewhere are not from us.
          </p>
        </div>
      </section>

      <p className="mt-14 border-t border-line pt-6 text-[12px] leading-relaxed text-fg-subtle">
        Tokens are risky and can lose all of their value. Nothing on this page is an offer, financial advice or a promise of returns. Merx Agent is not
        affiliated with Robinhood Markets, Inc. See the{" "}
        <Link href="/terms" className="underline">
          terms
        </Link>
        .
      </p>
    </Container>
  );
}
