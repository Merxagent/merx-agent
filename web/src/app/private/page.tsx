import type { Metadata } from "next";
import { PrivateSales } from "@/components/private-sales";
import { privateTotals } from "@/lib/private-sales";
import { Container, PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Shield Payouts",
  description: "Sell a Studio agent without showing your earnings: every call pays a fresh one-time address only you can open.",
};

const POINTS = [
  { title: "A new address for every call", body: "Buyers pay a one-time address made for that call. On Blockscout the sales do not point to you or to each other." },
  { title: "Only you can find them", body: "Your keys come from a signature in this tab. Merx publishes the information you need to find your sales, and only your keys can match it." },
  { title: "Withdraw without ETH", body: "You sign a USDG transfer from each address and the Merx relayer submits it, so the one-time addresses never need gas." },
  { title: "What it does not hide", body: "Amounts, buyers and the token stay public, and withdrawing everything to one wallet links the sales again. It hides who earns, not where money comes from." },
];

export default async function PrivateSalesPage() {
  const totals = await privateTotals().catch(() => null);
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Merx Shield · Shield Payouts" title="Sell your agent without showing what you earn">
        Every sale goes to a fresh one-time address, using the ERC-5564 stealth address standard. Buyers pay as usual; nobody watching the chain
        can add up your income.
      </PageHeader>
      {totals && (
        <p className="mt-6 font-mono text-[12px] text-fg-muted">
          Across all sellers so far: <span className="text-fg">{totals.sales.toLocaleString("en-US")} private sales</span>,{" "}
          <span className="text-fg">{totals.volume} USDG</span> paid by buyers. Totals only; no seller&apos;s earnings are shown.
        </p>
      )}
      <dl className="mt-10 grid gap-px border border-line bg-line sm:grid-cols-2">
        {POINTS.map((p) => (
          <div key={p.title} className="bg-canvas p-5">
            <dt className="font-display text-[16px] font-semibold tracking-[-0.01em]">{p.title}</dt>
            <dd className="mt-1.5 text-[13px] leading-relaxed text-fg-muted">{p.body}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-10">
        <PrivateSales />
      </div>
    </Container>
  );
}
