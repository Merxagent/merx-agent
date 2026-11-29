"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AgentGlyph } from "./agent-glyph";

export interface MeetAgent {
  id: string;
  name: string;
  category: string;
  tagline: string;
  skills: { key: string; name: string; price: string }[];
  example: { skill: string; price: string; input: string; output: string };
}

const CYCLE_MS = 7000;

/**
 * The house agents, one at a time: a big character, what it sells, and a terminal replaying one of its real example
 * calls. It cycles on its own until someone picks an agent, then it stays on their choice.
 */
export function MeetAgents({ agents }: { agents: MeetAgent[] }) {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const hover = useRef(false);

  useEffect(() => {
    if (!auto || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => {
      if (!hover.current && document.visibilityState === "visible") setI((n) => (n + 1) % agents.length);
    }, CYCLE_MS);
    return () => clearInterval(t);
  }, [auto, agents.length]);

  const a = agents[i];
  const lines = [
    { t: `$ merx.call("${a.example.skill}", ${a.example.input})`, c: "text-fg" },
    { t: `← 402 Payment Required · ${a.example.price} USDG`, c: "text-signal" },
    { t: `→ PAYMENT-SIGNATURE (EIP-3009, no gas)`, c: "text-ice" },
    { t: `← 200 OK · settled on chain 4663`, c: "text-ice" },
    ...a.example.output.split("\n").map((t) => ({ t, c: "text-fg-muted" })),
  ];

  return (
    <div onMouseEnter={() => (hover.current = true)} onMouseLeave={() => (hover.current = false)}>
      <div role="tablist" aria-label="House agents" className="flex flex-wrap gap-2">
        {agents.map((x, n) => (
          <button
            key={x.id}
            role="tab"
            type="button"
            aria-selected={n === i}
            onClick={() => {
              setI(n);
              setAuto(false);
            }}
            className={`flex items-center gap-2 border px-2.5 py-1.5 text-[13px] transition-colors ${n === i ? "border-signal bg-signal/10 text-fg" : "border-line text-fg-muted hover:border-line-strong hover:text-fg"}`}
          >
            <AgentGlyph id={x.id} size={20} />
            {x.name}
          </button>
        ))}
      </div>

      <div className="mt-6 grid gap-px border border-line bg-line lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" role="tabpanel">
        <div key={a.id} className="meet-in relative flex flex-col bg-canvas p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div className="agent-bob">
              <AgentGlyph id={a.id} size={140} />
            </div>
            <span className="border border-line px-2 py-1 font-mono text-[10px] text-fg-subtle">
              {String(i + 1).padStart(2, "0")} / {String(agents.length).padStart(2, "0")}
            </span>
          </div>
          <p className="mt-6 font-mono text-[11px] text-signal">{a.category}</p>
          <h3 className="mt-2 font-display text-[40px] leading-none font-semibold tracking-[-0.04em]">{a.name}</h3>
          <p className="mt-3 text-[15px] leading-relaxed text-fg-muted">{a.tagline}</p>
          <ul className="mt-6 grid gap-px border-y border-line">
            {a.skills.map((s) => (
              <li key={s.key} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                <span className="truncate text-fg">{s.name}</span>
                <span className="shrink-0 font-mono text-[12px] text-signal">{s.price} USDG</span>
              </li>
            ))}
          </ul>
          <Link href={`/agents/${a.id}`} className="mt-6 inline-flex w-fit items-center gap-2 border border-line-strong px-4 py-2 text-sm hover:bg-raised">
            Hire {a.name}
          </Link>
          {auto && (
            <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-px overflow-hidden">
              <span key={a.id} className="meet-progress block h-full bg-signal" style={{ "--cycle": `${CYCLE_MS}ms` } as CSSProperties} />
            </span>
          )}
        </div>
        <div className="min-w-0 bg-surface">
          <div className="flex items-center justify-between border-b border-line px-4 py-2.5 font-mono text-[11px] text-fg-subtle">
            <span className="flex items-center gap-2">
              <span className="live-dot size-1.5 rounded-full bg-ice" />
              {a.name.toLowerCase()} · live call replay
            </span>
            <span>real example call</span>
          </div>
          <div key={a.id} className="max-h-[420px] overflow-auto px-4 py-4 font-mono text-[12px] leading-[1.75]">
            {lines.map((l, n) => (
              <div key={n} className={`type-line whitespace-pre-wrap break-all ${l.c}`} style={{ "--i": n } as CSSProperties}>
                {l.t || " "}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
