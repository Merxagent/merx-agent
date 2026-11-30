"use client";

// The roadmap as tabs: All, Live, Next and Planned. The underline slides to the chosen tab and the cards come in
// one after another; with reduced motion both simply appear.

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

export type RoadmapEntry = {
  title: string;
  body: string;
  status: "Live" | "Next" | "Waiting on" | "Later";
  area: string | null;
  href: string | null;
  note?: string;
};

const TABS = [
  { id: "all", label: "All", match: () => true },
  { id: "live", label: "Live", match: (e: RoadmapEntry) => e.status === "Live" },
  { id: "next", label: "Next", match: (e: RoadmapEntry) => e.status === "Next" },
  { id: "planned", label: "Planned", match: (e: RoadmapEntry) => e.status === "Waiting on" || e.status === "Later" },
] as const;
type TabId = (typeof TABS)[number]["id"];

const STATUS_STYLE: Record<RoadmapEntry["status"], string> = {
  Live: "border-ice/40 text-ice",
  Next: "border-signal/50 text-signal",
  "Waiting on": "border-amber/40 text-amber",
  Later: "border-line-strong text-fg-subtle",
};

const FIRST = 9;

function Card({ entry, index }: { entry: RoadmapEntry; index: number }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className={`border px-2 py-0.5 font-mono text-[10px] ${STATUS_STYLE[entry.status]}`}>{entry.status === "Waiting on" ? "Waiting" : entry.status}</span>
        {entry.area && <span className="truncate font-mono text-[10px] text-fg-subtle">{entry.area}</span>}
      </div>
      <h3 className="mt-4 font-display text-[16px] leading-snug font-semibold tracking-[-0.01em] text-fg">
        {entry.title}
        {entry.href && (
          <span aria-hidden="true" className="ml-1.5 text-[12px] text-fg-subtle transition-colors group-hover:text-signal">
            {entry.href.startsWith("http") ? "↗" : "→"}
          </span>
        )}
      </h3>
      <p className="mt-1.5 text-[13px] leading-relaxed text-fg-muted">{entry.body}</p>
      {entry.note && <p className="mt-2 text-[12px] text-amber">Waiting on {entry.note}</p>}
    </>
  );
  // Each card draws its own right and bottom edge, so an unfilled last row stays the page colour.
  const className = "roadmap-in group block h-full border-r border-b border-line bg-canvas p-5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-signal";
  const style = { "--i": Math.min(index, 11) } as CSSProperties;
  if (!entry.href) return <div className={className} style={style}>{body}</div>;
  return entry.href.startsWith("http") ? (
    <a href={entry.href} target="_blank" rel="noopener noreferrer" className={`${className} hover:bg-surface`} style={style}>
      {body}
    </a>
  ) : (
    <Link href={entry.href} className={`${className} hover:bg-surface`} style={style}>
      {body}
    </Link>
  );
}

export function RoadmapTabs({ entries }: { entries: RoadmapEntry[] }) {
  const [tab, setTab] = useState<TabId>("all");
  const [expanded, setExpanded] = useState(false);
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);

  // Measure the chosen tab so the underline can slide to it, and follow it when the layout changes.
  useLayoutEffect(() => {
    const measure = () => {
      const el = refs.current[tab];
      if (el) setBar({ left: el.offsetLeft, width: el.offsetWidth });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [tab]);

  const active = TABS.find((t) => t.id === tab)!;
  const shown = entries.filter(active.match);
  const visible = expanded ? shown : shown.slice(0, FIRST);

  const choose = (id: TabId) => {
    setTab(id);
    setExpanded(false);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length];
    choose(next.id);
    refs.current[next.id]?.focus();
  };

  return (
    <div className="mt-10">
      <div role="tablist" aria-label="Roadmap" onKeyDown={onKey} className="relative flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map((t) => {
          const count = entries.filter(t.match).length;
          const selected = t.id === tab;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              role="tab"
              id={`roadmap-tab-${t.id}`}
              aria-selected={selected}
              aria-controls="roadmap-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => choose(t.id)}
              className={`relative shrink-0 px-4 py-3 text-[14px] transition-colors outline-none focus-visible:text-fg ${selected ? "text-fg" : "text-fg-subtle hover:text-fg-muted"}`}
            >
              {t.label}
              <span className={`ml-2 font-mono text-[11px] tabular-nums ${selected ? "text-signal" : "text-fg-subtle"}`}>{count}</span>
            </button>
          );
        })}
        {bar && <span aria-hidden="true" className="roadmap-bar absolute -bottom-px left-0 h-0.5 bg-signal" style={{ width: bar.width, transform: `translateX(${bar.left}px)` }} />}
      </div>

      <div id="roadmap-panel" role="tabpanel" aria-labelledby={`roadmap-tab-${tab}`}>
        {/* A new key per tab replays the entrance, so switching tabs reads as a change and not a jump. */}
        <div key={`${tab}-${expanded}`} className="mt-6 grid border-t border-l border-line sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((e, i) => (
            <Card key={e.title} entry={e} index={i} />
          ))}
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px]">
          {shown.length > FIRST && (
            <button type="button" onClick={() => setExpanded((x) => !x)} className="text-fg underline underline-offset-4 hover:text-signal">
              {expanded ? "Show less" : `Show all ${shown.length}`}
            </button>
          )}
          <Link href="/roadmap" className="text-fg-muted hover:text-signal">
            See the full roadmap →
          </Link>
        </div>
      </div>
    </div>
  );
}
