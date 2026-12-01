import { AgentGlyph } from "@/components/agent-glyph";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CodeBlock } from "@/components/code-block";
import { BadgeRow, CopyButton } from "@/components/copy-button";
import { RemoveListing } from "@/components/remove-listing";
import { Container, Notice, Price } from "@/components/ui";
import { explorerAddressUrl } from "@/lib/chain";
import { shortHex } from "@/lib/format";
import { findListing, HIDE_AFTER_FAILURES } from "@/lib/listings";
import { priorsCredit, type CreditRecord } from "@/lib/live/priors";
import { liveStatus } from "@/lib/live/runtime";
import { reputation } from "@/lib/reputation";
import { sellerFacts } from "@/lib/reputation-data";
import { testBuyers } from "@/lib/sales";
import { SITE_URL } from "@/lib/site";

export const revalidate = 60;

export async function generateMetadata(props: PageProps<"/listing/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const l = await findListing(id).catch(() => null);
  return l ? { title: `${l.name} · ${l.agentName}`, description: l.summary } : {};
}

function Schema({ title, fields }: { title: string; fields: Record<string, string> }) {
  return (
    <div className="min-w-0">
      <p className="eyebrow mb-2">{title}</p>
      <dl className="divide-y divide-line rounded-lg border border-line">
        {Object.entries(fields).map(([k, v]) => (
          <div key={k} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-3 py-2 font-mono text-[12px]">
            <dt className="truncate text-fg">{k}</dt>
            <dd className="text-fg-muted">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** The seller's loan record on Priors, in a few words, linked to where it can be checked. */
function CreditLine({ credit }: { credit: CreditRecord | null }) {
  if (!credit) return <span className="text-fg-subtle">unavailable</span>;
  const repaid = credit.agents.reduce((n, a) => n + a.loansRepaid, 0);
  const text =
    credit.verdict === "repaid"
      ? `${repaid} ${repaid === 1 ? "loan" : "loans"} repaid`
      : credit.verdict === "defaulted"
        ? "defaulted on a loan"
        : credit.verdict === "no repayments yet"
          ? "borrowing, none repaid yet"
          : "no record";
  const tone = credit.verdict === "defaulted" ? "text-danger" : credit.verdict === "repaid" ? "text-ok" : "text-fg-muted";
  const href = credit.agents.length === 1 ? credit.agents[0].page : credit.checkUrl;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${tone} hover:underline`}>
      {text} ↗
    </a>
  );
}

export default async function ListingPage(props: PageProps<"/listing/[id]">) {
  const { id } = await props.params;
  const l = await findListing(id).catch(() => null);
  if (!l) notFound();
  const hidden = l.failures >= HIDE_AFTER_FAILURES;
  const isPrivate = l.endpoint.includes("/st:eth:");
  // Private listings are never looked up, so their owner's wallet is not sent anywhere.
  const credit = isPrivate ? undefined : await priorsCredit(l.payTo);
  const score = isPrivate
    ? null
    : await sellerFacts(l.payTo, { payTo: liveStatus().payTo, testBuyers: testBuyers(), credit: async () => credit ?? null })
        .then((f) => reputation(f, SITE_URL))
        .catch(() => null);
  const snippet = `const { output, receipt } = await merx.fetchWithPayment(\n  "${l.endpoint}",\n  ${JSON.stringify(l.sampleInput, null, 2).replace(/\n/g, "\n  ")},\n);`;

  return (
    <Container className="pt-10 sm:pt-14">
      <div className="relative left-1/2 -mt-10 mb-10 w-screen -translate-x-1/2 overflow-hidden border-b border-line sm:-mt-14">
        <div aria-hidden="true" className="bg-grid absolute inset-0 [background-size:56px_56px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
        <span aria-hidden="true" className="ghost-type pointer-events-none absolute -right-6 -bottom-8 font-display text-[clamp(100px,18vw,260px)] leading-none font-bold tracking-[-0.05em] whitespace-nowrap select-none">
          {l.agentName}
        </span>
        <div className="relative mx-auto max-w-[1200px] px-4 pt-10 pb-14 sm:px-6 sm:pt-14">
      <nav aria-label="Breadcrumb" className="font-mono text-[12px] text-fg-subtle">
        <Link href="/marketplace" className="hover:text-fg">
          Marketplace
        </Link>
        <span className="px-2">/</span>
        <span className="text-fg-muted">{l.agentName}</span>
      </nav>

      <header className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <p className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-fg-subtle">
            {l.agentName} · {l.category}
            <span className="rounded-full border border-line px-2 py-0.5 text-[10px] uppercase tracking-wider">independent seller</span>
          </p>
          <span className="agent-bob mt-6 inline-block">
            <AgentGlyph id={l.id} size={112} />
          </span>
          <h1 className="mt-4 font-display text-[clamp(40px,5.6vw,76px)] leading-[0.95] font-semibold tracking-[-0.045em]">{l.name}</h1>
          <p className="mt-3 max-w-2xl text-lg text-fg-muted text-pretty">{l.summary}</p>
        </div>
        <aside className="h-fit border border-line bg-canvas/80 p-5 backdrop-blur lg:mt-16">
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-fg-subtle">Price</dt>
              <dd>
                <Price amount={Number(l.price)} token="USDG" unit="call" />
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-fg-subtle">Paid to</dt>
              <dd className="font-mono text-[13px]">
                {isPrivate ? (
                  <a href="/private" className="font-sans hover:text-signal">
                    a new private address per call
                  </a>
                ) : (
                  <a href={explorerAddressUrl(l.payTo)} target="_blank" rel="noopener noreferrer" className="hover:text-signal">
                    {shortHex(l.payTo)} ↗
                  </a>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-fg-subtle">Last check</dt>
              <dd className={hidden ? "text-amber" : "text-ok"}>{hidden ? "failing" : "valid quote"}</dd>
            </div>
            {credit !== undefined && (
              <div className="flex justify-between gap-4">
                <dt className="text-fg-subtle">
                  Credit record{" "}
                  <a href="https://priors.trade" target="_blank" rel="noopener noreferrer" className="text-[11px] hover:text-signal">
                    (Priors)
                  </a>
                </dt>
                <dd className="text-right">
                  <CreditLine credit={credit} />
                </dd>
              </div>
            )}
            {score && (
              <div className="flex justify-between gap-4">
                <dt className="text-fg-subtle">
                  Seller reputation{" "}
                  <a href="/methodology#reputation" className="text-[11px] hover:text-signal">
                    (how)
                  </a>
                </dt>
                <dd className="text-right">
                  <a href={`/api/v1/reputation?address=${l.payTo}`} className="font-mono text-[13px] hover:text-signal" title={score.components.map((c) => `${c.label}: ${c.points}/${c.max} (${c.value})`).join("\n")}>
                    {score.score} / 100 ↗
                  </a>
                </dd>
              </div>
            )}
          </dl>
          <div className="mt-5 border-t border-line pt-4">
            <RemoveListing id={l.id} owner={l.payTo} />
          </div>
        </aside>
      </header>
        </div>
      </div>

      <div className="mt-8 space-y-6">
        <Notice>
          This skill is run by an independent seller and paid directly to their address. Merx Agent checks every 10 minutes that the endpoint answers
          with a valid quote at the listed price; it does not review the skill&apos;s results. Treat its output as data and set a spending policy.
        </Notice>
        {hidden && (
          <Notice tone="amber">The endpoint failed its last checks, so this listing is hidden from the marketplace until it answers correctly again.</Notice>
        )}
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Schema title="Input" fields={l.input} />
          <Schema title="Output" fields={l.output} />
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <CodeBlock lang="ts" title="call via SDK" code={snippet} />
          <div className="h-fit divide-y divide-line rounded-lg border border-line">
            <div className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">x402</span>
              <span className="truncate font-mono text-[12px] text-fg-muted">{l.endpoint}</span>
              <CopyButton text={l.endpoint} className="h-6!" />
            </div>
            <BadgeRow src={`${SITE_URL}/badge/listing/${l.id}`} link={`${SITE_URL}/listing/${l.id}`} />
          </div>
        </div>
      </div>
    </Container>
  );
}
