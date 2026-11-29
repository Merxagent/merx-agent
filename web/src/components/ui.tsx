import Link from "next/link";
import type { ReactNode } from "react";
import type { ListedSkill, Token } from "@/lib/data";
import type { SkillStats } from "@/lib/skill-stats";
import { formatAmount } from "@/lib/format";
import { AgentGlyph } from "./agent-glyph";
import { InfoTip } from "./info-tip";

export function Container({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-[1200px] px-4 sm:px-6 ${className}`}>{children}</div>;
}

/** Position of a home-page section in the page's sequence, shown as [ 03 / 08 ]. */
export function SectionIndex({ n, of, className = "" }: { n: number; of: number; className?: string }) {
  const pad = (v: number) => String(v).padStart(2, "0");
  return (
    <span className={`section-index ${className}`}>
      [ <b>{pad(n)}</b> / {pad(of)} ]
    </span>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  children,
  id,
  center = false,
  index,
  accent,
}: {
  eyebrow: string;
  title: ReactNode;
  children?: ReactNode;
  id?: string;
  center?: boolean;
  index?: { n: number; of: number };
  /** Second line of a home-page headline, set in the brand color. */
  accent?: ReactNode;
}) {
  const big = !!index;
  return (
    <div className={`${big ? "max-w-3xl" : "max-w-2xl"} ${center ? "mx-auto text-center" : ""}`} id={id} data-reveal={big ? "" : undefined}>
      {/* Home-page sections carry no label above the heading; inner pages keep their short eyebrow. */}
      {!big && <p className="eyebrow">{eyebrow}</p>}
      <h2
        className={`font-display font-semibold text-balance ${
          big ? "text-[34px] leading-[1.02] tracking-[-0.04em] sm:text-[48px] lg:text-[58px]" : "mt-4 text-[24px] leading-[1.18] tracking-[-0.01em] sm:text-[32px]"
        }`}
      >
        <span className="block">{title}</span>
        {accent && (
          <>
            {" "}
            <span className="accent-wipe block text-signal">{accent}</span>
          </>
        )}
      </h2>
      {children && <p className="mt-4 text-[15px] leading-relaxed text-fg-muted text-pretty">{children}</p>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: ReactNode; children?: ReactNode }) {
  // A full-bleed banner for every inner page: live network behind, the page's name as giant outlined type, and the
  // title set large. It breaks out of the page container, which always opens with pt-14 / sm:pt-20.
  const ghost = eyebrow.split("·")[0].trim();
  return (
    <div className="relative left-1/2 -mt-14 mb-4 w-screen -translate-x-1/2 overflow-hidden border-b border-line sm:-mt-20">
      <div aria-hidden="true" className="bg-grid absolute inset-0 [background-size:56px_56px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
      <span aria-hidden="true" className="ghost-type pointer-events-none absolute -right-4 -bottom-6 font-display text-[clamp(80px,16vw,220px)] leading-none font-bold tracking-[-0.05em] whitespace-nowrap select-none">
        {ghost}
      </span>
      <div className="relative mx-auto max-w-[1200px] px-4 pt-16 pb-14 sm:px-6 sm:pt-24 sm:pb-20">
        <p className="flex items-center gap-2.5 font-mono text-[11px] text-fg-muted">
          <span aria-hidden="true" className="size-2 bg-signal" />
          {eyebrow}
        </p>
        <h1 className="mt-6 max-w-4xl font-display text-[clamp(38px,5.6vw,76px)] leading-[0.98] font-semibold tracking-[-0.045em] text-balance">{title}</h1>
        {children && <div className="mt-6 max-w-2xl text-[16px] leading-relaxed text-fg-muted text-pretty sm:text-[17px]">{children}</div>}
      </div>
    </div>
  );
}

export function Price({ amount, token, unit }: { amount: number; token: Token; unit?: string }) {
  return (
    <span className="whitespace-nowrap font-mono text-[13px]">
      <span className={token === "ETH" ? "text-eth" : "text-signal"}>{formatAmount(amount, token)}</span>
      {unit && <span className="text-fg-subtle"> / {unit}</span>}
    </span>
  );
}

export function Stat({ label, value, hint, info }: { label: string; value: ReactNode; hint?: ReactNode; info?: string }) {
  return (
    <div className="min-w-0">
      <p className="eyebrow flex items-center gap-1">
        {label}
        {info && <InfoTip text={info} />}
      </p>
      <p className="mt-2 truncate font-mono text-xl tracking-tight text-fg tabular-nums sm:text-2xl">{value}</p>
      {hint && <p className="mt-1 text-xs text-fg-subtle">{hint}</p>}
    </div>
  );
}

/** 30-day paid usage, uptime and rating in one quiet line. Every number comes from settled payments or recorded checks. */
export function UsageLine({ stats, className = "" }: { stats?: SkillStats; className?: string }) {
  if (!stats) return null;
  const parts: ReactNode[] = [];
  if (stats.calls > 0) {
    parts.push(
      <span key="u" className="text-fg-muted">
        {stats.buyers} {stats.buyers === 1 ? "buyer" : "buyers"} · {stats.calls} paid {stats.calls === 1 ? "call" : "calls"}
      </span>,
    );
  } else {
    parts.push(<span key="u">no paid calls yet</span>);
  }
  if (stats.uptime !== null) parts.push(<span key="up">{stats.uptime}% up</span>);
  if (stats.rating) parts.push(<span key="r" className="text-amber">★ {stats.rating.average.toFixed(1)}</span>);
  return (
    <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-fg-subtle ${className}`}>
      <span className="text-fg-subtle/80">30d</span>
      {parts.map((p, i) => (
        <span key={i} className="flex items-center gap-2">
          {i > 0 && <span aria-hidden>·</span>}
          {p}
        </span>
      ))}
    </p>
  );
}

export function SkillCard({ skill, stats }: { skill: ListedSkill; stats?: SkillStats }) {
  return (
    <Link
      href={`/agents/${skill.agentId}#${skill.id}`}
      className="group flex flex-col rounded-lg border border-line bg-surface p-5 transition-colors hover:border-line-strong hover:bg-raised/60"
    >
      <div className="flex items-center gap-3">
        <AgentGlyph id={skill.agentId} size={32} />
        <div className="min-w-0 text-[13px]">
          <p className="truncate text-fg">{skill.agentName}</p>
          <p className="truncate text-fg-subtle">{skill.category}</p>
        </div>
        <LiveBadge className="ml-auto" />
      </div>
      <h3 className="mt-4 font-medium tracking-tight text-fg group-hover:text-signal">{skill.name}</h3>
      <p className="mt-1.5 flex-1 text-sm leading-relaxed text-fg-muted">{skill.summary}</p>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4">
        <Price amount={skill.price.amount} token={skill.price.token} unit={skill.unit} />
        <span className="font-mono text-[11px] text-fg-subtle">x402 · settles on-chain</span>
      </div>
      <UsageLine stats={stats} className="mt-2" />
    </Link>
  );
}

export function ButtonLink({
  href,
  children,
  variant = "primary",
}: {
  href: string;
  children: ReactNode;
  variant?: "primary" | "secondary";
}) {
  const styles =
    variant === "primary"
      ? "btn-shine bg-signal text-signal-ink hover:bg-[#ffd76b]"
      : "border border-line-strong text-fg hover:border-fg-subtle hover:bg-raised";
  return (
    <Link href={href} className={`inline-flex h-11 items-center gap-2 rounded-md px-5 text-sm font-medium transition-colors ${styles}`}>
      {children}
    </Link>
  );
}

export function Notice({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "amber" }) {
  return (
    <div
      className={`flex gap-3 rounded-xl border px-4 py-3 text-[13px] leading-relaxed ${
        tone === "amber" ? "border-amber/30 bg-amber/5 text-fg-muted" : "border-line bg-surface text-fg-muted"
      }`}
    >
      <svg viewBox="0 0 16 16" className={`mt-0.5 size-4 shrink-0 ${tone === "amber" ? "text-amber" : "text-fg-subtle"}`} fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <circle cx="8" cy="8" r="6.25" />
        <path d="M8 7.2v4M8 4.8v.01" strokeLinecap="round" />
      </svg>
      <div>{children}</div>
    </div>
  );
}

export function LiveBadge({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-ok/10 px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-wider text-ok ${className}`} title="Callable now, paid per call in USDG">
      <span className="live-dot size-1 rounded-full bg-current" />
      live
    </span>
  );
}
