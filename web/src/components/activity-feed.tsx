"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ROBINHOOD_CHAIN } from "@/lib/chain";
import { shortHex, timeAgo } from "@/lib/format";
import type { FeedItem } from "@/lib/sales";

const REFRESH_MS = 20_000;

const usdg = (v: string) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 6 });

/** Latest verified paid calls, refreshed every 20 seconds. Times are shown once the browser clock is known. */
export function ActivityFeed({ initial, limit = 8, title = "Live activity" }: { initial?: FeedItem[]; limit?: number; title?: string }) {
  const [items, setItems] = useState<FeedItem[] | null>(initial ?? null);
  const [now, setNow] = useState<number | null>(null);
  const [openedAt] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/activity?limit=${limit}`, { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { sales: FeedItem[] };
        if (alive) setItems(body.sales);
      } catch {
        // Keep showing what we have; the next refresh tries again.
      }
      if (alive) setNow(Date.now());
    };
    const first = setTimeout(load, 0);
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [limit]);

  return (
    <section className="rounded-2xl border border-line bg-surface shadow-card" aria-labelledby="activity-title">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-5 py-3">
        <p id="activity-title" className="flex items-center gap-2 whitespace-nowrap text-sm font-medium">
          <span className="live-dot h-1.5 w-1.5 rounded-full bg-signal" aria-hidden />
          {title}
        </p>
        <span className="font-mono text-[11px] text-fg-subtle">verified on-chain · refreshes every 20s</span>
      </div>
      {items === null ? (
        <ul aria-busy="true" aria-label="Loading activity">
          {[0, 1, 2].map((i) => (
            <li key={i} className="mx-5 my-3 h-9 animate-pulse rounded-lg bg-raised" />
          ))}
        </ul>
      ) : items.length === 0 ? (
        <div className="px-5 py-10 text-center">
          <p className="text-fg">No paid calls yet.</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-fg-muted">
            Every paid call settles on-chain and shows up here within seconds. The cheapest skill costs 0.001 USDG, and you can try any skill
            free first.
          </p>
          <Link href="/marketplace" className="mt-4 inline-flex rounded-lg bg-signal px-4 py-2 text-sm font-medium text-signal-ink hover:opacity-90">
            Make the first call
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {items.slice(0, limit).map((s) => (
            <li key={s.id} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-5 py-3 ${s.at > openedAt ? "animate-feed-in" : ""}`}>
              <div className="min-w-0">
                <p className="truncate text-sm">
                  <Link href={s.href || "/marketplace"} className="text-fg hover:text-signal">
                    {s.name}
                  </Link>
                  <span className="text-fg-subtle"> · {s.seller}</span>
                </p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-fg-subtle">
                  paid by {shortHex(s.payer)}
                  {now !== null && ` · ${timeAgo(Math.max(0, Math.round((now - s.at) / 1000)))}`}
                </p>
              </div>
              <div className="text-right">
                <p className="font-mono text-[13px] tabular-nums text-ok">{usdg(s.amount)} USDG</p>
                <a href={`${ROBINHOOD_CHAIN.explorerUrl}/tx/${s.tx}`} target="_blank" rel="noopener noreferrer" className="font-mono text-[11px] text-fg-subtle hover:text-fg">
                  tx ↗
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
