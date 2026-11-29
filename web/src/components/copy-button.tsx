"use client";

import { useState } from "react";

/** A live Merx Agent badge with a button that copies its README markdown. */
export function BadgeRow({ src, link }: { src: string; link: string }) {
  const markdown = `[![Merx Agent](${src})](${link})`;
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2">
      <span className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">Badge</span>
      {/* eslint-disable-next-line @next/next/no-img-element -- a live SVG badge, shown exactly as it renders in a README */}
      <img src={src} alt="Merx Agent badge for this skill" height={20} className="h-5 w-auto justify-self-start" />
      <CopyButton text={markdown} label="Copy README badge" className="h-6!" />
    </div>
  );
}

export function CopyButton({ text, label = "Copy", className = "" }: { text: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard can be blocked (insecure context, permissions); leave the text selectable instead.
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Copied" : label}
      className={`flex h-7 items-center gap-1.5 rounded-md border border-[#2b3139] bg-[#14171b] px-2 font-mono text-[11px] text-[#a0a7b0] transition-colors hover:text-[#eceef1] ${className}`}
    >
      {copied ? (
        <svg viewBox="0 0 16 16" className="size-3.5 text-[#ffc940]" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M3 8.5l3 3 7-7" />
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="5" y="5" width="8.5" height="8.5" rx="1.5" />
          <path d="M10.5 5V3.5A1.5 1.5 0 0 0 9 2H3.5A1.5 1.5 0 0 0 2 3.5V9a1.5 1.5 0 0 0 1.5 1.5H5" />
        </svg>
      )}
      <span className="hidden sm:inline">{copied ? "Copied" : label}</span>
    </button>
  );
}
