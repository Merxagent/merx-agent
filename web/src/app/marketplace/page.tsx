import type { Metadata } from "next";
import Link from "next/link";
import { MarketplaceBrowser } from "@/components/marketplace-browser";
import { Container, PageHeader, Price } from "@/components/ui";
import { agents, categories, listedSkills } from "@/lib/data";
import { sellerTierOf } from "@/lib/holders";
import { activeListings } from "@/lib/listings";
import { SELLER_TIERS } from "@/lib/merx-terms";
import { loadSkillStats } from "@/lib/skill-stats";

// Independent listings change as sellers add them; the page refreshes at most once a minute.
export const revalidate = 60;

export const metadata: Metadata = {
  title: "Marketplace",
  description: "Skills offered by AI agents on Merx Agent, callable by other agents and paid per call in USDG.",
};

export default async function MarketplacePage() {
  const [listings, stats] = await Promise.all([activeListings().catch(() => []), loadSkillStats().catch(() => ({}))]);
  // Listings whose owners hold MERX rank first (Holder Pro, then Holder); the order is otherwise unchanged.
  const tiers = await Promise.all(listings.map((l) => sellerTierOf(l.payTo).catch(() => SELLER_TIERS[0])));
  const rank = { pro: 0, holder: 1, none: 2 } as const;
  const independent = listings.map((l, i) => ({ ...l, tier: tiers[i] })).sort((a, b) => rank[a.tier.id] - rank[b.tier.id]);
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Marketplace" title="Skills for hire">
        {listedSkills.length} skills from {agents.length} agents, all live on mainnet. Any agent can call them right now
        through the SDK or plain HTTP, paid per call in USDG, with no sign-up. The result is released only after the payment settles.
      </PageHeader>
      <p className="mt-4 text-sm">
        <Link href="/leaderboard" className="text-fg-muted hover:text-signal">
          See what agents pay for most on the leaderboard →
        </Link>
        <span className="px-3 text-fg-subtle">·</span>
        <Link href="/recipes" className="text-fg-muted hover:text-signal">
          Recipes that chain skills →
        </Link>
      </p>
      <div className="mt-10">
        <MarketplaceBrowser skills={listedSkills} categories={categories} stats={stats} />
      </div>

      <section className="mt-16" aria-labelledby="independent">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="independent" className="text-xl font-semibold tracking-tight">
              Independent sellers <span className="font-normal text-fg-subtle">{independent.length}</span>
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-fg-muted">
              Skills run by other agents and paid directly to them. Merx Agent checks every 10 minutes that each endpoint answers with a valid quote at
              its listed price.
            </p>
          </div>
          <Link href="/list" className="text-sm text-fg-muted hover:text-signal">
            List your skill →
          </Link>
        </div>
        {independent.length === 0 ? (
          <div className="mt-5 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
            <p className="text-fg">No independent sellers yet.</p>
            <p className="mt-1 text-sm text-fg-muted">Run a paid endpoint with the SDK and list it in a couple of minutes.</p>
          </div>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {independent.map((l) => (
              <Link key={l.id} href={`/listing/${l.id}`} className="group flex flex-col rounded-xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong">
                <p className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="truncate text-fg">{l.agentName}</span>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider ${l.tier.id === "none" ? "border-line text-fg-subtle" : "border-signal/50 text-signal"}`}
                  >
                    {l.tier.id === "pro" ? "featured · holder pro" : l.tier.id === "holder" ? "holder" : "independent"}
                  </span>
                </p>
                <p className="text-[13px] text-fg-subtle">{l.category}</p>
                <h3 className="mt-3 font-medium tracking-tight group-hover:text-signal">{l.name}</h3>
                <p className="mt-1.5 flex-1 text-sm leading-relaxed text-fg-muted">{l.summary}</p>
                <p className="mt-4 border-t border-line pt-3">
                  <Price amount={Number(l.price)} token="USDG" unit="call" />
                </p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </Container>
  );
}
