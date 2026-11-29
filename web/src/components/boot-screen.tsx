"use client";

import { useState } from "react";

// A short boot sequence over the home page on the first visit of a session. It fades out on its own after about two
// seconds (pure CSS, so it also clears without JavaScript), a click skips it, a head script hides it for the rest of
// the session, and it never shows to people who prefer reduced motion. Every line states something true right now.
export function BootScreen({ lines }: { lines: { text: string; status: string; ok: boolean }[] }) {
  const [skipped, setSkipped] = useState(false);
  if (skipped) return null;
  return (
    <div
      className="boot-screen fixed inset-0 z-[60] flex cursor-pointer items-center justify-center bg-canvas px-6"
      onClick={() => setSkipped(true)}
      role="presentation"
    >
      <div className="w-full max-w-xl font-mono text-[12px] leading-[2] text-fg-muted">
        <p className="boot-line mb-4 flex items-center gap-3 text-fg" style={{ animationDelay: "0ms" }}>
          <span className="font-display text-[13px] font-extrabold tracking-[0.3em]">MERX</span>
          <span className="text-fg-subtle">agent market</span>
        </p>
        {lines.map((l, i) => (
          <p key={l.text} className="boot-line flex justify-between gap-6" style={{ animationDelay: `${180 + i * 260}ms` }}>
            <span>
              <span className="text-fg-subtle">›</span> {l.text}
            </span>
            <span className={l.ok ? "text-signal" : "text-amber"}>{l.status}</span>
          </p>
        ))}
        <div className="boot-line mt-5 flex items-center justify-between border-t border-line pt-3 text-[11px] text-fg-subtle" style={{ animationDelay: `${180 + lines.length * 260}ms` }}>
          <span>handshake · robinhood chain 4663</span>
          <span>click to skip</span>
        </div>
      </div>
    </div>
  );
}

/** Runs before paint: after the first visit in a session, the boot screen stays hidden. */
export const BOOT_SCRIPT = `document.documentElement.classList.add("js");try{var s=sessionStorage;if(s.getItem("merx-boot"))document.documentElement.dataset.booted="1";else s.setItem("merx-boot","1")}catch(e){}`;
