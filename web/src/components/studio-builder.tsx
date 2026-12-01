"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { MIN_SELLER_MARGIN } from "@/lib/merx-terms";
import { exportCode, RULE_OPS, stepCost, type Binding, type LogEntry, type RuleOp, type SkillSpec, type StudioDraft, type StudioStep } from "@/lib/studio";
import { AgentGlyph } from "./agent-glyph";
import { CodeBlock } from "./code-block";
import { CopyButton } from "./copy-button";
import { StudioSell } from "./studio-sell";

export interface PaletteSkill {
  key: string;
  agentId: string;
  agentName: string;
  name: string;
  summary: string;
  price: number;
  input: Record<string, string>;
  output: Record<string, string>;
}

interface RunResponse {
  outcome: "done" | "stopped" | "failed";
  log: LogEntry[];
  output: unknown;
  cost: number;
  remaining: number;
}

const TEMPLATES: { id: string; title: string; body: string; draft: StudioDraft; test: Record<string, string> }[] = [
  {
    id: "signal",
    title: "Safe sentiment signal",
    body: "Screens text for injection, reads the mood, and prices ETH only when it is bullish.",
    draft: {
      name: "Safe sentiment signal",
      description: "Screens incoming text for prompt injection, scores its sentiment, and returns the ETH price only when the text is clean and bullish.",
      price: "0.02",
      inputs: ["text"],
      steps: [
        { kind: "skill", skill: "warden/injection-scan", inputs: { text: { from: "input", field: "text" } } },
        { kind: "rule", step: 0, path: "verdict", op: "eq", value: "clean" },
        { kind: "skill", skill: "pulse/text-sentiment", inputs: { text: { from: "input", field: "text" } } },
        { kind: "rule", step: 2, path: "label", op: "eq", value: "bullish" },
        { kind: "skill", skill: "ticker/token-price", inputs: { tokens: { from: "value", value: '["ETH"]' } } },
      ],
    },
    test: { text: "ETH breaks out as ETF inflows hit a record and developers ship the next upgrade early." },
  },
  {
    id: "diligence",
    title: "Token due diligence",
    body: "Inspects a token contract, then pulls this week's coverage of it by its symbol.",
    draft: {
      name: "Token due diligence",
      description: "Reads a token's contract controls and risks on Robinhood Chain, then fetches this week's news about it.",
      price: "0.03",
      inputs: ["token"],
      steps: [
        { kind: "skill", skill: "scope/token-inspector", inputs: { token: { from: "input", field: "token" } } },
        { kind: "skill", skill: "herald/crypto-news", inputs: { query: { from: "step", step: 0, path: "symbol" }, hours: { from: "value", value: "168" }, limit: { from: "value", value: "3" } } },
      ],
    },
    test: { token: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" },
  },
  {
    id: "reader",
    title: "Safe page summary",
    body: "Checks a link for phishing first, and summarizes the page only when it is safe.",
    draft: {
      name: "Safe page summary",
      description: "Checks a URL against phishing blocklists and summarizes the page only if it is not high risk.",
      price: "0.015",
      inputs: ["url"],
      steps: [
        { kind: "skill", skill: "bastion/url-risk", inputs: { url: { from: "input", field: "url" } } },
        { kind: "rule", step: 0, path: "verdict", op: "neq", value: "high" },
        { kind: "skill", skill: "sage/summarize", inputs: { url: { from: "input", field: "url" }, sentences: { from: "value", value: "3" } } },
      ],
    },
    test: { url: "https://en.wikipedia.org/wiki/Ethereum" },
  },
];

const EMPTY: StudioDraft = { name: "", description: "", price: "0.02", inputs: ["text"], steps: [] };

const control = "min-w-0 border border-line bg-canvas px-2.5 py-2 text-[13px] text-fg outline-none transition-colors focus:border-signal";
const field = `w-full ${control}`;
const label = "font-mono text-[11px] text-fg-subtle";

function fmt(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 6 });
}

export function StudioBuilder({
  skills,
  siteUrl,
  initial,
  savedId: initialSaved,
  runsPerDay,
}: {
  skills: PaletteSkill[];
  siteUrl: string;
  initial?: StudioDraft;
  savedId?: string;
  runsPerDay: number;
}) {
  const [draft, setDraft] = useState<StudioDraft>(initial ?? TEMPLATES[0].draft);
  const [test, setTest] = useState<Record<string, string>>(initial ? {} : TEMPLATES[0].test);
  const [run, setRun] = useState<RunResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [sentence, setSentence] = useState("");
  const [composing, setComposing] = useState(false);
  const [composed, setComposed] = useState<{ note?: string; error?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | undefined>(initialSaved);
  const [showCode, setShowCode] = useState(false);
  const [query, setQuery] = useState("");

  const specs = useMemo<Record<string, SkillSpec>>(() => Object.fromEntries(skills.map((s) => [s.key, { price: s.price, input: s.input, output: s.output }])), [skills]);
  const byKey = useMemo(() => Object.fromEntries(skills.map((s) => [s.key, s])), [skills]);
  const cost = stepCost(draft, specs);
  const margin = Number(draft.price) - cost;

  useEffect(() => {
    fetch("/api/studio/run")
      .then((r) => r.json())
      .then((d: { remaining: number }) => setRemaining(d.remaining))
      .catch(() => {});
  }, []);

  const edit = (next: Partial<StudioDraft>) => {
    setDraft((d) => ({ ...d, ...next }));
    setSavedId(undefined);
  };
  const setSteps = (steps: StudioStep[]) => edit({ steps });
  const updateStep = (i: number, step: StudioStep) => setSteps(draft.steps.map((s, j) => (j === i ? step : s)));

  const addSkill = (key: string) => {
    const spec = byKey[key];
    const first = Object.keys(spec.input)[0];
    const inputs: Record<string, Binding> = first ? { [first]: { from: "input", field: draft.inputs[0] } } : {};
    setSteps([...draft.steps, { kind: "skill", skill: key, inputs }]);
  };
  const addRule = () => {
    const last = [...draft.steps.keys()].reverse().find((i) => draft.steps[i].kind === "skill");
    if (last === undefined) return;
    const step = draft.steps[last] as Extract<StudioStep, { kind: "skill" }>;
    setSteps([...draft.steps, { kind: "rule", step: last, path: Object.keys(byKey[step.skill].output)[0], op: "eq", value: "" }]);
  };
  // Moving or removing a step would break references to it, so a reference that no longer points back to a skill is dropped.
  const reorder = (from: number, to: number) => {
    if (to < 0 || to >= draft.steps.length) return;
    const order = draft.steps.map((_, i) => i);
    order.splice(to, 0, order.splice(from, 1)[0]);
    const newIndex = (old: number) => order.indexOf(old);
    setSteps(remap(order.map((i) => draft.steps[i]), newIndex));
  };
  const remove = (i: number) => {
    const kept = draft.steps.filter((_, j) => j !== i);
    setSteps(remap(kept, (old) => (old < i ? old : old > i ? old - 1 : -1)));
  };

  const loadTemplate = (id: string) => {
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    setDraft(t.draft);
    setTest(t.test);
    setRun(null);
    setError(null);
    setSavedId(undefined);
  };

  async function compose(e: React.FormEvent) {
    e.preventDefault();
    if (composing) return;
    setComposing(true);
    setComposed(null);
    setError(null);
    try {
      const res = await fetch("/api/studio/compose", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sentence }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setComposed({ error: body.detail ?? "The agent could not be built. Try again in a moment." });
      else {
        setDraft(body.draft);
        setTest(body.test);
        setRun(null);
        setSavedId(undefined);
        setComposed({ note: `${body.explanation} Skills cost ${fmt(body.skillsCost)} USDG a call; the price is set to ${body.draft.price}. Test it, change anything, then save.` });
      }
    } catch {
      setComposed({ error: "Could not reach the server. Check your connection and try again." });
    } finally {
      setComposing(false);
    }
  }

  async function runTest() {
    setRunning(true);
    setError(null);
    setRun(null);
    try {
      const res = await fetch("/api/studio/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent: draft, input: test }) });
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "The test could not run.");
      else {
        setRun(body);
        setRemaining(body.remaining);
      }
    } catch {
      setError("The test could not reach the server. Check your connection and try again.");
    } finally {
      setRunning(false);
    }
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/studio/agents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ agent: draft }) });
      const body = await res.json();
      if (!res.ok) setError(body.error ?? "The agent could not be saved.");
      else {
        setSavedId(body.id);
        window.history.replaceState(null, "", `/studio/${body.id}`);
      }
    } catch {
      setError("The agent could not be saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  const visibleSkills = skills.filter((s) => !query || `${s.key} ${s.name} ${s.summary}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <div>
    <form onSubmit={compose} className="mb-6 border border-line bg-canvas p-4">
      <label htmlFor="studio-sentence" className={label}>
        Describe the agent in one sentence
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          id="studio-sentence"
          value={sentence}
          onChange={(e) => setSentence(e.target.value)}
          maxLength={300}
          placeholder="Check a token for red flags and get this week's news about it"
          className={`${field} sm:flex-1`}
        />
        <button type="submit" disabled={composing || sentence.trim().length < 8} className="h-9.5 shrink-0 bg-signal px-4 text-[13px] font-medium text-canvas disabled:opacity-50">
          {composing ? "Building…" : "Build it"}
        </button>
      </div>
      {composed?.note && <p className="mt-2 text-[12px] leading-relaxed text-fg-muted">{composed.note}</p>}
      {composed?.error && <p className="mt-2 text-[12px] text-danger">{composed.error}</p>}
    </form>
    <div className="grid gap-px border border-line bg-line lg:grid-cols-[260px_minmax(0,1fr)_380px]">
      {/* Palette */}
      <aside className="flex min-w-0 flex-col bg-canvas">
        <div className="border-b border-line p-4">
          <p className={label}>Start from</p>
          <div className="mt-2 grid gap-1.5">
            {TEMPLATES.map((t) => (
              <button key={t.id} type="button" onClick={() => loadTemplate(t.id)} className="border border-line px-3 py-2 text-left text-[13px] text-fg-muted transition-colors hover:border-signal hover:text-fg" title={t.body}>
                {t.title}
              </button>
            ))}
            <button type="button" onClick={() => { setDraft(EMPTY); setTest({}); setRun(null); setSavedId(undefined); }} className="px-3 py-1.5 text-left font-mono text-[11px] text-fg-subtle hover:text-fg">
              Blank agent
            </button>
          </div>
        </div>
        <div className="p-4 pb-2">
          <label htmlFor="studio-search" className={label}>
            Add a skill
          </label>
          <input id="studio-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`Search ${skills.length} skills`} className={`${field} mt-2`} />
        </div>
        <ul className="max-h-[520px] flex-1 overflow-y-auto px-2 pb-3">
          {visibleSkills.map((s) => (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => addSkill(s.key)}
                disabled={draft.steps.length >= 6}
                className="group flex w-full items-start gap-2.5 px-2 py-2 text-left transition-colors hover:bg-surface disabled:opacity-40"
              >
                <AgentGlyph id={s.agentId} size={20} className="mt-0.5" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] text-fg group-hover:text-signal">{s.name}</span>
                  <span className="block truncate font-mono text-[10px] text-fg-subtle">
                    {s.key} · {fmt(s.price)}
                  </span>
                </span>
                <span aria-hidden="true" className="font-mono text-[13px] text-fg-subtle group-hover:text-signal">
                  +
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* Canvas */}
      <section className="min-w-0 bg-canvas p-4 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
          <div>
            <label htmlFor="studio-name" className={label}>
              Agent name
            </label>
            <input id="studio-name" value={draft.name} maxLength={48} onChange={(e) => edit({ name: e.target.value })} placeholder="My agent" className={`${field} mt-1.5 text-[15px] font-medium`} />
          </div>
          <div>
            <label htmlFor="studio-price" className={label}>
              Price per call (USDG)
            </label>
            <input id="studio-price" value={draft.price} inputMode="decimal" onChange={(e) => edit({ price: e.target.value })} className={`${field} mt-1.5 font-mono`} />
          </div>
        </div>
        <label htmlFor="studio-desc" className={`${label} mt-3 block`}>
          What it does
        </label>
        <textarea id="studio-desc" value={draft.description} maxLength={280} rows={2} onChange={(e) => edit({ description: e.target.value })} className={`${field} mt-1.5 resize-none`} />

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className={label}>Inputs a caller sends</span>
          {draft.inputs.map((f, i) => (
            <span key={i} className="inline-flex items-center border border-line-strong">
              <input
                aria-label={`Input field ${i + 1}`}
                value={f}
                onChange={(e) => edit({ inputs: draft.inputs.map((x, j) => (j === i ? e.target.value.replace(/[^a-zA-Z0-9_]/g, "") : x)) })}
                className="w-24 bg-transparent px-2 py-1 font-mono text-[12px] text-fg outline-none"
              />
              {draft.inputs.length > 1 && (
                <button type="button" aria-label={`Remove input ${f}`} onClick={() => edit({ inputs: draft.inputs.filter((_, j) => j !== i) })} className="px-1.5 text-fg-subtle hover:text-danger">
                  ×
                </button>
              )}
            </span>
          ))}
          {draft.inputs.length < 3 && (
            <button type="button" onClick={() => edit({ inputs: [...draft.inputs, `input${draft.inputs.length + 1}`] })} className="font-mono text-[11px] text-fg-subtle hover:text-fg">
              + input
            </button>
          )}
        </div>

        <ol className="mt-6 grid gap-3">
          {draft.steps.length === 0 && (
            <li className="border border-dashed border-line-strong px-4 py-10 text-center text-sm text-fg-muted">
              Pick a skill on the left to add the first step, or start from a template.
            </li>
          )}
          {draft.steps.map((step, i) => (
            <li key={i} className={`border bg-surface ${step.kind === "rule" ? "border-amber/30" : "border-line"}`}>
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
                <span className="font-mono text-[11px] text-signal tabular-nums">{String(i + 1).padStart(2, "0")}</span>
                {step.kind === "skill" ? (
                  <>
                    <AgentGlyph id={byKey[step.skill]?.agentId ?? "x"} size={18} />
                    <span className="truncate text-[13px] font-medium">{byKey[step.skill]?.name ?? step.skill}</span>
                    <span className="hidden truncate font-mono text-[10px] text-fg-subtle sm:inline">{step.skill}</span>
                    <span className="ml-auto shrink-0 font-mono text-[11px] text-signal">{fmt(byKey[step.skill]?.price ?? 0)}</span>
                  </>
                ) : (
                  <span className="text-[13px] font-medium text-amber">Rule · continue only if</span>
                )}
                <span className={`flex shrink-0 gap-1 ${step.kind === "rule" ? "ml-auto" : "ml-2"}`}>
                  <IconButton label="Move up" onClick={() => reorder(i, i - 1)} disabled={i === 0}>↑</IconButton>
                  <IconButton label="Move down" onClick={() => reorder(i, i + 1)} disabled={i === draft.steps.length - 1}>↓</IconButton>
                  <IconButton label="Remove step" onClick={() => remove(i)}>×</IconButton>
                </span>
              </div>
              <div className="grid gap-2.5 p-3">
                {step.kind === "skill" ? (
                  Object.keys(byKey[step.skill]?.input ?? {}).map((name) => (
                    <BindingRow
                      key={name}
                      name={name}
                      hint={byKey[step.skill].input[name]}
                      binding={step.inputs[name]}
                      inputs={draft.inputs}
                      earlier={draft.steps.map((s, j) => ({ s, j })).filter(({ s, j }) => j < i && s.kind === "skill") as { s: Extract<StudioStep, { kind: "skill" }>; j: number }[]}
                      byKey={byKey}
                      onChange={(b) => {
                        const inputs = { ...step.inputs };
                        if (b) inputs[name] = b;
                        else delete inputs[name];
                        updateStep(i, { ...step, inputs });
                      }}
                    />
                  ))
                ) : (
                  <RuleRow step={step} index={i} steps={draft.steps} byKey={byKey} onChange={(r) => updateStep(i, r)} />
                )}
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={addRule} disabled={!draft.steps.some((s) => s.kind === "skill") || draft.steps.length >= 6} className="border border-amber/40 px-3 py-1.5 font-mono text-[11px] text-amber hover:bg-amber/10 disabled:opacity-40">
            + Rule
          </button>
          <span className="self-center font-mono text-[11px] text-fg-subtle">{draft.steps.length} / 6 steps</span>
        </div>

        <dl className="mt-6 grid grid-cols-3 border-y border-line font-mono">
          <div className="py-3 pr-3">
            <dt className={label}>Skills cost</dt>
            <dd className="mt-1 text-[15px] text-fg tabular-nums">{fmt(cost)}</dd>
          </div>
          <div className="border-l border-line py-3 pl-3">
            <dt className={label}>Your price</dt>
            <dd className="mt-1 text-[15px] text-fg tabular-nums">{Number.isFinite(Number(draft.price)) ? fmt(Number(draft.price)) : "—"}</dd>
          </div>
          <div className="border-l border-line py-3 pl-3">
            <dt className={label}>You keep</dt>
            <dd className={`mt-1 text-[15px] tabular-nums ${margin > 0 ? "text-signal" : "text-danger"}`}>{Number.isFinite(margin) ? fmt(margin) : "—"}</dd>
          </div>
        </dl>
        {margin < MIN_SELLER_MARGIN - 1e-9 && Number.isFinite(margin) && (
          <p className="mt-2 text-[12px] text-danger">
            Set the price at least {MIN_SELLER_MARGIN} USDG above what the skills cost. Merx only hosts agents that leave their seller a margin.
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button type="button" onClick={save} disabled={saving} className="btn-shine h-10 bg-signal px-4 text-sm font-medium text-signal-ink disabled:opacity-60">
            {saving ? "Saving…" : savedId ? "Saved" : "Save agent"}
          </button>
          <button type="button" onClick={() => setShowCode((v) => !v)} className="h-10 border border-line-strong px-4 text-sm text-fg hover:bg-raised">
            {showCode ? "Hide code" : "Export code (self-host)"}
          </button>
          {savedId && (
            <span className="flex items-center gap-2 font-mono text-[11px] text-fg-muted">
              <Link href={`/studio/${savedId}`} className="text-signal hover:underline">
                {`${siteUrl.replace("https://", "")}/studio/${savedId}`}
              </Link>
              <CopyButton text={`${siteUrl}/studio/${savedId}`} label="Copy link" className="h-6! px-2" />
            </span>
          )}
        </div>
        {savedId && <StudioSell agentId={savedId} draft={draft} siteUrl={siteUrl} sample={test} />}
        {showCode && (
          <div className="mt-5">
            <p className="mb-3 text-sm text-fg-muted">
              Deploy this endpoint anywhere that runs Node. Buyers pay your price to your wallet; the agent pays each skill from its own key.
              Then{" "}
              <Link href="/list" className="text-fg underline underline-offset-2 hover:text-signal">
                list it on the market
              </Link>
              .
            </p>
            <CodeBlock code={exportCode(draft, specs, siteUrl)} title="agent.ts" />
          </div>
        )}
      </section>

      {/* Test */}
      <aside className="min-w-0 bg-surface p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-medium">Test run</h2>
          <span className={label}>{remaining === null ? `${runsPerDay} free a day` : `${remaining} of ${runsPerDay} left today`}</span>
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-fg-subtle">Runs the real skills once, free and without a wallet. Long text is trimmed to 500 characters.</p>
        <div className="mt-4 grid gap-3">
          {draft.inputs.map((f) => (
            <div key={f}>
              <label htmlFor={`test-${f}`} className={label}>
                {f}
              </label>
              <textarea id={`test-${f}`} rows={3} value={test[f] ?? ""} onChange={(e) => setTest({ ...test, [f]: e.target.value })} className={`${field} mt-1.5 resize-y font-mono text-[12px]`} />
            </div>
          ))}
        </div>
        <button type="button" onClick={runTest} disabled={running || !draft.steps.length || remaining === 0} className="btn-shine mt-4 h-10 w-full bg-signal text-sm font-medium text-signal-ink disabled:opacity-50">
          {running ? "Running…" : "Run test"}
        </button>
        {error && <p className="mt-3 border border-danger/40 bg-danger/5 px-3 py-2 text-[12px] text-danger">{error}</p>}

        <div className="mt-5">
          <p className={label}>Decision log</p>
          {!run && !running && <p className="mt-2 text-[12px] text-fg-subtle">Every step and every rule appears here with what it saw and decided.</p>}
          {running && <p className="mt-2 animate-pulse font-mono text-[12px] text-fg-muted">calling skills…</p>}
          {run && (
            <ol className="mt-2 grid gap-1.5">
              {run.log.map((l) => (
                <li key={l.index} className="border border-line bg-canvas">
                  <details>
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 font-mono text-[11px]">
                      <span className={`px-1.5 py-px text-[10px] ${STATUS[l.status]}`}>{l.status === "ok" ? "OK" : l.status.toUpperCase()}</span>
                      <span className="min-w-0 flex-1 truncate text-fg">{l.label}</span>
                      <span className="text-fg-subtle tabular-nums">{l.ms} ms</span>
                    </summary>
                    <div className="border-t border-line px-2.5 py-2 font-mono text-[11px] leading-relaxed text-fg-muted">
                      {l.detail && <p className="mb-1.5">{l.detail}</p>}
                      {l.input !== undefined && <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all text-fg-subtle">in {JSON.stringify(l.input)}</pre>}
                      {l.output !== undefined && <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-all">out {JSON.stringify(l.output, null, 1)}</pre>}
                    </div>
                  </details>
                </li>
              ))}
            </ol>
          )}
          {run && (
            <p className="mt-3 font-mono text-[11px] text-fg-muted">
              {run.outcome === "done" ? "Finished." : run.outcome === "stopped" ? "Stopped by a rule. Later skills did not run." : "A skill failed. This run was not counted."} As a
              paid call this run would cost {fmt(run.cost)} USDG in skills.
            </p>
          )}
        </div>
      </aside>
    </div>
    </div>
  );
}

const STATUS: Record<LogEntry["status"], string> = {
  ok: "bg-ok/15 text-ok",
  pass: "bg-signal/15 text-signal",
  skip: "bg-amber/15 text-amber",
  error: "bg-danger/15 text-danger",
};

function remap(steps: StudioStep[], newIndex: (old: number) => number): StudioStep[] {
  return steps.map((s, i) => {
    if (s.kind === "rule") {
      const to = newIndex(s.step);
      return to >= 0 && to < i ? { ...s, step: to } : { ...s, step: -1 };
    }
    const inputs: Record<string, Binding> = {};
    for (const [k, b] of Object.entries(s.inputs)) {
      if (b.from !== "step") inputs[k] = b;
      else {
        const to = newIndex(b.step);
        if (to >= 0 && to < i) inputs[k] = { ...b, step: to };
      }
    }
    return { ...s, inputs };
  });
}

function IconButton({ label: text, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: string }) {
  return (
    <button type="button" aria-label={text} title={text} onClick={onClick} disabled={disabled} className="size-6 border border-line font-mono text-[12px] text-fg-subtle hover:border-line-strong hover:text-fg disabled:opacity-30">
      {children}
    </button>
  );
}

function BindingRow({
  name,
  hint,
  binding,
  inputs,
  earlier,
  byKey,
  onChange,
}: {
  name: string;
  hint: string;
  binding?: Binding;
  inputs: string[];
  earlier: { s: Extract<StudioStep, { kind: "skill" }>; j: number }[];
  byKey: Record<string, PaletteSkill>;
  onChange: (b: Binding | null) => void;
}) {
  const source = !binding ? "" : binding.from === "input" ? `input:${binding.field}` : binding.from === "step" ? `step:${binding.step}` : "value";
  return (
    <div className="grid gap-1.5 sm:grid-cols-[110px_minmax(0,1fr)] sm:items-center">
      <span className="truncate font-mono text-[12px] text-fg" title={hint}>
        {name}
      </span>
      <div className="flex min-w-0 flex-wrap gap-1.5">
        <select
          aria-label={`Source for ${name}`}
          value={source}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) onChange(null);
            else if (v.startsWith("input:")) onChange({ from: "input", field: v.slice(6) });
            else if (v.startsWith("step:")) {
              const j = Number(v.slice(5));
              const key = earlier.find((x) => x.j === j)?.s.skill ?? "";
              onChange({ from: "step", step: j, path: Object.keys(byKey[key]?.output ?? {})[0] ?? "" });
            } else onChange({ from: "value", value: "" });
          }}
          className={`${control} flex-1 py-1.5 text-[12px]`}
        >
          <option value="">Not used</option>
          {inputs.map((f) => (
            <option key={f} value={`input:${f}`}>
              Caller input · {f}
            </option>
          ))}
          {earlier.map(({ s, j }) => (
            <option key={j} value={`step:${j}`}>
              Step {j + 1} output · {byKey[s.skill]?.name}
            </option>
          ))}
          <option value="value">Fixed value</option>
        </select>
        {binding?.from === "step" && (
          <select
            aria-label={`Output field for ${name}`}
            value={binding.path}
            onChange={(e) => onChange({ ...binding, path: e.target.value })}
            className={`${control} flex-1 py-1.5 font-mono text-[12px]`}
          >
            {Object.keys(byKey[earlier.find((x) => x.j === binding.step)?.s.skill ?? ""]?.output ?? {}).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        )}
        {binding?.from === "value" && (
          <input aria-label={`Fixed value for ${name}`} value={binding.value} onChange={(e) => onChange({ from: "value", value: e.target.value })} placeholder={hint} className={`${control} flex-[2] py-1.5 font-mono text-[12px]`} />
        )}
      </div>
    </div>
  );
}

function RuleRow({
  step,
  index,
  steps,
  byKey,
  onChange,
}: {
  step: Extract<StudioStep, { kind: "rule" }>;
  index: number;
  steps: StudioStep[];
  byKey: Record<string, PaletteSkill>;
  onChange: (r: Extract<StudioStep, { kind: "rule" }>) => void;
}) {
  const earlier = steps.map((s, j) => ({ s, j })).filter(({ s, j }) => j < index && s.kind === "skill") as { s: Extract<StudioStep, { kind: "skill" }>; j: number }[];
  const target = earlier.find((x) => x.j === step.step);
  const fields = Object.keys(byKey[target?.s.skill ?? ""]?.output ?? {});
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      <select
        aria-label="Step to check"
        value={target ? step.step : ""}
        onChange={(e) => {
          const j = Number(e.target.value);
          const key = earlier.find((x) => x.j === j)?.s.skill ?? "";
          onChange({ ...step, step: j, path: Object.keys(byKey[key]?.output ?? {})[0] ?? "" });
        }}
        className={`${control} py-1.5 text-[12px]`}
      >
        {!target && <option value="">Pick a step</option>}
        {earlier.map(({ s, j }) => (
          <option key={j} value={j}>
            Step {j + 1} · {byKey[s.skill]?.name}
          </option>
        ))}
      </select>
      <select aria-label="Field to check" value={step.path} onChange={(e) => onChange({ ...step, path: e.target.value })} className={`${control} py-1.5 font-mono text-[12px]`}>
        {fields.map((k) => (
          <option key={k} value={k}>
            {k}
          </option>
        ))}
      </select>
      <select aria-label="Comparison" value={step.op} onChange={(e) => onChange({ ...step, op: e.target.value as RuleOp })} className={`${control} py-1.5 text-[12px]`}>
        {(Object.keys(RULE_OPS) as RuleOp[]).map((op) => (
          <option key={op} value={op}>
            {RULE_OPS[op]}
          </option>
        ))}
      </select>
      <input aria-label="Value" value={step.value} onChange={(e) => onChange({ ...step, value: e.target.value })} placeholder={target ? byKey[target.s.skill].output[step.path] : "value"} className={`${control} min-w-[8rem] flex-1 py-1.5 font-mono text-[12px]`} />
    </div>
  );
}
