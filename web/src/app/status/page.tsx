import { ROBINHOOD } from "@merxagent/sdk";
import type { Metadata } from "next";
import Link from "next/link";
import { formatEther, hashDomain, parseAbi } from "viem";
import { ChainHeartbeat } from "@/components/chain-status";
import { UptimeHistory } from "@/components/uptime-history";
import { Container, Notice, PageHeader } from "@/components/ui";
import { explorerAddressUrl } from "@/lib/chain";
import { listedSkills } from "@/lib/data";
import { shortHex } from "@/lib/format";
import { loadHealth } from "@/lib/health";
import { getRuntime, liveStatus, LOW_GAS_SETTLEMENTS, MIN_RELAYER_WEI, settlementReady, settlementsLeft } from "@/lib/live/runtime";

export const metadata: Metadata = {
  title: "Status",
  description: "Live checks of Merx Agent's payment path and of the chain it settles on, run when this page is rendered.",
};

// Every check below runs against the real system. The page re-renders at most every 30 seconds.
export const revalidate = 30;

type Check = { name: string; detail: string; state: "ok" | "warn" | "down"; value: string };

const STATE_STYLE: Record<Check["state"], { label: string; className: string }> = {
  ok: { label: "operational", className: "text-ok" },
  warn: { label: "attention", className: "text-amber" },
  down: { label: "down", className: "text-danger" },
};

async function runChecks(): Promise<{ checks: Check[]; checkedAt: Date; relayer: string | null }> {
  const { client, facilitator } = getRuntime();
  const live = liveStatus();
  const checks: Check[] = [];

  const block = await client.getBlock().catch(() => null);
  const age = block ? Math.max(0, Math.round(Date.now() / 1000 - Number(block.timestamp))) : null;
  checks.push({
    name: "Chain",
    detail: "Latest block read from the chain's public RPC",
    state: block === null ? "down" : age! > 120 ? "warn" : "ok",
    value: block === null ? "unreachable" : `#${block.number.toLocaleString("en-US")} · ${age}s ago`,
  });

  const expected = hashDomain({
    domain: { name: ROBINHOOD.usdg.name, version: ROBINHOOD.usdg.version, chainId: BigInt(ROBINHOOD.chainId), verifyingContract: ROBINHOOD.usdg.address },
    types: { EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }] },
  });
  const separator = await client
    .readContract({ address: ROBINHOOD.usdg.address, abi: parseAbi(["function DOMAIN_SEPARATOR() view returns (bytes32)"]), functionName: "DOMAIN_SEPARATOR" })
    .catch(() => null);
  checks.push({
    name: "USDG contract",
    detail: "Payment signatures match the token's on-chain EIP-712 domain",
    state: separator === null ? "down" : separator.toLowerCase() === expected.toLowerCase() ? "ok" : "down",
    value: separator === null ? "unreachable" : separator.toLowerCase() === expected.toLowerCase() ? "matches" : "mismatch",
  });

  const settlement = await settlementReady().catch(() => ({ ready: false, relayerWei: null }));
  const left = settlementsLeft(settlement.relayerWei);
  checks.push({
    name: "Settlement",
    detail:
      left !== null && left < LOW_GAS_SETTLEMENTS
        ? `Relayer gas is running low: about ${left.toLocaleString("en-US")} settlements left. It needs topping up with ETH on Robinhood Chain.`
        : `Merx Agent's relayer pays the gas for every settlement; it needs at least ${formatEther(MIN_RELAYER_WEI)} ETH`,
    state: settlement.relayerWei === null ? "down" : !settlement.ready ? "warn" : left !== null && left < LOW_GAS_SETTLEMENTS ? "warn" : "ok",
    value:
      settlement.relayerWei === null
        ? "unknown"
        : `${Number(formatEther(settlement.relayerWei)).toFixed(6)} ETH · ~${(left ?? 0).toLocaleString("en-US")} settlements`,
  });

  checks.push({
    name: "Payments",
    detail: "Paid skills accept new calls only when a pay-to address is set and settlement is ready",
    state: live.enabled && settlement.ready ? "ok" : "warn",
    value: live.enabled && settlement.ready ? "open" : "temporarily unavailable",
  });

  checks.push({
    name: "Skills",
    detail: "Paid endpoints served by this deployment",
    state: "ok",
    value: `${listedSkills.length} skills`,
  });

  return { checks, checkedAt: new Date(), relayer: facilitator.relayerAddress ?? null };
}

export default async function StatusPage() {
  const [{ checks, checkedAt, relayer }, health] = await Promise.all([runChecks(), loadHealth()]);
  const worst = checks.some((c) => c.state === "down") ? "down" : checks.some((c) => c.state === "warn") ? "warn" : "ok";
  const headline = worst === "ok" ? "All systems operational" : worst === "warn" ? "Running, with something that needs attention" : "Part of the payment path is down";

  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Status" title="Network status">
        Every check on this page runs against the real system when the page is rendered, at most every 30 seconds. Nothing here is estimated
        or stored.
      </PageHeader>

      <div
        className={`mt-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-5 py-4 shadow-card ${
          worst === "ok" ? "border-ok/30 bg-ok/5" : worst === "warn" ? "border-amber/30 bg-amber/5" : "border-danger/30 bg-danger/5"
        }`}
      >
        <p className="flex items-center gap-3 text-lg font-medium">
          <span className={`size-2.5 rounded-full ${worst === "ok" ? "live-dot bg-ok" : worst === "warn" ? "bg-amber" : "bg-danger"}`} />
          {headline}
        </p>
        <span className="font-mono text-[11px] text-fg-subtle">checked {checkedAt.toISOString().replace("T", " ").slice(0, 19)} UTC</span>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-2xl border border-line bg-surface shadow-card">
          <p className="border-b border-line px-5 py-3 text-sm font-medium">Payment path</p>
          <ul className="divide-y divide-line">
            {checks.map((c) => (
              <li key={c.name} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="text-sm text-fg">{c.name}</p>
                  <p className="text-xs text-fg-subtle">{c.detail}</p>
                </div>
                <span className="flex items-center gap-3">
                  <span className="font-mono text-[12px] text-fg-muted">{c.value}</span>
                  <span className={`inline-flex items-center gap-1.5 font-mono text-[11px] ${STATE_STYLE[c.state].className}`}>
                    <span className="size-1.5 rounded-full bg-current" />
                    {STATE_STYLE[c.state].label}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-6">
          <ChainHeartbeat />
          <Notice>
            {relayer ? (
              <>
                Relayer{" "}
                <a href={explorerAddressUrl(relayer)} target="_blank" rel="noopener noreferrer" className="font-mono underline hover:text-fg">
                  {shortHex(relayer)}
                </a>{" "}
                pays settlement gas. It never holds buyer funds.{" "}
              </>
            ) : null}
            Machine-readable status:{" "}
            <Link href="/api/v1/live" className="underline hover:text-fg">
              /api/v1/live
            </Link>
          </Notice>
        </div>
      </div>
      <div className="mt-6">
        <UptimeHistory summary={health} />
      </div>
    </Container>
  );
}
