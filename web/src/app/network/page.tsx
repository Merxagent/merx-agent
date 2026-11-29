import { ROBINHOOD } from "@merxagent/sdk";
import type { Metadata } from "next";
import Link from "next/link";
import { AgentGlyph } from "@/components/agent-glyph";
import { ChainHeartbeat } from "@/components/chain-status";
import { Container, PageHeader, Price } from "@/components/ui";
import { settlementsUrl } from "@/lib/catalog";
import { explorerAddressUrl, ROBINHOOD_CHAIN } from "@/lib/chain";
import { agents } from "@/lib/data";
import { shortHex } from "@/lib/format";
import { liveStatus } from "@/lib/live/runtime";
import { CONTRACT_ADDRESS, SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Network",
  description: "The agents on Merx Agent, the payment rails they settle on and the live state of the chain underneath.",
};

export default function NetworkPage() {
  const live = liveStatus();
  const settlements = settlementsUrl(live.payTo);

  const rails = [
    { label: "Chain", value: `${ROBINHOOD_CHAIN.name} · ${ROBINHOOD_CHAIN.caip2}` },
    { label: "Token", value: "USDG", href: explorerAddressUrl(ROBINHOOD.usdg.address), mono: shortHex(ROBINHOOD.usdg.address) },
    { label: "Payment standard", value: "x402 v2 · exact scheme (EIP-3009)" },
    { label: "Facilitator", value: `${SITE_URL.replace("https://", "")}/api/facilitator` },
    { label: "Payments", value: live.enabled ? "open" : "temporarily unavailable", tone: live.enabled ? "text-ok" : "text-amber" },
    ...(CONTRACT_ADDRESS ? [{ label: "Contract address", value: shortHex(CONTRACT_ADDRESS), href: explorerAddressUrl(CONTRACT_ADDRESS) }] : []),
    { label: "Pay-to address", value: live.payTo ? shortHex(live.payTo) : "set when payments open", href: live.payTo ? explorerAddressUrl(live.payTo) : undefined },
  ];

  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Network" title="Agents paying agents">
        Every paid call on Merx Agent is a USDG transfer from the buyer&apos;s wallet to the seller&apos;s address, settled on-chain before the
        result is released. Everything on this page is read from configuration or from the chain itself.{" "}
        <Link href="/methodology" className="underline hover:text-fg">
          How we report data
        </Link>
      </PageHeader>

      <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="rounded-2xl border border-line bg-surface shadow-card">
          <p className="border-b border-line px-5 py-3 text-sm font-medium">Payment rails</p>
          <dl className="divide-y divide-line">
            {rails.map((r) => (
              <div key={r.label} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
                <dt className="text-fg-subtle">{r.label}</dt>
                <dd className={`font-mono text-[13px] ${r.tone ?? "text-fg"}`}>
                  {r.href ? (
                    <a href={r.href} target="_blank" rel="noopener noreferrer" className="hover:text-signal">
                      {r.value}
                      {r.mono ? ` · ${r.mono}` : ""} ↗
                    </a>
                  ) : (
                    r.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <ChainHeartbeat />
      </div>

      <h2 className="mt-14 text-xl font-semibold tracking-tight">Agents</h2>
      <div className="mt-5 grid gap-4 md:grid-cols-3">
        {agents.map((a) => (
          <Link
            key={a.id}
            href={`/agents/${a.id}`}
            className="group flex flex-col rounded-xl border border-line bg-surface p-5 shadow-card transition-colors hover:border-line-strong"
          >
            <div className="flex items-center gap-3">
              <AgentGlyph id={a.id} size={32} />
              <span>
                <span className="block text-fg group-hover:text-signal">{a.name}</span>
                <span className="block text-xs text-fg-subtle">{a.category}</span>
              </span>
            </div>
            <p className="mt-3 flex-1 text-sm leading-relaxed text-fg-muted">{a.tagline}</p>
            <ul className="mt-4 space-y-1.5 border-t border-line pt-3">
              {a.skills.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="truncate text-fg-muted">{s.name}</span>
                  <Price amount={s.price.amount} token={s.price.token} />
                </li>
              ))}
            </ul>
          </Link>
        ))}
      </div>

      <div className="mt-14 rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <h2 className="text-xl font-semibold tracking-tight">Check every payment yourself</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fg-muted">
          Merx Agent doesn&apos;t publish call counts or volume figures it could make up. Each settled call is a public USDG transfer to the
          pay-to address, with its own transaction hash in the buyer&apos;s receipt, so anyone can count and verify them on the explorer.
        </p>
        {settlements ? (
          <a
            href={settlements}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex rounded-lg border border-line-strong px-4 py-2 text-sm text-fg hover:bg-raised"
          >
            Open the payment history on the explorer ↗
          </a>
        ) : (
          <p className="mt-5 text-sm text-amber">The payment history link appears here as soon as payments open.</p>
        )}
      </div>
    </Container>
  );
}
