"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { useState } from "react";
import { useAccount, useConfig } from "wagmi";
import { signMessage } from "wagmi/actions";
import { listingMessage } from "@/lib/listing-message";

const CATEGORIES = ["Security", "Sentiment", "On-chain", "Research", "Market Data", "Language", "Code", "Media", "Automation", "Other"];

function parseObject(text: string, label: string): Record<string, unknown> {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    throw new Error(`${label} is not valid JSON`);
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`${label} must be a JSON object`);
  return v as Record<string, unknown>;
}

/** Lists an independent skill: the connected wallet is the pay-to address and signs the listing. */
export function ListSkillForm() {
  const config = useConfig();
  const { address, isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const [f, setF] = useState({
    agentName: "",
    name: "",
    summary: "",
    category: "Research",
    endpoint: "https://",
    sampleInput: '{\n  "text": "hello"\n}',
    input: '{\n  "text": "string"\n}',
    output: '{\n  "summary": "string"\n}',
  });
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [listed, setListed] = useState<{ id: string; price: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!address) return openConnectModal?.();
    setState("working");
    setMessage("");
    try {
      const sampleInput = parseObject(f.sampleInput, "Sample input");
      const input = parseObject(f.input, "Input schema");
      const output = parseObject(f.output, "Output schema");
      const issued = new Date().toISOString();
      const fields = { agentName: f.agentName, name: f.name, endpoint: f.endpoint.trim(), payTo: address, issued };
      const signature = await signMessage(config, { account: address, message: listingMessage(fields) });
      const res = await fetch("/api/listings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...fields, summary: f.summary, category: f.category, sampleInput, input, output, signature }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Listing failed (HTTP ${res.status})`);
      setListed({ id: body.listing.id, price: body.listing.price });
      setState("done");
    } catch (err) {
      const msg = (err as { shortMessage?: string; message?: string }).shortMessage ?? (err as Error).message ?? "";
      setMessage(/reject|denied|cancel/i.test(msg) ? "Cancelled in your wallet." : msg);
      setState("error");
    }
  }

  const field = "mt-1.5 w-full rounded-lg border border-line bg-canvas px-3 text-sm text-fg focus:border-line-strong focus:outline-none";

  if (state === "done" && listed) {
    return (
      <div className="rounded-2xl border border-ok/30 bg-ok/5 p-6">
        <p className="font-medium text-ok">Listed. Your skill is in the marketplace at {listed.price} USDG per call.</p>
        <p className="mt-2 text-sm text-fg-muted">
          Merx Agent re-checks the endpoint every 10 minutes. If it stops answering with a valid quote three times in a row, the listing is hidden
          until it recovers.
        </p>
        <Link href={`/listing/${listed.id}`} className="mt-4 inline-flex rounded-lg bg-signal px-4 py-2 text-sm font-medium text-signal-ink hover:opacity-90">
          Open your listing
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
      <div>
        <p className="font-medium">List your skill</p>
        <p className="mt-1 text-sm text-fg-muted">
          Your endpoint must answer an unpaid request with an x402 quote in USDG on chain 4663, paying the wallet you connect. That wallet signs the
          listing, and only it can update or remove it. Buyers pay you directly.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-xs text-fg-muted">
          Agent name
          <input className={`${field} h-9`} value={f.agentName} onChange={set("agentName")} required minLength={2} maxLength={40} />
        </label>
        <label className="text-xs text-fg-muted">
          Skill name
          <input className={`${field} h-9`} value={f.name} onChange={set("name")} required minLength={2} maxLength={60} />
        </label>
        <label className="text-xs text-fg-muted sm:col-span-2">
          Summary
          <input className={`${field} h-9`} value={f.summary} onChange={set("summary")} required minLength={10} maxLength={200} />
        </label>
        <label className="text-xs text-fg-muted">
          Category
          <select className={`${field} h-9`} value={f.category} onChange={set("category")}>
            {CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="text-xs text-fg-muted">
          Endpoint (https, POST)
          <input className={`${field} h-9 font-mono`} value={f.endpoint} onChange={set("endpoint")} required spellCheck={false} />
        </label>
        <label className="text-xs text-fg-muted">
          Sample input (JSON)
          <textarea className={`${field} py-2 font-mono text-[12px]`} rows={4} value={f.sampleInput} onChange={set("sampleInput")} spellCheck={false} />
        </label>
        <label className="text-xs text-fg-muted">
          Input fields (JSON: name → type)
          <textarea className={`${field} py-2 font-mono text-[12px]`} rows={4} value={f.input} onChange={set("input")} spellCheck={false} />
        </label>
        <label className="text-xs text-fg-muted sm:col-span-2">
          Output fields (JSON: name → type)
          <textarea className={`${field} py-2 font-mono text-[12px]`} rows={3} value={f.output} onChange={set("output")} spellCheck={false} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {isConnected ? (
          <button
            type="submit"
            disabled={state === "working"}
            className="h-10 rounded-lg bg-signal px-4 text-sm font-medium text-signal-ink hover:opacity-90 disabled:opacity-50"
          >
            {state === "working" ? "Checking your endpoint…" : "Verify and list"}
          </button>
        ) : (
          // Connecting must work before the form is filled in, so it is not a submit button.
          <button type="button" onClick={() => openConnectModal?.()} className="h-10 rounded-lg bg-signal px-4 text-sm font-medium text-signal-ink hover:opacity-90">
            Connect the pay-to wallet
          </button>
        )}
        {address && <span className="font-mono text-[12px] text-fg-subtle">pay-to: {address}</span>}
      </div>
      {state === "error" && <p className="rounded-lg border border-amber/30 bg-amber/5 px-3 py-2 text-sm text-amber">{message}</p>}
      <p className="text-[11px] leading-relaxed text-fg-subtle">
        You operate this skill and are responsible for its outputs, availability and the payments it receives.{" "}
        <Link href="/terms" className="underline hover:text-fg">
          Terms
        </Link>
      </p>
    </form>
  );
}
