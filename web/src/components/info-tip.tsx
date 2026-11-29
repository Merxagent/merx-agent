"use client";

import { useId } from "react";

// Hover/focus tooltip for metric definitions; the show/hide itself is pure CSS.
export function InfoTip({ text, className = "" }: { text: string; className?: string }) {
  const id = useId();
  return (
    <span className={`group/tip relative inline-flex align-middle ${className}`}>
      <button
        type="button"
        aria-describedby={id}
        aria-label="What does this mean?"
        className="flex size-4 items-center justify-center rounded-full text-fg-subtle hover:text-fg focus-visible:text-fg"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 7.2v4M8 4.8v.01" strokeLinecap="round" />
        </svg>
      </button>
      <span
        role="tooltip"
        id={id}
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 hidden w-60 max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-lg border border-line-strong bg-raised px-3 py-2 text-left font-sans text-xs font-normal normal-case leading-relaxed tracking-normal text-fg-muted shadow-card group-hover/tip:block group-focus-within/tip:block"
      >
        {text}
      </span>
    </span>
  );
}
