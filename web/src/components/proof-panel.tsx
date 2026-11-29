import { formatEther } from "viem";
import { explorerAddressUrl, explorerBlockUrl } from "@/lib/chain";
import { loadHealth } from "@/lib/health";
import { getRuntime, liveStatus, settlementReady, settlementsLeft } from "@/lib/live/runtime";
import { loadBoard, testBuyers } from "@/lib/sales";
import { ActivityFeed } from "./activity-feed";

// Server-rendered proof: every number here is read when the page is rendered, from the chain, the health checks
// and the settled sales. Nothing waits on the browser, and nothing is shown that the system has not recorded.

// Wall-clock time for this render. Server components render once per request, so reading the clock is intended.
const renderClock = () => Date.now();

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s} s ago`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

async function latestBlock() {
  try {
    const block = await Promise.race([
      getRuntime().client.getBlock({ blockTag: "latest" }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 3000)),
    ]);
    return { number: Number(block.number), at: Number(block.timestamp) * 1000 };
  } catch {
    return null;
  }
}

export async function ProofPanel() {
  const live = liveStatus();
  const [block, health, gas, board] = await Promise.all([
    latestBlock(),
    loadHealth().catch(() => null),
    settlementReady().catch(() => ({ ready: false, relayerWei: null })),
    loadBoard().catch(() => ({ skills: {} })),
  ]);
  const now = renderClock();
  const last = health?.last ?? null;
  const lastResults = last ? Object.values(last.results) : [];
  let up = 0;
  let total = 0;
  for (const day of Object.values(health?.days ?? {})) {
    for (const t of Object.values(day)) {
      up += t.up;
      total += t.total;
    }
  }
  const sales = Object.values(board.skills);
  const calls = sales.reduce((n, s) => n + s.calls, 0);
  const paid = sales.reduce((n, s) => n + Number(s.revenue), 0);
  // Purchases from the operator's own test wallet count, and the number says so.
  const tests = testBuyers();
  const includesTests = sales.some((s) => s.buyers.some((b) => tests.has(b.toLowerCase())));

  const cells: { k: string; v: string; sub: string; href?: string; tone?: string }[] = [
    {
      k: "Latest block",
      v: block ? `#${block.number.toLocaleString("en-US")}` : "unreachable",
      sub: block ? `Robinhood Chain · ${ago(now - block.at)}` : "the chain's RPC did not answer in time",
      href: block ? explorerBlockUrl(block.number) : undefined,
      tone: block ? "text-fg" : "text-amber",
    },
    {
      k: "Last health check",
      v: last ? `${lastResults.filter(Boolean).length} / ${lastResults.length} passing` : "not run yet",
      sub: last ? `every 10 minutes · ${ago(now - last.at)}` : "the first check runs within 10 minutes",
      tone: last && lastResults.every(Boolean) ? "text-ice" : "text-fg",
    },
    {
      k: "Uptime",
      v: total ? `${((up / total) * 100).toFixed(2)}%` : "–",
      sub: total ? `${total.toLocaleString("en-US")} checks since ${health?.since ?? "launch"}` : "no checks recorded yet",
    },
    {
      k: "Payments",
      v: live.enabled ? "open" : "paused",
      sub:
        gas.relayerWei !== null
          ? `relayer gas ${Number(formatEther(gas.relayerWei)).toFixed(5)} ETH · ~${(settlementsLeft(gas.relayerWei) ?? 0).toLocaleString("en-US")} settlements`
          : "settlement relayer",
      tone: live.enabled ? "text-ice" : "text-amber",
    },
    {
      k: "Paid to sellers",
      v: `${paid.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} USDG`,
      sub: `${calls.toLocaleString("en-US")} settled ${calls === 1 ? "call" : "calls"}${includesTests ? ", including test calls by the Merx team" : ""}`,
    },
    {
      k: "Merx pay-to",
      v: live.payTo ? `${live.payTo.slice(0, 6)}…${live.payTo.slice(-4)}` : "not set",
      sub: "every payment to it is on Blockscout",
      href: live.payTo ? explorerAddressUrl(live.payTo) : undefined,
    },
  ];

  return (
    <div className="grid gap-6">
      <dl className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
        {cells.map((c) => (
          <div key={c.k} className="bg-canvas p-5">
            <dt className="font-mono text-[11px] text-fg-subtle">{c.k}</dt>
            <dd className={`mt-2 truncate font-display text-[24px] font-semibold tracking-[-0.03em] tabular-nums ${c.tone ?? "text-fg"}`}>
              {c.href ? (
                <a href={c.href} target="_blank" rel="noopener noreferrer" className="hover:underline">
                  {c.v}
                </a>
              ) : (
                c.v
              )}
            </dd>
            <dd className="mt-1 text-[12px] text-fg-muted">{c.sub}</dd>
          </div>
        ))}
      </dl>
      {calls > 0 ? (
        <ActivityFeed limit={5} />
      ) : (
        <p className="border border-dashed border-line-strong px-5 py-4 text-[13px] text-fg-muted">
          No paid calls have settled yet. The first one will appear here with its transaction on Blockscout, and so will every one after it.
        </p>
      )}
    </div>
  );
}
