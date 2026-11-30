import type { Metadata } from "next";
import Link from "next/link";
import { Container, PageHeader } from "@/components/ui";
import { NEXT, ROADMAP_UPDATED, SHIPPED, type PlanStatus, type RoadmapItem } from "@/lib/roadmap";
import { GITHUB_URL, TOKEN_SYMBOL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Roadmap",
  description: "What Merx Agent has shipped on Robinhood Chain, each with a link to check it, and what comes next.",
};

const STATUS_STYLE: Record<PlanStatus, string> = {
  Next: "border-signal/40 text-signal",
  "Waiting on": "border-amber/40 text-amber",
  Later: "border-line text-fg-subtle",
};

function ItemLink({ item }: { item: RoadmapItem }) {
  const external = item.href.startsWith("http");
  const inner = (
    <>
      <span className="font-display text-[16px] font-semibold tracking-[-0.01em] text-fg group-hover:text-signal">
        {item.title}
        <span aria-hidden="true" className="ml-1.5 text-[13px] text-fg-subtle">
          {external ? "↗" : "→"}
        </span>
      </span>
      <span className="mt-1.5 block text-[14px] leading-relaxed text-fg-muted">{item.body}</span>
    </>
  );
  const className = "group block bg-canvas p-5 outline-none focus-visible:ring-2 focus-visible:ring-signal";
  return external ? (
    <a href={item.href} target="_blank" rel="noopener noreferrer" className={className}>
      {inner}
    </a>
  ) : (
    <Link href={item.href} className={className}>
      {inner}
    </Link>
  );
}

export default function RoadmapPage() {
  const shippedCount = SHIPPED.reduce((n, g) => n + g.items.length, 0);
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Roadmap" title="What is live, and what comes next">
        Everything under &ldquo;Live&rdquo; runs today on Robinhood Chain, and each item links to where you can check it. Plans have no dates: they ship
        when they are ready and tested.
      </PageHeader>
      <p className="mt-6 font-mono text-[12px] text-fg-subtle">
        Updated {ROADMAP_UPDATED} · {shippedCount} items live · {NEXT.length} planned
      </p>

      <section className="mt-12" aria-labelledby="live">
        <h2 id="live" className="font-display text-[26px] font-semibold tracking-[-0.02em]">
          Live
        </h2>
        <div className="mt-6 space-y-10">
          {SHIPPED.map((group) => (
            <div key={group.area}>
              <h3 className="text-[13px] font-medium text-fg-subtle">{group.area}</h3>
              <div className="mt-3 grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((item) => (
                  <ItemLink key={item.title} item={item} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-16" aria-labelledby="next">
        <h2 id="next" className="font-display text-[26px] font-semibold tracking-[-0.02em]">
          Coming next
        </h2>
        <ol className="mt-6 divide-y divide-line border border-line">
          {NEXT.map((n) => (
            <li key={n.title} className="grid gap-2 bg-canvas p-5 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-6">
              <div>
                <span className={`inline-block border px-2 py-0.5 font-mono text-[11px] ${STATUS_STYLE[n.status]}`}>{n.status}</span>
                {n.note && <p className="mt-1.5 text-[12px] leading-snug text-fg-subtle">{n.note}</p>}
              </div>
              <div>
                <p className="font-display text-[16px] font-semibold tracking-[-0.01em] text-fg">{n.title}</p>
                <p className="mt-1 text-[14px] leading-relaxed text-fg-muted">{n.body}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-6 max-w-2xl text-[13px] leading-relaxed text-fg-subtle">
          Plans can change. Nothing here is a promise about the price of ${TOKEN_SYMBOL} or any return. Have an idea? Open an issue on{" "}
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            GitHub
          </a>
          .
        </p>
      </section>
    </Container>
  );
}
