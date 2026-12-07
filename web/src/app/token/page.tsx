import type { Metadata } from "next";
import Link from "next/link";
import { ContractAddress } from "@/components/contract-address";
import { Container, PageHeader } from "@/components/ui";
import { TRIAL_CALLS_PER_DAY } from "@/lib/live/trial";
import { aiAllowance, MERX_TERMS, SELLER_TIERS, sellerTier } from "@/lib/merx-terms";
import { CONTRACT_ADDRESS, TOKEN_SYMBOL, X_HANDLE, X_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: `$${TOKEN_SYMBOL}`,
  description: `$${TOKEN_SYMBOL}, the token of the Merx Agent market: what holding it gives you, in one table, and what it is not.`,
};

// The same terms the market enforces (src/lib/merx-terms.ts), so the page and the product cannot disagree.
const { discountPercent: DISCOUNT, aiPerStep: AI_PER_STEP, aiStep: AI_STEP, aiMax: AI_MAX } = MERX_TERMS;
const fmt = (n: number) => n.toLocaleString("en-US");
// Read from the deployed contract (totalSupply() with 18 decimals) on 2026-11-29.
const TOTAL_SUPPLY = fmt(1_000_000_000);

// One row per holding at which something changes: the first AI step, each seller tier, and the AI cap.
const LEVELS = [...new Set([0, AI_STEP, ...SELLER_TIERS.map((t) => t.minHeld), (AI_MAX / AI_PER_STEP) * AI_STEP])].sort((a, b) => a - b);

const BENEFIT_ROWS = LEVELS.map((held) => {
  const tier = sellerTier(held);
  return [
    held ? fmt(held) : "None",
    aiAllowance(held) ? String(aiAllowance(held)) : "–",
    tier.label,
    tier.feeDiscountPercent ? `${tier.feeDiscountPercent}% off` : "Full",
    fmt(tier.hostedPerDay),
    tier.placement,
  ];
});

const NOTES = [
  `Everyone gets ${TRIAL_CALLS_PER_DAY} free trial calls a day. Holder calls come on top, and use Claude, Grok and live X search.`,
  `Free AI calls go up by ${AI_PER_STEP} for every ${fmt(AI_STEP)} $${TOKEN_SYMBOL} held, up to ${AI_MAX} a day.`,
  "The skills cost is the part of a sale Merx keeps for the skills a hosted agent runs. The seller tier comes from the wallet that owns the listing.",
  "Nothing is locked or sent anywhere. You sign a free holder pass once a day, the market reads your balance, and the tokens stay in your wallet.",
];

// Read from Robinhood Chain on 2026-12-07: the token's bytecode and storage, the Pons launch curve, and the Uniswap v4
// pool's Initialize event and hook state (launches(poolId) holds the fees snapshotted when the pool was registered).
const LAUNCH_WALLET = "0x716BD20931Cd668931D631220d035B087fdF618d";
const POOL_ID = "0x28d43dc02193ee20fdc805b2349057881b54ea11c34df6eafb26402ee4d0077c";
const POOL_HOOK = "0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044";
const EXPLORER = "https://robinhoodchain.blockscout.com";
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

type Fact = { label: string; text: string; link?: { href: string; label: string } };

const FACTS = (token: string): Fact[] => [
  {
    label: "Control",
    text: `No owner, no mint function, no upgradeable proxy, no pause and no blacklist. The supply of ${TOTAL_SUPPLY} is fixed.`,
    link: { href: `https://repo.sourcify.dev/4663/${token}`, label: "Source on Sourcify (exact match)" },
  },
  { label: "Transfers", text: "No transfer tax: sending $MERX from one wallet to another costs only gas." },
  { label: "Launch", text: "Launched on the Pons launchpad on 29 November 2026 and graduated from its bonding curve to a Uniswap v4 pool." },
  {
    label: "Main pool",
    text: `Uniswap v4, ETH/$MERX, pool ID ${short(POOL_ID)}, with Pons' swap hook (${short(POOL_HOOK)}).`,
    link: { href: `https://dexscreener.com/robinhood/${POOL_ID}`, label: "Pool on DEX Screener" },
  },
  {
    label: "Swap fee",
    text: `2.95% of each swap in that pool: 0.3% goes to Pons and 2.65% to Merx's launch wallet (${short(LAUNCH_WALLET)}), made of a 1.95% creator fee and 70% of Pons' 1% pool fee. The rates were fixed when the pool was registered and cannot be changed for this pool.`,
    link: { href: `https://repo.sourcify.dev/4663/${POOL_HOOK}`, label: "Hook source on Sourcify" },
  },
  {
    label: "Wallet warnings",
    text: "Some wallets that use Blockaid's scanner warn about $MERX. The token contract has none of the features such warnings are about; the only charge is the pool's fixed swap fee above. Before you trade, check that the contract address matches the one on this page.",
  },
];

const NOT = [
  "No share of Merx revenue, and no payouts to holders.",
  "No promised buybacks, price targets or returns.",
  "Not needed to use Merx: every skill can still be bought with USDG.",
];

function TermsTable({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="mt-5 overflow-x-auto border border-line">
      <table className="w-full min-w-180 border-collapse text-[14px]">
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
                <td key={i} className={`px-4 py-3 ${i === 0 ? "whitespace-nowrap font-mono text-fg" : "text-fg-muted"} ${i === 2 ? "text-fg" : ""}`}>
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
        <p className="mt-2 text-[14px] text-fg-subtle">
          {CONTRACT_ADDRESS ? "Everything in this table is live." : "These terms apply from launch, once the token contract is live."} Find the highest row
          your wallet reaches.
        </p>
        <TermsTable
          head={[`$${TOKEN_SYMBOL} held`, "Free AI calls a day", "Seller tier", "Skills cost on your sales", "Hosted calls a day", "On the market"]}
          rows={BENEFIT_ROWS}
        />
        <ul className="mt-5 max-w-3xl list-disc space-y-2 pl-5 text-[14px] leading-relaxed text-fg-muted marker:text-fg-subtle">
          {NOTES.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>

      <section className="mt-14 max-w-3xl">
        <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em]">Paying in ${TOKEN_SYMBOL}</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-fg-muted">
          Pay for the skills Merx runs itself (its house agents) in ${TOKEN_SYMBOL} instead of USDG and pay {DISCOUNT}% less, whatever you hold. Sellers
          of other agents keep being paid in USDG.
        </p>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-[14px] leading-relaxed text-fg-muted marker:text-fg-subtle">
          <li>
            The {TOKEN_SYMBOL} amount comes from its main {TOKEN_SYMBOL}/ETH pool on Uniswap and the 30-minute average ETH price, and a quote holds
            for 10 minutes. A brief jump in the {TOKEN_SYMBOL} price never makes a call cheaper in {TOKEN_SYMBOL}.
          </li>
          <li>
            Payment goes through Permit2 and the standard x402 proxy, which can only send it to Merx. Approve Permit2 for {TOKEN_SYMBOL} once (a small
            ETH fee); after that every call is a free signature.
          </li>
          <li>
            In the SDK: <code className="font-mono text-[13px]">{"merx.call(skill, input, { payWith: { token: MERX_TOKEN, maxAmount } })"}</code>.
            The quote lists both prices, so any x402 client can choose.
          </li>
        </ul>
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
            {CONTRACT_ADDRESS
              ? `Total supply is ${TOTAL_SUPPLY} $${TOKEN_SYMBOL}, fixed: it was minted once at launch, and the contract has no owner, no mint function and no way to freeze transfers. Allocation and team vesting will be published here; figures circulating elsewhere are not from us.`
              : "Total supply, allocation, team vesting and the contract will be published here in full before launch. Nothing about them has been announced yet, so figures circulating elsewhere are not from us."}
          </p>
          {CONTRACT_ADDRESS && (
            <a
              href={`https://repo.sourcify.dev/4663/${CONTRACT_ADDRESS}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-block text-[14px] text-fg underline underline-offset-2 hover:text-signal"
            >
              Verified source on Sourcify (exact match) ↗
            </a>
          )}
        </div>
      </section>

      {CONTRACT_ADDRESS && (
        <section id="facts" className="mt-14 scroll-mt-24" aria-labelledby="facts-title">
          <h2 id="facts-title" className="font-display text-[22px] font-semibold tracking-[-0.02em]">
            Contract and trading facts
          </h2>
          <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-fg-muted">
            Read from Robinhood Chain on 7 December 2026. Each line can be checked on-chain or at the link beside it.
          </p>
          <dl className="mt-5 border-t border-line">
            <div className="grid gap-1 border-b border-line py-3 sm:grid-cols-[160px_minmax(0,1fr)] sm:gap-6">
              <dt className="text-[13px] text-fg-subtle">Contract</dt>
              <dd className="text-[14px] leading-relaxed text-fg-muted">
                <a href={`${EXPLORER}/token/${CONTRACT_ADDRESS}`} target="_blank" rel="noopener noreferrer" className="break-all font-mono text-[13px] text-fg underline underline-offset-2 hover:text-signal">
                  {CONTRACT_ADDRESS}
                </a>
              </dd>
            </div>
            {FACTS(CONTRACT_ADDRESS).map((f) => (
              <div key={f.label} className="grid gap-1 border-b border-line py-3 sm:grid-cols-[160px_minmax(0,1fr)] sm:gap-6">
                <dt className="text-[13px] text-fg-subtle">{f.label}</dt>
                <dd className="text-[14px] leading-relaxed text-fg-muted">
                  {f.text}
                  {f.link && (
                    <>
                      {" "}
                      <a href={f.link.href} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-fg underline underline-offset-2 hover:text-signal">
                        {f.link.label} ↗
                      </a>
                    </>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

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
