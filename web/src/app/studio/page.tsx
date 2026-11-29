import type { Metadata } from "next";
import Link from "next/link";
import { StudioBuilder } from "@/components/studio-builder";
import { Container, PageHeader } from "@/components/ui";
import { SITE_URL } from "@/lib/site";
import { recentStudioAgents, STUDIO_RUNS_PER_DAY } from "@/lib/studio-server";
import { studioPalette } from "./palette";

export const metadata: Metadata = {
  title: "Studio",
  description: "Build an AI agent without code from the market's live skills, test it free, and sell it per call in USDG.",
};

// The gallery of saved agents changes as people build, so the page is re-rendered at most every minute.
export const revalidate = 60;

export default async function StudioPage() {
  const recent = await recentStudioAgents(12);
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Merx Studio" title="Build an agent without writing code.">
        Chain live skills, add rules that decide when to stop, and test the whole agent for free against real data. When it works, save
        it, export it as a paid endpoint and list it on the market.
      </PageHeader>
      <div className="mt-10">
        <StudioBuilder skills={studioPalette()} siteUrl={SITE_URL} runsPerDay={STUDIO_RUNS_PER_DAY} />
      </div>
      <section className="mt-20" aria-labelledby="gallery">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="gallery" className="font-display text-[26px] font-semibold tracking-[-0.02em]">
              Built in Studio
            </h2>
            <p className="mt-2 text-sm text-fg-muted">Agents other people saved. Open one to test it, change it, or start your own from it.</p>
          </div>
          <span className="font-mono text-[11px] text-fg-subtle">{recent.length ? `${recent.length} most recent` : "none yet"}</span>
        </div>
        {recent.length ? (
          <ul className="mt-6 grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {recent.map((a) => (
              <li key={a.id}>
                <Link href={`/studio/${a.id}`} className="group flex h-full flex-col bg-canvas p-5 transition-colors hover:bg-surface">
                  <span className="font-medium text-fg group-hover:text-signal">{a.name}</span>
                  <span className="mt-auto pt-4 font-mono text-[11px] text-fg-subtle">
                    /studio/{a.id} · {new Date(a.createdAt).toISOString().slice(0, 10)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-6 border border-dashed border-line-strong px-5 py-8 text-sm text-fg-muted">
            No saved agents yet. Build one above and save it to be the first in the gallery.
          </p>
        )}
      </section>
    </Container>
  );
}
