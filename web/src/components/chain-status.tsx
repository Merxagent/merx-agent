"use client";

import { useEffect, useState } from "react";
import { explorerBlockUrl, fetchLatestBlock, ROBINHOOD_CHAIN, type LatestBlock } from "@/lib/chain";

type State = { status: "loading" } | { status: "live"; block: LatestBlock; rpcMs: number } | { status: "offline" };

// Polls the latest block of the settlement chain through Merx Agent's cached proxy.
export function useLatestBlock(intervalMs = 6000): State {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let cancelled = false;
    let controller: AbortController | null = null;
    async function poll() {
      controller?.abort();
      controller = new AbortController();
      const started = performance.now();
      try {
        const block = await fetchLatestBlock(controller.signal);
        if (!cancelled) setState({ status: "live", block, rpcMs: Math.round(performance.now() - started) });
      } catch (e) {
        if (!cancelled && (e as Error).name !== "AbortError") setState({ status: "offline" });
      }
    }
    void poll();
    const id = setInterval(() => void poll(), intervalMs);
    return () => {
      cancelled = true;
      controller?.abort();
      clearInterval(id);
    };
  }, [intervalMs]);
  return state;
}

export function ChainStatusInline() {
  const state = useLatestBlock();
  if (state.status === "loading") return <span className="text-fg-subtle">connecting to mainnet…</span>;
  if (state.status === "offline") return <span className="text-amber">mainnet RPC unreachable</span>;
  return (
    <a
      href={explorerBlockUrl(state.block.number)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 text-fg-muted hover:text-fg"
      title="Live from mainnet (chain 4663)"
    >
      <span className="live-dot size-1.5 rounded-full bg-ok" />
      Mainnet live · block <span className="tabular-nums text-fg">#{state.block.number.toLocaleString("en-US")}</span>
    </a>
  );
}

export function ChainHeartbeat() {
  const state = useLatestBlock(6000);
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const block = state.status === "live" ? state.block : null;
  const age = block && now ? Math.max(0, Math.round(now / 1000 - block.timestamp)) : null;

  const rows: { label: string; value: string; href?: string }[] = [
    { label: "Network", value: `Mainnet · chain ${ROBINHOOD_CHAIN.id}` },
    {
      label: "Latest block",
      value: block ? `#${block.number.toLocaleString("en-US")}` : state.status === "offline" ? "unreachable" : "…",
      href: block ? explorerBlockUrl(block.number) : undefined,
    },
    { label: "Block age", value: age === null ? "…" : `${age}s` },
    { label: "Base fee", value: block ? `${block.baseFeeGwei.toFixed(4)} gwei` : "…" },
    { label: "Round trip", value: state.status === "live" ? `${state.rpcMs} ms` : "…" },
  ];

  return (
    <div className="rounded-xl border border-line bg-surface p-5 shadow-card">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-medium">
          <span className={`size-2 rounded-full ${state.status === "live" ? "live-dot bg-ok" : state.status === "offline" ? "bg-danger" : "bg-fg-subtle"}`} />
          Chain heartbeat
        </p>
        <span className="rounded-full border border-ok/30 bg-ok/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ok">real data</span>
      </div>
      <dl className="mt-4 space-y-2.5">
        {rows.map((r) => (
          <div key={r.label} className="flex items-baseline justify-between gap-4 text-sm">
            <dt className="text-fg-subtle">{r.label}</dt>
            <dd className="font-mono text-[13px] tabular-nums">
              {r.href ? (
                <a href={r.href} target="_blank" rel="noopener noreferrer" className="text-fg hover:text-signal">
                  {r.value} ↗
                </a>
              ) : (
                r.value
              )}
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-4 text-xs text-fg-subtle">Read from the chain every few seconds through a cached proxy, so the public RPC is never overloaded.</p>
    </div>
  );
}
