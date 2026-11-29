import { CHECKS, dailyShares, uptimePercent, type HealthSummary } from "@/lib/health";

function barClass(share: number | null) {
  if (share === null) return "bg-raised";
  if (share >= 0.99) return "bg-ok/70";
  if (share >= 0.9) return "bg-amber/80";
  return "bg-danger/80";
}

/** 30 days of recorded checks per skill. Days without samples stay grey; nothing is filled in. */
export function UptimeHistory({ summary }: { summary: HealthSummary }) {
  const since = summary.since;
  return (
    <div className="rounded-2xl border border-line bg-surface shadow-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-5 py-3">
        <p className="text-sm font-medium">Uptime · last 30 days</p>
        <p className="font-mono text-[11px] text-fg-subtle">
          {since ? `recorded since ${since} · a check every 10 minutes` : "history starts with the first scheduled check"}
        </p>
      </div>
      <ul className="divide-y divide-line">
        {CHECKS.map((c) => {
          const pct = uptimePercent(summary, c.key);
          const days = dailyShares(summary, c.key);
          return (
            <li key={c.key} className="grid grid-cols-1 items-center gap-3 px-5 py-4 md:grid-cols-[230px_minmax(0,1fr)_80px]">
              <span className="text-sm text-fg">{c.label}</span>
              <div className="flex h-7 items-stretch gap-[2px]" role="img" aria-label={`${c.label}: ${pct === null ? "no data yet" : `${pct}% of checks passed`}`}>
                {days.map((d) => (
                  <span
                    key={d.day}
                    className={`flex-1 rounded-[2px] ${barClass(d.share)}`}
                    title={`${d.day} · ${d.share === null ? "no checks" : `${Math.round(d.share * 1000) / 10}% of checks passed`}`}
                  />
                ))}
              </div>
              <span className="text-right font-mono text-[12px] text-fg-muted">{pct === null ? "—" : `${pct}%`}</span>
            </li>
          );
        })}
      </ul>
      <p className="border-t border-line px-5 py-3 text-[11px] leading-relaxed text-fg-subtle">
        A skill counts as up when it answers an unpaid request with a valid quote at its listed price, to Merx Agent&apos;s pay-to address. The
        chain counts as up when its latest block is less than two minutes old. Grey days have no recorded checks.
      </p>
    </div>
  );
}
