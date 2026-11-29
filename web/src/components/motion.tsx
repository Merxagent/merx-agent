"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

const noopSubscribe = () => () => {};

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789$#%&/<>*+=";
const prefersReduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const bootDelay = () => (document.documentElement.dataset.booted ? 250 : 2450);

/**
 * Text that decodes itself from random glyphs, left to right, once it is on screen. The server renders the final
 * text, so it reads correctly without JavaScript and for reduced motion.
 */
export function ScrambleText({ text, className = "", delay = 0 }: { text: string; className?: string; delay?: number }) {
  // null while not animating: the page then holds the plain text once, which is what readers, search engines and
  // copy-paste see. The decoding overlay exists only for the second or so it runs.
  const [shown, setShown] = useState<string | null>(null);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (prefersReduced()) return;
    let raf = 0;
    let timer = 0;
    const run = () => {
      const start = performance.now();
      const duration = 900 + text.length * 22;
      const tick = (now: number) => {
        const p = Math.min(1, (now - start) / duration);
        const fixed = Math.floor(p * text.length);
        setShown(
          text
            .split("")
            .map((c, i) => (i < fixed || c === " " ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]))
            .join(""),
        );
        if (p < 1) raf = requestAnimationFrame(tick);
        else setShown(null);
      };
      raf = requestAnimationFrame(tick);
    };
    timer = window.setTimeout(run, bootDelay() + delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
    };
  }, [text, delay]);

  return (
    // The real text always holds the layout; while decoding it turns transparent under the glyph overlay.
    <span ref={ref} className={`relative ${className}`}>
      <span className={shown === null ? "" : "text-transparent"}>{text}</span>
      {shown !== null && (
        <span aria-hidden="true" className="pointer-events-none absolute top-0 left-0 whitespace-nowrap">
          {shown}
        </span>
      )}
    </span>
  );
}

/**
 * A looping strip (ticker, marquee). The server renders the items once, so readers and crawlers see each item one
 * time; the second copy that makes the loop seamless is added in the browser only.
 */
export function LoopTrack({ children, className = "" }: { children: ReactNode; className?: string }) {
  // true in the browser, false while server-rendering and hydrating.
  const copy = useSyncExternalStore(noopSubscribe, () => true, () => false);
  return (
    <div className={className}>
      {children}
      {copy && (
        <div aria-hidden="true" inert className="contents">
          {children}
        </div>
      )}
    </div>
  );
}

/** A number that counts up from zero the first time it scrolls into view. */
export function CountUp({
  value,
  decimals = 0,
  suffix = "",
  grouping = true,
  className = "",
}: {
  value: number;
  decimals?: number;
  suffix?: string;
  /** Thousands separators; off for identifiers such as a chain ID. */
  grouping?: boolean;
  className?: string;
}) {
  const [n, setN] = useState(value);
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReduced()) return;
    let raf = 0;
    let done = false;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || done) return;
      done = true;
      const start = performance.now();
      const tick = (now: number) => {
        const p = Math.min(1, (now - start) / 1400);
        setN(value * (1 - Math.pow(1 - p, 3)));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      setN(0);
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [value]);

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping })}
      {suffix}
    </span>
  );
}

/**
 * Watches every [data-reveal] element on the page and marks it .is-in when it scrolls into view. CSS does the rest.
 * Without JavaScript (no .js class on <html>) everything is simply visible.
 */
export function RevealObserver() {
  // Runs again on every client-side navigation, so a page reached by a link reveals its own sections.
  const pathname = usePathname();
  useEffect(() => {
    const els = [...document.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-in)")];
    if (prefersReduced() || !("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.08 },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [pathname]);
  return null;
}
