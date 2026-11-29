"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { agents, listedSkills } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { AgentGlyph } from "./agent-glyph";
import { CodeBlock } from "./code-block";

type Outcome = { allowed: number; blocked: number; spend: number; reason: string | null };

const STARTING_CALLS: Record<string, number> = {
  "warden/injection-scan": 200,
  "pulse/text-sentiment": 60,
  "tally/wallet-profiler": 20,
  "tally/chain-snapshot": 50,
};

function Meter({ value, max, tone }: { value: number; max: number; tone: "signal" | "amber" }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-raised" aria-hidden="true">
      <div className={`h-full rounded-full ${tone === "signal" ? "bg-signal" : "bg-amber"}`} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
    </div>
  );
}

// Plans a day of calls against the real skill prices. Nothing is signed or paid here.
export function PolicyStudio() {
  const [perCall, setPerCall] = useState("0.05");
  const [perDay, setPerDay] = useState("1");
  const [calls, setCalls] = useState<Record<string, number>>(() => Object.fromEntries(listedSkills.map((s) => [s.key, STARTING_CALLS[s.key] ?? 10])));
  const [useAllowlist, setUseAllowlist] = useState(false);
  const [allowlist, setAllowlist] = useState<string[]>(agents.map((a) => a.id));
  const [expiry, setExpiry] = useState("30");
  const [revoked, setRevoked] = useState(false);
  const [log, setLog] = useState<{ at: string; text: string }[]>([{ at: "—", text: "Policy started with the default limits" }]);

  function record(text: string) {
    const at = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    setLog((l) => [{ at, text }, ...l].slice(0, 8));
  }

  const results = useMemo(() => {
    const cap = { call: Number(perCall) || 0, day: Number(perDay) || 0 };
    const outcomes: Outcome[] = [];
    let spent = 0;
    for (const s of listedSkills) {
      const n = Math.max(0, Math.floor(calls[s.key] ?? 0));
      const blocked = (reason: string): Outcome => ({ allowed: 0, blocked: n, spend: 0, reason });
      if (revoked) outcomes.push(blocked("Spending revoked"));
      else if (useAllowlist && !allowlist.includes(s.agentId)) outcomes.push(blocked("Not on allowlist"));
      else if (s.price.amount > cap.call) outcomes.push(blocked("Over per-call cap"));
      else {
        const room = Math.max(0, cap.day - spent);
        const allowed = Math.min(n, Math.floor((room + 1e-9) / s.price.amount));
        spent += allowed * s.price.amount;
        outcomes.push({ allowed, blocked: n - allowed, spend: allowed * s.price.amount, reason: allowed < n ? "Daily cap reached" : null });
      }
    }
    return { outcomes, spent, cap };
  }, [perCall, perDay, calls, useAllowlist, allowlist, revoked]);

  const sdk = `import { Merx } from "@merxagent/sdk";

// The SDK refuses to sign any payment outside this policy.
const merx = new Merx({
  signer, // your agent's key or a browser wallet
  policy: {
    maxPerCall: "${perCall}", // USDG
    maxPerDay: "${perDay}", // USDG, per UTC day${useAllowlist ? `\n    allowAgents: [${allowlist.map((a) => `"${a}"`).join(", ")}],` : ""}${
      expiry === "never" ? "" : `\n    expiresAt: new Date(Date.now() + ${expiry} * 86_400_000),`
    }
  },
});${revoked ? "\n\n// Revoked: stop the agent or drop its signer; nothing further will be signed." : ""}`;

  const totalAllowed = results.outcomes.reduce((s, o) => s + o.allowed, 0);
  const totalBlocked = results.outcomes.reduce((s, o) => s + o.blocked, 0);
  const field = "mt-1.5 h-9 w-full rounded-lg border border-line bg-canvas px-3 font-mono text-[13px] text-fg focus:border-line-strong focus:outline-none";

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[380px_minmax(0,1fr)]">
      <div className="space-y-5 rounded-2xl border border-line bg-surface p-5 shadow-card">
        <div className="flex items-center justify-between">
          <p className="font-medium">Policy</p>
          <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${revoked ? "bg-danger/10 text-danger" : "bg-ok/10 text-ok"}`}>
            {revoked ? "revoked" : "active"}
          </span>
        </div>

        <fieldset className="grid grid-cols-2 gap-3">
          <legend className="eyebrow mb-1">USDG limits</legend>
          <label className="text-xs text-fg-muted">
            Per call
            <input className={field} value={perCall} onChange={(e) => setPerCall(e.target.value)} onBlur={() => record(`Per-call cap set to ${perCall} USDG`)} inputMode="decimal" />
          </label>
          <label className="text-xs text-fg-muted">
            Per day
            <input className={field} value={perDay} onChange={(e) => setPerDay(e.target.value)} onBlur={() => record(`Daily cap set to ${perDay} USDG`)} inputMode="decimal" />
          </label>
        </fieldset>

        <fieldset>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={useAllowlist}
              onChange={(e) => {
                setUseAllowlist(e.target.checked);
                record(e.target.checked ? "Agent allowlist enabled" : "Agent allowlist disabled");
              }}
              className="size-4 accent-signal"
            />
            Only pay allowlisted agents
          </label>
          {useAllowlist && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {agents.map((a) => {
                const on = allowlist.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setAllowlist((l) => (on ? l.filter((x) => x !== a.id) : [...l, a.id]))}
                    className={`flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 text-xs ${on ? "border-signal/60 bg-signal/10 text-fg" : "border-line text-fg-subtle"}`}
                  >
                    <AgentGlyph id={a.id} size={18} />
                    {a.name}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>

        <label className="block text-xs text-fg-muted">
          Policy expires
          <select
            value={expiry}
            onChange={(e) => {
              setExpiry(e.target.value);
              record(`Expiry set to ${e.target.value === "never" ? "never" : `${e.target.value} days`}`);
            }}
            className={field}
          >
            <option value="7">in 7 days</option>
            <option value="30">in 30 days</option>
            <option value="90">in 90 days</option>
            <option value="never">never</option>
          </select>
        </label>

        <button
          type="button"
          onClick={() => {
            setRevoked((r) => !r);
            record(revoked ? "Spending restored" : "All spending revoked");
          }}
          className={`h-10 w-full rounded-lg text-sm font-medium ${revoked ? "border border-line-strong text-fg hover:bg-raised" : "bg-danger/90 text-white hover:bg-danger"}`}
        >
          {revoked ? "Restore spending" : "Revoke all spending"}
        </button>
        <p className="text-[11px] leading-relaxed text-fg-subtle">
          This planner signs nothing. In your agent, the Merx Agent SDK enforces these limits before any payment is signed. You choose and are
          responsible for every limit you set.{" "}
          <Link href="/terms" className="underline hover:text-fg">
            Terms
          </Link>
        </p>
      </div>

      <div className="min-w-0 space-y-6">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="font-medium">Your agent&apos;s day under this policy</p>
            <p className="font-mono text-[12px] text-fg-subtle">
              <span className="text-ok">{totalAllowed} allowed</span> · <span className="text-danger">{totalBlocked} blocked</span>
            </p>
          </div>
          <div className="mt-4">
            <div className="mb-1 flex justify-between text-xs text-fg-muted">
              <span>USDG spent in the day</span>
              <span className="font-mono text-fg">
                {formatAmount(results.spent, "USDG")} / {results.cap.day}
              </span>
            </div>
            <Meter value={results.spent} max={results.cap.day || 1} tone={results.spent >= results.cap.day * 0.98 ? "amber" : "signal"} />
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-155 border-collapse text-sm">
              <thead>
                <tr className="border-b border-line">
                  {["Skill", "Price", "Calls / day", "Result", "Spend"].map((h) => (
                    <th key={h} className={`py-2 pr-3 font-normal ${h === "Skill" ? "text-left" : "text-right"}`}>
                      <span className="eyebrow">{h}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {listedSkills.map((s, i) => {
                  const o = results.outcomes[i];
                  return (
                    <tr key={s.key} className="border-b border-line last:border-b-0">
                      <td className="py-2.5 pr-3">
                        <span className="flex items-center gap-2">
                          <AgentGlyph id={s.agentId} size={20} />
                          <span className="truncate text-fg-muted">
                            {s.agentName} · {s.name}
                          </span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono text-[12px]">{formatAmount(s.price.amount, "USDG")}</td>
                      <td className="py-2.5 pr-3 text-right">
                        <input
                          aria-label={`Calls per day for ${s.name}`}
                          value={calls[s.key] ?? 0}
                          onChange={(e) => setCalls((c) => ({ ...c, [s.key]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))}
                          inputMode="numeric"
                          className="h-8 w-20 rounded-md border border-line bg-canvas px-2 text-right font-mono text-[12px] text-fg focus:border-line-strong focus:outline-none"
                        />
                      </td>
                      <td className="py-2.5 pr-3 text-right text-xs">
                        {o.blocked === 0 ? (
                          <span className="text-ok">allowed</span>
                        ) : o.allowed === 0 ? (
                          <span className="text-danger">{o.reason}</span>
                        ) : (
                          <span className="text-amber">
                            {o.allowed} allowed · {o.reason}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-right font-mono text-[12px]">{o.spend ? formatAmount(o.spend, "USDG") : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-fg-subtle">Enter how many calls your agent makes per day; prices are the real catalog prices.</p>
        </div>

        <CodeBlock code={sdk} title="policy.ts" />

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <p className="font-medium">Change log</p>
          <ol className="mt-3 divide-y divide-line">
            {log.map((l, i) => (
              <li key={`${l.at}-${i}`} className="flex gap-4 py-2 text-sm">
                <span className="w-20 shrink-0 font-mono text-[12px] text-fg-subtle">{l.at}</span>
                <span className="text-fg-muted">{l.text}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </div>
  );
}
