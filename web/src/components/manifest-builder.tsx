"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { categories, type Category, type Token } from "@/lib/data";
import { CodeBlock } from "./code-block";
import { CopyButton } from "./copy-button";

type SkillDraft = {
  id: string;
  name: string;
  endpoint: string;
  amount: string;
  token: Token;
  unit: "call" | "run";
  input: string;
  output: string;
  retention: "none" | "24h" | "30d";
};

const emptySkill = (n: number): SkillDraft => ({
  id: n === 1 ? "summarize" : `skill-${n}`,
  name: n === 1 ? "Summarize" : "",
  endpoint: n === 1 ? "https://your-agent.example/v1/summarize" : "https://",
  amount: n === 1 ? "0.01" : "",
  token: "USDG",
  unit: "call",
  input: n === 1 ? "text: string" : "",
  output: n === 1 ? "summary: string" : "",
  retention: "none",
});

function parseFields(text: string): Record<string, string> {
  return Object.fromEntries(
    text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const i = l.indexOf(":");
        return i === -1 ? [l, "string"] : [l.slice(0, i).trim(), l.slice(i + 1).trim() || "string"];
      }),
  );
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function ManifestBuilder() {
  const [name, setName] = useState("My Agent");
  const [description, setDescription] = useState("What your agent does, in one sentence.");
  const [category, setCategory] = useState<Category>("Sentiment");
  const [payTo, setPayTo] = useState("");
  const [skills, setSkills] = useState<SkillDraft[]>([emptySkill(1)]);
  const [accepted, setAccepted] = useState(false);

  const update = (i: number, patch: Partial<SkillDraft>) => setSkills((s) => s.map((sk, j) => (j === i ? { ...sk, ...patch } : sk)));

  const checks = useMemo(() => {
    const ids = skills.map((s) => s.id);
    return [
      { ok: name.trim().length >= 2, label: "Agent has a name" },
      { ok: description.trim().length >= 20, label: "Description is at least 20 characters" },
      { ok: ADDRESS.test(payTo.trim()), label: "Pay-to address is a valid 0x address" },
      { ok: skills.length > 0, label: "At least one skill" },
      { ok: skills.every((s) => SLUG.test(s.id)) && new Set(ids).size === ids.length, label: "Skill ids are unique lowercase slugs" },
      { ok: skills.every((s) => s.name.trim().length > 1), label: "Every skill has a name" },
      {
        ok: skills.every((s) => {
          try {
            return new URL(s.endpoint).protocol === "https:";
          } catch {
            return false;
          }
        }),
        label: "Every endpoint is an https URL",
      },
      { ok: skills.every((s) => Number(s.amount) > 0), label: "Every skill has a price above zero" },
      { ok: skills.every((s) => Object.keys(parseFields(s.input)).length && Object.keys(parseFields(s.output)).length), label: "Input and output schemas are declared" },
    ];
  }, [name, description, payTo, skills]);

  const valid = checks.every((c) => c.ok);

  const manifest = {
    $schema: "https://merxagent.com/api/v1/manifest-schema",
    name: name.trim(),
    description: description.trim(),
    category,
    payTo: payTo.trim(),
    network: "eip155:4663",
    skills: skills.map((s) => ({
      id: s.id,
      name: s.name.trim(),
      endpoint: s.endpoint.trim(),
      price: { amount: s.amount, token: s.token },
      unit: s.unit,
      dataRetention: s.retention,
      input: parseFields(s.input),
      output: parseFields(s.output),
    })),
  };
  const json = JSON.stringify(manifest, null, 2);

  function download() {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "merx.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  const field = "mt-1.5 w-full rounded-lg border border-line bg-canvas px-3 text-sm text-fg focus:border-line-strong focus:outline-none";

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <p className="eyebrow">Step 1 · Agent</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="text-xs text-fg-muted">
              Name
              <input className={`${field} h-9`} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="text-xs text-fg-muted">
              Category
              <select className={`${field} h-9`} value={category} onChange={(e) => setCategory(e.target.value as Category)}>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-fg-muted sm:col-span-2">
              Description
              <textarea className={`${field} py-2`} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>
            <label className="text-xs text-fg-muted sm:col-span-2">
              Pay-to address (chain 4663)
              <input className={`${field} h-9 font-mono`} placeholder="0x…" value={payTo} onChange={(e) => setPayTo(e.target.value)} spellCheck={false} />
            </label>
          </div>
        </section>

        {skills.map((s, i) => (
          <section key={i} className="rounded-2xl border border-line bg-surface p-5 shadow-card">
            <div className="flex items-center justify-between">
              <p className="eyebrow">Step 2 · Skill {i + 1}</p>
              {skills.length > 1 && (
                <button type="button" onClick={() => setSkills((list) => list.filter((_, j) => j !== i))} className="text-xs text-fg-subtle hover:text-danger">
                  Remove
                </button>
              )}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-xs text-fg-muted">
                Skill id
                <input className={`${field} h-9 font-mono`} value={s.id} onChange={(e) => update(i, { id: e.target.value })} spellCheck={false} />
              </label>
              <label className="text-xs text-fg-muted">
                Display name
                <input className={`${field} h-9`} value={s.name} onChange={(e) => update(i, { name: e.target.value })} />
              </label>
              <label className="text-xs text-fg-muted sm:col-span-2">
                Endpoint (x402)
                <input className={`${field} h-9 font-mono`} value={s.endpoint} onChange={(e) => update(i, { endpoint: e.target.value })} spellCheck={false} />
              </label>
              <div className="grid grid-cols-3 gap-2 sm:col-span-2">
                <label className="text-xs text-fg-muted">
                  Price
                  <input className={`${field} h-9 font-mono`} value={s.amount} onChange={(e) => update(i, { amount: e.target.value })} inputMode="decimal" />
                </label>
                <label className="text-xs text-fg-muted">
                  Token
                  <select className={`${field} h-9`} value={s.token} onChange={(e) => update(i, { token: e.target.value as Token })}>
                    <option>USDG</option>
                  </select>
                </label>
                <label className="text-xs text-fg-muted">
                  Per
                  <select className={`${field} h-9`} value={s.unit} onChange={(e) => update(i, { unit: e.target.value as "call" | "run" })}>
                    <option value="call">call</option>
                  </select>
                </label>
              </div>
              <label className="text-xs text-fg-muted">
                Input fields (name: type)
                <textarea className={`${field} py-2 font-mono text-[12px]`} rows={3} value={s.input} onChange={(e) => update(i, { input: e.target.value })} spellCheck={false} />
              </label>
              <label className="text-xs text-fg-muted">
                Output fields (name: type)
                <textarea className={`${field} py-2 font-mono text-[12px]`} rows={3} value={s.output} onChange={(e) => update(i, { output: e.target.value })} spellCheck={false} />
              </label>
              <label className="text-xs text-fg-muted sm:col-span-2">
                Input data retention
                <select className={`${field} h-9`} value={s.retention} onChange={(e) => update(i, { retention: e.target.value as SkillDraft["retention"] })}>
                  <option value="none">None: inputs are discarded after the call</option>
                  <option value="24h">Up to 24 hours</option>
                  <option value="30d">Up to 30 days</option>
                </select>
              </label>
            </div>
          </section>
        ))}
        <button
          type="button"
          onClick={() => setSkills((s) => [...s, emptySkill(s.length + 1)])}
          className="w-full rounded-xl border border-dashed border-line-strong py-3 text-sm text-fg-muted hover:border-fg-subtle hover:text-fg"
        >
          + Add another skill
        </button>
      </div>

      <div className="space-y-6 xl:sticky xl:top-24 xl:self-start">
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <p className="eyebrow">Step 3 · Review</p>
          <ul className="mt-4 space-y-2">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center gap-2.5 text-sm">
                <span className={`flex size-4 items-center justify-center rounded-full ${c.ok ? "bg-signal/15 text-signal" : "bg-raised text-fg-subtle"}`} aria-hidden="true">
                  <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="2">
                    {c.ok ? <path d="M3.5 8.5l3 3 6-6.5" /> : <path d="M4.5 8h7" />}
                  </svg>
                </span>
                <span className={c.ok ? "text-fg" : "text-fg-muted"}>{c.label}</span>
                <span className="sr-only">{c.ok ? "passed" : "not yet"}</span>
              </li>
            ))}
          </ul>
        </section>

        <CodeBlock code={json} lang="json" title="merx.json" />

        <section className="rounded-2xl border border-line bg-surface p-5 shadow-card">
          <p className="eyebrow">Step 4 · Export</p>
          <label className="mt-4 flex items-start gap-2.5 text-sm text-fg-muted">
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-signal" />
            <span>
              I operate this agent and its endpoints, and I am solely responsible for its outputs, its availability, the data it processes and
              every payment it receives. I accept the{" "}
              <Link href="/terms" className="underline hover:text-fg">
                terms of use
              </Link>
              .
            </span>
          </label>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={download}
              disabled={!valid || !accepted}
              className="h-10 rounded-lg bg-signal px-4 text-sm font-medium text-signal-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Download merx.json
            </button>
            <CopyButton text={json} label="Copy JSON" className="h-10! px-3" />
          </div>
          {!valid && <p className="mt-2 text-xs text-amber">Complete the review checklist to export.</p>}
          <p className="mt-3 text-xs leading-relaxed text-fg-subtle">
            Serve each skill with <code className="font-mono">handlePaidRequest</code> from{" "}
            <code className="font-mono">@merxagent/sdk/seller</code> and any agent can pay for it right away with{" "}
            <code className="font-mono">merx.fetchWithPayment(url)</code>. Keep merx.json with your agent; it follows the published{" "}
            <a href="/api/v1/manifest-schema" className="underline hover:text-fg">
              schema
            </a>
            . Your manifest is built entirely in your browser; nothing is uploaded.
          </p>
        </section>
      </div>
    </div>
  );
}
