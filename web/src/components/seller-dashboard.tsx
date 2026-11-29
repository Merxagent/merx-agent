"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { isAddress } from "viem";
import { useAccount } from "wagmi";
import { CopyButton } from "@/components/copy-button";
import { explorerAddressUrl, ROBINHOOD_CHAIN } from "@/lib/chain";
import { shortHex, timeAgo } from "@/lib/format";
import type { Dashboard, SkillStats } from "@/lib/sales";

const REFRESH_MS = 30_000;
const PALETTE = ["var(--color-signal)", "var(--color-eth)", "var(--color-amber)", "var(--color-ok)", "var(--color-danger)", "var(--color-fg-subtle)"];

const usdg = (v: string | number, max = 6) =>
  Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: max });

const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function SellerDashboard() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { address: connected } = useAccount();
  const queried = params.get("address");
  const address = queried && isAddress(queried) ? queried : connected ?? null;
  const viewingOther = Boolean(queried && isAddress(queried) && queried.toLowerCase() !== connected?.toLowerCase());

  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [updated, setUpdated] = useState<number | null>(null);

  const load = useCallback(
    async (quiet = false) => {
      if (!address) return;
      if (!quiet) setLoading(true);
      try {
        const res = await fetch(`/api/dashboard?address=${address}`, { cache: "no-store" });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
        setData(body);
        setError("");
        setUpdated(Date.now());
      } catch (e) {
        if (!quiet) setError((e as Error).message === "store_unavailable" ? "Sales data is temporarily unavailable. Try again in a moment." : (e as Error).message);
      } finally {
        if (!quiet) setLoading(false);
      }
    },
    [address],
  );

  useEffect(() => {
    if (!address) return;
    const first = setTimeout(() => load(), 0);
    const timer = setInterval(() => load(true), REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [address, load]);

  if (!address) return <ConnectFirst onView={(a) => router.push(`${pathname}?address=${a}`)} />;
  const current = data && data.address.toLowerCase() === address.toLowerCase() ? data : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 font-mono text-[12px] text-fg">
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-signal" aria-hidden />
            {shortHex(address)}
          </span>
          <CopyButton text={address} label="Copy address" />
          <a href={explorerAddressUrl(address)} target="_blank" rel="noopener noreferrer" className="font-mono text-[12px] text-fg-subtle hover:text-fg">
            explorer ↗
          </a>
          {viewingOther && (
            <span className="rounded-full border border-line px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-fg-subtle">viewing</span>
          )}
        </div>
        <div className="flex items-center gap-3 font-mono text-[11px] text-fg-subtle">
          {updated && <span>updated {new Date(updated).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}</span>}
          <button type="button" onClick={() => load()} className="rounded-md border border-line px-2.5 py-1 text-fg-muted hover:bg-raised hover:text-fg">
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {error && <p className="rounded-lg border border-amber/30 bg-amber/5 px-4 py-3 text-sm text-amber">{error}</p>}
      {!current ? (
        <Skeleton />
      ) : (
        <>
          <Kpis d={current} />
          <EarningsChart daily={current.daily} />
          {current.skills.length === 0 ? (
            <NoSkills />
          ) : (
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              <SkillTable skills={current.skills} />
              <RevenueMix skills={current.skills} total={current.totals.revenue} />
            </div>
          )}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <RecentSales sales={current.recent} />
            <RecordSale skills={current.skills.filter((s) => s.status !== "removed")} onRecorded={() => load(true)} />
          </div>
        </>
      )}
    </div>
  );
}

// ---------- Pieces ----------

function ConnectFirst({ onView }: { onView: (address: string) => void }) {
  const { openConnectModal } = useConnectModal();
  const [value, setValue] = useState("");
  const valid = isAddress(value.trim());
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-surface p-8 shadow-card sm:p-12">
      <div
        aria-hidden
        className="mask-fade-b pointer-events-none absolute inset-0 opacity-70"
        style={{
          backgroundImage: "linear-gradient(to right, var(--grid-line) 1px, transparent 1px), linear-gradient(to bottom, var(--grid-line) 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      />
      <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full" style={{ background: "radial-gradient(circle, var(--glow), transparent 70%)" }} />
      <div className="relative max-w-xl">
        <p className="eyebrow">For sellers</p>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">See what your skills earn</h2>
        <p className="mt-3 text-fg-muted">
          Connect the wallet your skills are paid to. Every sale appears here after it settles on-chain, with revenue per skill, buyers and
          the transaction behind each payment.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" onClick={() => openConnectModal?.()} className="h-10 rounded-lg bg-signal px-4 text-sm font-medium text-signal-ink hover:opacity-90">
            Connect your pay-to wallet
          </button>
          <Link href="/list" className="flex h-10 items-center rounded-lg border border-line-strong px-4 text-sm text-fg hover:bg-raised">
            List a skill
          </Link>
        </div>
        <form
          className="mt-8 flex max-w-md gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) onView(value.trim());
          }}
        >
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="or view any pay-to address 0x…"
            aria-label="Pay-to address"
            spellCheck={false}
            className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 font-mono text-[12px] text-fg placeholder:text-fg-subtle focus:border-line-strong focus:outline-none"
          />
          <button type="submit" disabled={!valid} className="h-9 rounded-lg border border-line-strong px-3 text-sm text-fg hover:bg-raised disabled:opacity-40">
            View
          </button>
        </form>
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[118px] animate-pulse rounded-2xl border border-line bg-surface" />
        ))}
      </div>
      <div className="h-[320px] animate-pulse rounded-2xl border border-line bg-surface" />
    </div>
  );
}

function Delta({ now, before }: { now: string; before: string }) {
  const a = Number(now);
  const b = Number(before);
  if (a === 0 && b === 0) return <span className="text-fg-subtle">no sales this week yet</span>;
  if (b === 0) return <span className="text-ok">▲ new this week</span>;
  const pct = Math.round(((a - b) / b) * 100);
  return <span className={pct >= 0 ? "text-ok" : "text-danger"}>{`${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs previous 7 days`}</span>;
}

function Kpis({ d }: { d: Dashboard }) {
  const t = d.totals;
  const cards = [
    { label: "Total earned", value: usdg(t.revenue), unit: "USDG", hint: t.calls ? `avg ${usdg(t.average)} per call` : "paid straight to this wallet", accent: true },
    { label: "Paid calls", value: t.calls.toLocaleString("en-US"), unit: "", hint: "each one settled on-chain" },
    { label: "Unique buyers", value: t.buyers.toLocaleString("en-US"), unit: "", hint: t.buyers ? "distinct paying wallets" : "agents that paid you" },
    { label: "Last 7 days", value: usdg(t.last7), unit: "USDG", hint: <Delta now={t.last7} before={t.prev7} /> },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {cards.map((c) => (
        <div
          key={c.label}
          className={`relative min-w-0 overflow-hidden rounded-2xl border p-4 shadow-card sm:p-5 ${c.accent ? "border-signal/30 bg-signal/[0.06]" : "border-line bg-surface"}`}
        >
          {c.accent && (
            <div aria-hidden className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full" style={{ background: "radial-gradient(circle, var(--glow), transparent 70%)" }} />
          )}
          <p className="eyebrow relative">{c.label}</p>
          <p className="relative mt-3 flex items-baseline gap-1.5 truncate">
            <span className={`font-mono text-2xl tracking-tight tabular-nums sm:text-[28px] ${c.accent ? "text-signal" : "text-fg"}`}>{c.value}</span>
            {c.unit && <span className="font-mono text-[11px] text-fg-subtle">{c.unit}</span>}
          </p>
          <p className="relative mt-1.5 truncate text-[12px] text-fg-subtle">{c.hint}</p>
        </div>
      ))}
    </div>
  );
}

/** Smooth path through the points that never dips below the baseline. */
function smoothPath(points: [number, number][], floor: number) {
  if (points.length < 2) return "";
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[Math.max(0, i - 1)];
    const [x1, y1] = points[i];
    const [x2, y2] = points[i + 1];
    const [x3, y3] = points[Math.min(points.length - 1, i + 2)];
    const c1y = Math.min(floor, y1 + (y2 - y0) / 6);
    const c2y = Math.min(floor, y2 - (y3 - y1) / 6);
    d += ` C${x1 + (x2 - x0) / 6},${c1y} ${x2 - (x3 - x1) / 6},${c2y} ${x2},${y2}`;
  }
  return d;
}

function EarningsChart({ daily }: { daily: Dashboard["daily"] }) {
  const [metric, setMetric] = useState<"revenue" | "calls">("revenue");
  const [hover, setHover] = useState<number | null>(null);
  const values = daily.map((d) => (metric === "revenue" ? Number(d.revenue) : d.calls));
  const max = Math.max(...values);
  const empty = max === 0;
  const W = 600;
  const H = 200;
  const PAD = 12;
  const points: [number, number][] = values.map((v, i) => [(i / (values.length - 1)) * W, empty ? H - PAD : H - PAD - (v / max) * (H - PAD * 3)]);
  const line = smoothPath(points, H - PAD);
  const area = `${line} L${W},${H} L0,${H} Z`;
  const total = values.reduce((s, v) => s + v, 0);
  const shown = hover ?? null;

  return (
    <section className="rounded-2xl border border-line bg-surface shadow-card" aria-labelledby="earnings-title">
      <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
        <div>
          <p id="earnings-title" className="eyebrow">
            {metric === "revenue" ? "Earnings" : "Paid calls"} · last 30 days
          </p>
          <p className="mt-2 font-mono text-xl tracking-tight tabular-nums">
            {shown === null ? (metric === "revenue" ? `${usdg(total)} USDG` : `${total} calls`) : metric === "revenue" ? `${usdg(values[shown])} USDG` : `${values[shown]} calls`}
            <span className="ml-2 text-[12px] text-fg-subtle">{shown === null ? "total" : shortDay(daily[shown].day)}</span>
          </p>
        </div>
        <div role="tablist" aria-label="Chart metric" className="flex rounded-lg border border-line p-0.5 text-[12px]">
          {(["revenue", "calls"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={metric === m}
              onClick={() => setMetric(m)}
              className={`rounded-md px-3 py-1 capitalize ${metric === m ? "bg-raised text-fg" : "text-fg-subtle hover:text-fg"}`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 h-[200px] px-2 sm:px-5">
        <div className="relative h-full" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden>
          <defs>
            <linearGradient id="earn-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--color-signal)" stopOpacity={empty ? 0.05 : 0.32} />
              <stop offset="100%" stopColor="var(--color-signal)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--color-line)" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
          ))}
          <path d={area} fill="url(#earn-fill)" />
          <path d={line} fill="none" stroke="var(--color-signal)" strokeWidth="2" strokeOpacity={empty ? 0.35 : 1} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
          {shown !== null && (
            <line x1={points[shown][0]} x2={points[shown][0]} y1="0" y2={H} stroke="var(--color-line-strong)" vectorEffect="non-scaling-stroke" />
          )}
        </svg>
        {shown !== null && (
          <span
            aria-hidden
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-signal"
            style={{ left: `${(points[shown][0] / W) * 100}%`, top: `${(points[shown][1] / H) * 100}%` }}
          />
        )}
        <div className="absolute inset-0 flex">
          {daily.map((d, i) => (
            <button
              key={d.day}
              type="button"
              className="h-full flex-1 cursor-crosshair focus:outline-none"
              aria-label={`${shortDay(d.day)}: ${usdg(d.revenue)} USDG from ${d.calls} calls`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onClick={() => setHover(i)}
            />
          ))}
        </div>
        {empty && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="rounded-full border border-line bg-surface/90 px-4 py-2 text-center text-sm text-fg-muted backdrop-blur">
              Your first sale shows up here seconds after it settles.
            </p>
          </div>
        )}
        </div>
      </div>
      <div className="flex justify-between px-5 pb-4 pt-2 font-mono text-[10px] text-fg-subtle">
        <span>{shortDay(daily[0].day)}</span>
        <span>{shortDay(daily[Math.floor(daily.length / 2)].day)}</span>
        <span>Today</span>
      </div>
    </section>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="relative inline-block font-mono text-[12px] leading-none tracking-[1px]" aria-label={`${value} out of 5`}>
      <span className="text-line-strong">★★★★★</span>
      <span className="absolute inset-0 overflow-hidden text-amber" style={{ width: `${(value / 5) * 100}%` }}>
        ★★★★★
      </span>
    </span>
  );
}

function StatusDot({ status }: { status: SkillStats["status"] }) {
  const map = { live: ["bg-ok", "live"], failing: ["bg-amber", "hidden: failing checks"], removed: ["bg-fg-subtle", "removed"] } as const;
  const [color, label] = map[status];
  return (
    <span className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
      <span className={`h-1.5 w-1.5 rounded-full ${color}`} aria-hidden />
      {label}
    </span>
  );
}

function SkillTable({ skills }: { skills: SkillStats[] }) {
  return (
    <section className="min-w-0 rounded-2xl border border-line bg-surface shadow-card" aria-labelledby="skills-title">
      <div className="flex items-baseline justify-between border-b border-line px-5 py-3">
        <p id="skills-title" className="text-sm font-medium">
          Skills <span className="text-fg-subtle">{skills.length}</span>
        </p>
        <span className="font-mono text-[11px] text-fg-subtle">calls · revenue · share</span>
      </div>
      <ul className="divide-y divide-line">
        {skills.map((s, i) => (
          <li key={s.skill} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-5 py-4 md:grid-cols-[minmax(0,1fr)_64px_120px_150px]">
            <div className="min-w-0">
              <p className="flex items-center gap-2">
                <span className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: PALETTE[i % PALETTE.length] }} aria-hidden />
                {s.href ? (
                  <Link href={s.href} className="truncate text-[15px] text-fg hover:text-signal">
                    {s.name}
                  </Link>
                ) : (
                  <span className="truncate text-[15px] text-fg-muted">{s.name}</span>
                )}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 pl-4">
                <span className="font-mono text-[11px] text-fg-subtle">{usdg(s.price)} USDG / call</span>
                <StatusDot status={s.status} />
                {s.rating && (
                  <span className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
                    <Stars value={s.rating.average} /> {s.rating.average} ({s.rating.count})
                  </span>
                )}
                {s.kind === "independent" && <span className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">independent</span>}
              </p>
            </div>
            <p className="text-right font-mono text-[13px] tabular-nums text-fg-muted md:text-left">
              {s.calls}
              <span className="text-fg-subtle md:hidden"> calls</span>
            </p>
            <p className="col-span-2 font-mono text-[13px] tabular-nums md:col-span-1">
              <span className="text-fg">{usdg(s.revenue)}</span> <span className="text-[11px] text-fg-subtle">USDG</span>
              {s.buyers > 0 && <span className="block text-[11px] text-fg-subtle">{s.buyers} buyer{s.buyers === 1 ? "" : "s"}</span>}
            </p>
            <div className="col-span-2 flex items-center gap-2 md:col-span-1">
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
                <span className="block h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max(s.share * 100, s.calls ? 2 : 0)}%`, background: PALETTE[i % PALETTE.length] }} />
              </span>
              <span className="w-10 text-right font-mono text-[11px] tabular-nums text-fg-subtle">{Math.round(s.share * 100)}%</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RevenueMix({ skills, total }: { skills: SkillStats[]; total: string }) {
  // Each segment starts where the previous one ended, beginning at 12 o'clock.
  const segments = skills
    .map((s, i) => ({ s, color: PALETTE[i % PALETTE.length], len: s.share * 100 }))
    .filter((x) => x.len > 0)
    .map((x, i, all) => ({ ...x, offset: 25 - all.slice(0, i).reduce((t, y) => t + y.len, 0) }));
  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-card" aria-labelledby="mix-title">
      <p id="mix-title" className="eyebrow">
        Revenue mix
      </p>
      <div className="relative mx-auto mt-4 aspect-square w-full max-w-[200px]">
        <svg viewBox="0 0 42 42" className="h-full w-full" role="img" aria-label={segments.map((x) => `${x.s.name} ${Math.round(x.s.share * 100)}%`).join(", ") || "No revenue yet"}>
          <circle cx="21" cy="21" r="15.915" fill="none" stroke="var(--color-raised)" strokeWidth="4.5" />
          {segments.map(({ s, color, len, offset }) => {
            // A small gap between segments, except when one skill earns everything.
            const dash = segments.length > 1 ? Math.max(len - 0.6, 0.4) : 100;
            return (
              <circle
                key={s.skill}
                cx="21"
                cy="21"
                r="15.915"
                fill="none"
                stroke={color}
                strokeWidth="4.5"
                strokeDasharray={`${dash} ${100 - dash}`}
                strokeDashoffset={offset}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-lg tracking-tight tabular-nums">{usdg(total)}</span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">USDG total</span>
        </div>
      </div>
      <ul className="mt-5 space-y-2">
        {skills.slice(0, 6).map((s, i) => (
          <li key={s.skill} className="flex items-center gap-2 text-[12px]">
            <span className="h-2 w-2 shrink-0 rounded-[3px]" style={{ background: PALETTE[i % PALETTE.length] }} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-fg-muted">{s.name}</span>
            <span className="font-mono tabular-nums text-fg-subtle">{Math.round(s.share * 100)}%</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RecentSales({ sales }: { sales: Dashboard["recent"] }) {
  // Sales that settled after the page opened slide in.
  const [openedAt] = useState(() => Date.now());
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? sales : sales.slice(0, 8);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  return (
    <section className="min-w-0 rounded-2xl border border-line bg-surface shadow-card" aria-labelledby="recent-title">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <p id="recent-title" className="flex items-center gap-2 text-sm font-medium">
          <span className="live-dot h-1.5 w-1.5 rounded-full bg-signal" aria-hidden />
          Recent sales
        </p>
        <span className="font-mono text-[11px] text-fg-subtle">refreshes every 30s</span>
      </div>
      {sales.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-fg">No sales yet.</p>
          <p className="mt-1 text-sm text-fg-muted">When an agent pays for one of your skills, the payment lands here with its transaction.</p>
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((s) => (
            <li key={s.id} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-5 py-3 ${s.at > openedAt ? "animate-feed-in" : ""}`}>
              <div className="min-w-0">
                <p className="truncate text-sm text-fg">
                  {s.href ? (
                    <Link href={s.href} className="hover:text-signal">
                      {s.name}
                    </Link>
                  ) : (
                    s.name
                  )}
                </p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-fg-subtle">
                  from{" "}
                  <a href={explorerAddressUrl(s.payer)} target="_blank" rel="noopener noreferrer" className="hover:text-fg">
                    {shortHex(s.payer)}
                  </a>{" "}
                  · {timeAgo(Math.max(0, Math.round((now - s.at) / 1000)))}
                </p>
              </div>
              <div className="text-right">
                <p className="font-mono text-[13px] tabular-nums text-ok">+{usdg(s.amount)}</p>
                <a
                  href={`${ROBINHOOD_CHAIN.explorerUrl}/tx/${s.tx}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-mono text-[11px] text-fg-subtle hover:text-fg"
                >
                  tx ↗
                </a>
              </div>
            </li>
          ))}
        </ul>
      )}
      {sales.length > 8 && (
        <button type="button" onClick={() => setExpanded((v) => !v)} className="w-full border-t border-line py-3 text-center text-[13px] text-fg-muted hover:bg-raised hover:text-fg">
          {expanded ? "Show fewer" : `Show ${sales.length - 8} more`}
        </button>
      )}
    </section>
  );
}

function RecordSale({ skills, onRecorded }: { skills: SkillStats[]; onRecorded: () => void }) {
  const [skill, setSkill] = useState(skills[0]?.skill ?? "");
  const [tx, setTx] = useState("");
  const [state, setState] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!skills.length) return null;
  const messages: Record<string, string> = {
    no_matching_payment: "That transaction did not pay this skill's exact price to this wallet through an x402 authorization.",
    transaction_not_found: "Transaction not found on chain 4663.",
    transaction_failed: "That transaction failed on-chain.",
    unknown_skill: "Unknown skill.",
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setState(null);
    try {
      const res = await fetch("/api/sales", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ skill: skill || skills[0].skill, tx: tx.trim() }) });
      const body = await res.json();
      if (!res.ok) throw new Error(messages[body.error] ?? body.error ?? `HTTP ${res.status}`);
      setState(body.recorded ? { tone: "ok", text: "Recorded. It now counts toward your totals." } : { tone: "ok", text: "Already recorded." });
      setTx("");
      onRecorded();
    } catch (err) {
      setState({ tone: "warn", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="h-fit rounded-2xl border border-line bg-surface p-5 shadow-card">
      <p className="text-sm font-medium">Add a missing sale</p>
      <p className="mt-1 text-[12px] leading-relaxed text-fg-subtle">
        Sales through Merx Agent&apos;s skills are recorded automatically. For anything settled elsewhere, paste the transaction; it counts only if the
        chain shows the exact price paid to this wallet.
      </p>
      <label className="mt-4 block text-[11px] text-fg-subtle">
        Skill
        <select value={skill} onChange={(e) => setSkill(e.target.value)} className="mt-1 h-9 w-full rounded-lg border border-line bg-canvas px-2 text-sm text-fg focus:border-line-strong focus:outline-none">
          {skills.map((s) => (
            <option key={s.skill} value={s.skill}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-3 block text-[11px] text-fg-subtle">
        Transaction hash
        <input
          value={tx}
          onChange={(e) => setTx(e.target.value)}
          placeholder="0x…"
          spellCheck={false}
          required
          pattern="0x[0-9a-fA-F]{64}"
          className="mt-1 h-9 w-full rounded-lg border border-line bg-canvas px-3 font-mono text-[12px] text-fg placeholder:text-fg-subtle focus:border-line-strong focus:outline-none"
        />
      </label>
      <button type="submit" disabled={busy} className="mt-4 h-9 w-full rounded-lg border border-line-strong text-sm text-fg hover:bg-raised disabled:opacity-50">
        {busy ? "Checking on-chain…" : "Verify and add"}
      </button>
      {state && <p className={`mt-3 text-[12px] ${state.tone === "ok" ? "text-ok" : "text-amber"}`}>{state.text}</p>}
    </form>
  );
}

function NoSkills() {
  return (
    <div className="rounded-2xl border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="text-fg">No skills are paid to this wallet yet.</p>
      <p className="mt-1 text-sm text-fg-muted">
        <Link href="/list" className="text-fg underline hover:text-signal">
          List a skill
        </Link>{" "}
        with this wallet as its pay-to address and its sales will show up here.
      </p>
    </div>
  );
}
