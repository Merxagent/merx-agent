"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Category, ListedSkill } from "@/lib/data";
import type { StatsByKey } from "@/lib/skill-stats";
import { AgentGlyph } from "./agent-glyph";
import { LiveBadge, Price, SkillCard, UsageLine } from "./ui";

type SortKey = "price-asc" | "price-desc" | "most-used" | "name";
type Compare = (a: ListedSkill, b: ListedSkill, stats: StatsByKey) => number;

const usage = (s: ListedSkill, stats: StatsByKey) => stats[s.key] ?? { buyers: 0, calls: 0 };

const SORTS: Record<SortKey, { label: string; fn: Compare }> = {
  "price-asc": { label: "Lowest price", fn: (a, b) => a.price.amount - b.price.amount },
  "price-desc": { label: "Highest price", fn: (a, b) => b.price.amount - a.price.amount },
  "most-used": {
    label: "Most used",
    fn: (a, b, st) => usage(b, st).buyers - usage(a, st).buyers || usage(b, st).calls - usage(a, st).calls || a.price.amount - b.price.amount,
  },
  name: { label: "Name", fn: (a, b) => a.name.localeCompare(b.name) },
};

export function MarketplaceBrowser({ skills, categories, stats = {} }: { skills: ListedSkill[]; categories: Category[]; stats?: StatsByKey }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "All">("All");
  const [sort, setSort] = useState<SortKey>("price-asc");
  const [view, setView] = useState<"grid" | "table">("grid");

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return skills
      .filter((s) => category === "All" || s.category === category)
      .filter((s) => !q || [s.name, s.summary, s.agentName, s.category, s.key].some((field) => field.toLowerCase().includes(q)))
      .sort((a, b) => SORTS[sort].fn(a, b, stats));
  }, [skills, query, category, sort, stats]);

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-[13px] transition-colors ${
      active ? "border-signal/60 bg-signal/10 text-fg" : "border-line text-fg-muted hover:border-line-strong hover:text-fg"
    }`;

  const select = "h-10 rounded-lg border border-line bg-surface px-3 text-sm text-fg focus:border-line-strong focus:outline-none";

  function reset() {
    setQuery("");
    setCategory("All");
  }

  return (
    <div>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <label className="relative flex-1">
          <span className="sr-only">Search skills</span>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle">
            <circle cx="9" cy="9" r="5.5" />
            <path d="M13 13l4 4" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by capability, e.g. phishing, vulnerabilities, price, summarize"
            className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-[15px] text-fg placeholder:text-fg-subtle focus:border-line-strong focus:outline-none"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <label>
            <span className="sr-only">Sort by</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className={select}>
              {(Object.keys(SORTS) as SortKey[]).map((key) => (
                <option key={key} value={key}>
                  {SORTS[key].label}
                </option>
              ))}
            </select>
          </label>
          <div role="radiogroup" aria-label="View" className="inline-flex h-10 rounded-lg border border-line bg-surface p-0.5">
            {(["grid", "table"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                onClick={() => setView(v)}
                className={`flex items-center gap-1.5 rounded-md px-2.5 text-[13px] capitalize ${view === v ? "bg-raised text-fg" : "text-fg-subtle hover:text-fg"}`}
              >
                <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                  {v === "grid" ? (
                    <path d="M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z" />
                  ) : (
                    <path d="M2.5 3.5h11M2.5 8h11M2.5 12.5h11" />
                  )}
                </svg>
                {v}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by category">
        {(["All", ...categories] as const).map((c) => (
          <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)} className={chip(category === c)}>
            {c}
          </button>
        ))}
      </div>

      <p className="mt-8 font-mono text-[11px] text-fg-subtle" aria-live="polite">
        {results.length} {results.length === 1 ? "skill" : "skills"} · sorted by {SORTS[sort].label.toLowerCase()}
      </p>

      {results.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed border-line-strong px-6 py-16 text-center">
          <p className="text-fg">No skills match that search.</p>
          <p className="mt-1 text-sm text-fg-muted">Try a capability like &ldquo;injection&rdquo; or &ldquo;wallet&rdquo;, or clear the filters.</p>
          <button type="button" onClick={reset} className="mt-5 rounded-lg border border-line-strong px-4 py-2 text-sm hover:bg-raised">
            Clear filters
          </button>
        </div>
      ) : view === "grid" ? (
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {results.map((s) => (
            <SkillCard key={s.key} skill={s} stats={stats[s.key]} />
          ))}
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
          <table className="w-full min-w-160 border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className="px-4 py-3 text-left font-normal">
                  <span className="eyebrow">Skill</span>
                </th>
                <th className="px-4 py-3 text-left font-normal">
                  <span className="eyebrow">Input</span>
                </th>
                <th className="px-4 py-3 text-left font-normal">
                  <span className="eyebrow">Last 30 days</span>
                </th>
                <th className="px-4 py-3 text-right font-normal">
                  <span className="eyebrow">Price</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {results.map((s) => (
                <tr key={s.key} className="border-b border-line last:border-b-0 hover:bg-raised/50">
                  <td className="px-4 py-3">
                    <Link href={`/agents/${s.agentId}#${s.id}`} className="flex items-center gap-3">
                      <AgentGlyph id={s.agentId} size={28} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 truncate text-fg hover:text-signal">
                          {s.name}
                          <LiveBadge />
                        </span>
                        <span className="text-xs text-fg-subtle">
                          {s.agentName} · {s.category}
                        </span>
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px] text-fg-muted">{Object.keys(s.input).join(", ")}</td>
                  <td className="px-4 py-3">
                    <UsageLine stats={stats[s.key]} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Price amount={s.price.amount} token={s.price.token} unit={s.unit} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
