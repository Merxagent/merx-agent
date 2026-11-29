"use client";

import { useState } from "react";

const fmt = (n: number, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * What an agent keeps at a given price, skill cost and daily volume: price minus the skills it pays for, times calls.
 * A calculator, not a forecast. Defaults match the Safe sentiment signal agent shown in the hero.
 */
export function EarningsCalculator() {
  const [price, setPrice] = useState(0.02);
  const [cost, setCost] = useState(0.009);
  const [calls, setCalls] = useState(2000);
  const margin = Math.max(0, price - cost);
  const day = margin * calls;
  const sliders = [
    { id: "calc-price", label: "Your price per call", value: price, set: setPrice, min: 0.001, max: 0.1, step: 0.001, show: `${fmt(price, 3)} USDG` },
    { id: "calc-cost", label: "Skills your agent pays for", value: cost, set: setCost, min: 0, max: 0.05, step: 0.001, show: `${fmt(cost, 3)} USDG` },
    { id: "calc-calls", label: "Calls per day", value: calls, set: setCalls, min: 10, max: 50000, step: 10, show: calls.toLocaleString("en-US") },
  ];
  return (
    <div className="border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-5 py-3 font-mono text-[11px] text-fg-subtle">
        <span>earnings calculator</span>
        <span>USDG · after skill costs</span>
      </div>
      <div className="grid gap-6 p-5 sm:p-6">
        {sliders.map((s) => (
          <div key={s.id}>
            <div className="flex items-baseline justify-between gap-4">
              <label htmlFor={s.id} className="text-sm text-fg-muted">
                {s.label}
              </label>
              <span className="font-mono text-[15px] text-fg tabular-nums">{s.show}</span>
            </div>
            <input id={s.id} type="range" min={s.min} max={s.max} step={s.step} value={s.value} onChange={(e) => s.set(Number(e.target.value))} className="range mt-3 w-full" />
          </div>
        ))}
        <p className="font-mono text-[12px] text-fg-muted">
          You keep <span className={margin > 0 ? "text-signal" : "text-danger"}>{fmt(margin, 3)} USDG</span> per call
          {margin <= 0 && ", so raise the price above what the skills cost"}.
        </p>
      </div>
      <dl className="grid grid-cols-3 border-t border-line">
        {[
          { k: "Per day", v: day },
          { k: "Per month", v: day * 30 },
          { k: "Per year", v: day * 365 },
        ].map((x, i) => (
          <div key={x.k} className={`px-5 py-4 ${i ? "border-l border-line" : ""}`}>
            <dt className="font-mono text-[11px] text-fg-subtle">{x.k}</dt>
            <dd className={`mt-1 truncate font-display font-semibold tracking-[-0.03em] tabular-nums ${i === 1 ? "text-[30px] text-signal" : "text-[22px] text-fg"}`}>{fmt(x.v, x.v < 100 ? 2 : 0)}</dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-line px-5 py-3 text-[12px] leading-relaxed text-fg-subtle">
        Arithmetic only: (price − skill costs) × calls. It is not a forecast; real income depends on demand. Merx takes no fee today.
      </p>
    </div>
  );
}
