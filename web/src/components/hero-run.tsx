"use client";

import { useEffect, useState } from "react";
import { AgentGlyph } from "./agent-glyph";

// The hero shows the product doing its job: one Studio agent running step by step. Each skill lights up while it
// works, each rule checks what the previous step found, and the answer comes out with what it cost. The numbers
// are from a real test run of this agent and are labelled as an example, not a live feed.

type Step = { kind: "skill"; agent: string; name: string; key: string; price: string; ms: number; note: string } | { kind: "rule"; text: string; note: string };

const STEPS: Step[] = [
  { kind: "skill", agent: "warden", name: "Prompt Injection Scan", key: "warden/injection-scan", price: "0.002", ms: 3, note: "verdict: clean" },
  { kind: "rule", text: "continue if verdict is clean", note: "pass" },
  { kind: "skill", agent: "pulse", name: "Market Text Sentiment", key: "pulse/text-sentiment", price: "0.005", ms: 2, note: "label: bullish · 0.64" },
  { kind: "rule", text: "continue if label is bullish", note: "pass" },
  { kind: "skill", agent: "ticker", name: "Token Prices", key: "ticker/token-price", price: "0.002", ms: 232, note: "ETH $1,646.42" },
];

const TICK = 900;
const HOLD = 3200;

export function HeroRun() {
  // -1: waiting for input; 0..n-1: running that step; n: done.
  const [at, setAt] = useState(STEPS.length);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let n = -1;
    let timer = 0;
    const next = () => {
      n += 1;
      setAt(n);
      timer = window.setTimeout(n >= STEPS.length ? () => ((n = -2), next()) : next, n >= STEPS.length ? HOLD : n < 0 ? 700 : TICK);
    };
    timer = window.setTimeout(next, document.documentElement.dataset.booted ? 400 : 2500);
    return () => clearTimeout(timer);
  }, []);

  const done = at >= STEPS.length;
  return (
    <div className="border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium">Safe sentiment signal</p>
          <p className="truncate font-mono text-[11px] text-fg-subtle">built in Studio · example run</p>
        </div>
        <span className="shrink-0 border border-line-strong px-2 py-1 font-mono text-[11px] text-fg">0.020 USDG / call</span>
      </div>

      <div className="border-b border-line px-4 py-3 font-mono text-[12px]">
        <span className="text-fg-subtle">input </span>
        <span className="text-fg">&quot;ETH breaks out as ETF inflows hit a record&quot;</span>
      </div>

      <ol className="px-4 py-2">
        {STEPS.map((s, i) => {
          const state = at < i ? "wait" : at === i ? "run" : "ok";
          return (
            <li key={i} className={`flex items-center gap-3 border-b border-line/60 py-2.5 transition-opacity duration-300 last:border-b-0 ${state === "wait" ? "opacity-35" : "opacity-100"}`}>
              {s.kind === "skill" ? (
                <AgentGlyph id={s.agent} size={30} className={state === "run" ? "hero-run-active" : ""} />
              ) : (
                <span aria-hidden="true" className="flex size-[30px] items-center justify-center font-mono text-[13px] text-fg-subtle">
                  if
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] text-fg">{s.kind === "skill" ? s.name : s.text}</span>{" "}
                <span className="block truncate font-mono text-[10px] text-fg-subtle">
                  {state === "ok" ? s.note : s.kind === "skill" ? s.key : "rule"}
                </span>
              </span>
              <span className={`w-[52px] shrink-0 text-right font-mono text-[11px] ${state === "ok" ? "text-fg-muted" : "text-fg-subtle"}`}>
                {state === "run" ? "…" : state === "ok" ? (s.kind === "skill" ? `${s.ms} ms` : "pass") : ""}
              </span>
            </li>
          );
        })}
      </ol>

      <div className={`grid grid-cols-3 border-t border-line font-mono text-[11px] transition-opacity duration-500 ${done ? "opacity-100" : "opacity-30"}`}>
        <div className="px-4 py-3">
          <p className="text-fg-subtle">skills cost</p>
          <p className="mt-1 text-[14px] text-fg">0.009</p>
        </div>
        <div className="border-l border-line px-4 py-3">
          <p className="text-fg-subtle">buyer paid</p>
          <p className="mt-1 text-[14px] text-fg">0.020</p>
        </div>
        <div className="border-l border-line px-4 py-3">
          <p className="text-fg-subtle">creator keeps</p>
          <p className="mt-1 text-[14px] text-signal">0.011</p>
        </div>
      </div>
    </div>
  );
}
