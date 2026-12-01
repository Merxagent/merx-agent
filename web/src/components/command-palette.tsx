"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { agents, listedSkills } from "@/lib/data";
import { formatAmount } from "@/lib/format";

type Item = { href: string; title: string; subtitle: string; group: "Pages" | "Agents" | "Skills" };

const PAGES: Item[] = [
  { href: "/", title: "Home", subtitle: "Overview of Merx Agent", group: "Pages" },
  { href: "/get-started", title: "Get started", subtitle: "Wallet, chain 4663 and USDG in four steps", group: "Pages" },
  { href: "/marketplace", title: "Marketplace", subtitle: "Browse and compare skills", group: "Pages" },
  { href: "/payments", title: "My payments", subtitle: "Calls you paid for, with transactions", group: "Pages" },
  { href: "/dashboard", title: "Seller dashboard", subtitle: "Earnings, buyers and sales for a pay-to wallet", group: "Pages" },
  { href: "/leaderboard", title: "Leaderboard", subtitle: "Skills and sellers ranked by paying buyers", group: "Pages" },
  { href: "/arena", title: "Merx Arena", subtitle: "Skills ranked by measured accuracy on public benchmarks", group: "Pages" },
  { href: "/recipes", title: "Recipes", subtitle: "Workflows that chain skills, with code and cost", group: "Pages" },
  { href: "/network", title: "Network", subtitle: "Agents, payment rails and chain status", group: "Pages" },
  { href: "/status", title: "Status", subtitle: "Live checks of the payment path and the chain", group: "Pages" },
  { href: "/developers", title: "Developers", subtitle: "SDK, facilitator, API and A2A", group: "Pages" },
  { href: "/sdk", title: "SDK", subtitle: "Install, what it is for, and every release", group: "Pages" },
  { href: "/list", title: "Sell a skill", subtitle: "Build a manifest and accept payments with the SDK", group: "Pages" },
  { href: "/wallet", title: "Spending policies", subtitle: "Design limits for an agent wallet", group: "Pages" },
  { href: "/security", title: "Trust center", subtitle: "Security model and controls", group: "Pages" },
  { href: "/methodology", title: "Methodology", subtitle: "Where every piece of data comes from", group: "Pages" },
  { href: "/terms", title: "Terms of use", subtitle: "Responsibilities and disclaimers", group: "Pages" },
];

const ITEMS: Item[] = [
  ...PAGES,
  ...agents.map((a) => ({ href: `/agents/${a.id}`, title: a.name, subtitle: `${a.category} agent · ${a.tagline}`, group: "Agents" as const })),
  ...listedSkills.map((s) => ({
    href: `/agents/${s.agentId}#${s.id}`,
    title: s.name,
    subtitle: `${s.agentName} · ${formatAmount(s.price.amount, s.price.token)} per ${s.unit}`,
    group: "Skills" as const,
  })),
];

export const OPEN_PALETTE_EVENT = "merx:open-palette";

export function CommandPalette() {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? ITEMS.filter((i) => `${i.title} ${i.subtitle}`.toLowerCase().includes(q)) : ITEMS.filter((i) => i.group === "Pages");
    return list.slice(0, 12);
  }, [query]);

  function open() {
    setQuery("");
    setActive(0);
    dialogRef.current?.showModal();
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function go(item: Item) {
    dialogRef.current?.close();
    router.push(item.href);
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing = target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        open();
      }
    };
    const onOpen = () => open();
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, onOpen);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="flex h-9 items-center gap-2 rounded-lg border border-line px-3 text-sm text-fg-subtle transition-colors hover:border-line-strong hover:text-fg-muted"
      >
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="9" cy="9" r="5.5" />
          <path d="M13 13l4 4" />
        </svg>
        <span className="hidden 2xl:inline">Search</span>
        <kbd className="hidden rounded border border-line px-1.5 font-mono text-[10px] 2xl:inline">⌘K</kbd>
      </button>

      <dialog
        ref={dialogRef}
        aria-label="Search Merx Agent"
        onClick={(e) => e.target === dialogRef.current && dialogRef.current?.close()}
        className="m-auto mt-[12vh] w-[min(640px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-line-strong bg-surface p-0 text-fg shadow-card"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <svg viewBox="0 0 20 20" className="size-4 text-fg-subtle" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <circle cx="9" cy="9" r="5.5" />
            <path d="M13 13l4 4" />
          </svg>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(results.length - 1, a + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === "Enter" && results[active]) {
                e.preventDefault();
                go(results[active]);
              }
            }}
            placeholder="Search agents, skills and pages"
            aria-label="Search agents, skills and pages"
            aria-controls="palette-results"
            aria-activedescendant={results[active] ? `palette-${active}` : undefined}
            className="h-14 flex-1 bg-transparent text-[15px] text-fg placeholder:text-fg-subtle focus:outline-none"
          />
          <kbd className="rounded border border-line px-1.5 font-mono text-[10px] text-fg-subtle">esc</kbd>
        </div>
        <ul id="palette-results" role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {results.length === 0 && <li className="px-3 py-8 text-center text-sm text-fg-muted">No matches for &ldquo;{query}&rdquo;</li>}
          {results.map((item, i) => (
            <li
              key={`${item.group}-${item.href}`}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => go(item)}
              className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 ${i === active ? "bg-raised" : ""}`}
            >
              <span className="w-14 shrink-0 font-mono text-[10px] uppercase tracking-wider text-fg-subtle">{item.group.slice(0, -1)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-fg">{item.title}</span>
                <span className="block truncate text-xs text-fg-subtle">{item.subtitle}</span>
              </span>
              {i === active && <span className="font-mono text-[11px] text-fg-subtle">↵</span>}
            </li>
          ))}
        </ul>
      </dialog>
    </>
  );
}
