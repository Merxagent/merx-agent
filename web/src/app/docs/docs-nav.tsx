"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DOCS } from "./docs-ui";

export function DocsNav() {
  const path = usePathname();
  const groups = [...new Set(DOCS.map((d) => d.group))];
  return (
    <nav aria-label="Documentation" className="lg:sticky lg:top-24 lg:self-start">
      <p className="font-display text-[15px] font-semibold">Docs</p>
      <div className="mt-4 flex gap-6 overflow-x-auto pb-2 lg:block lg:space-y-6 lg:overflow-visible lg:pb-0">
        {groups.map((group) => (
          <div key={group} className="shrink-0">
            <p className="text-[12px] text-fg-subtle">{group}</p>
            <ul className="mt-2 flex gap-4 lg:block lg:space-y-0.5 lg:border-l lg:border-line">
              {DOCS.filter((d) => d.group === group).map((d) => {
                const active = path === d.href;
                return (
                  <li key={d.href}>
                    <Link
                      href={d.href}
                      aria-current={active ? "page" : undefined}
                      className={`block whitespace-nowrap py-1 text-[14px] lg:-ml-px lg:border-l lg:pl-4 ${active ? "border-signal text-fg" : "border-transparent text-fg-muted hover:text-fg"}`}
                    >
                      {d.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
