"use client";

import { explorerTxUrl, ROBINHOOD } from "@merxagent/sdk";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { explorerAddressUrl } from "@/lib/chain";
import { shortHex } from "@/lib/format";
import { clearReceipts, loadReceipts, type Receipt } from "@/lib/receipts";

export function MyPayments() {
  const { address } = useAccount();
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);

  useEffect(() => {
    // localStorage is only readable after mount.
    const id = setTimeout(() => setReceipts(loadReceipts()), 0);
    return () => clearTimeout(id);
  }, []);

  const total = (receipts ?? []).reduce((sum, r) => sum + Number(r.amount), 0);

  return (
    <div className="space-y-6">
      {address && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-5 py-4 shadow-card">
          <p className="text-sm text-fg-muted">
            Full on-chain history for <span className="font-mono text-fg">{shortHex(address)}</span>, including payments made from other devices
            or by your agents.
          </p>
          <a
            href={`${explorerAddressUrl(address)}?tab=token_transfers`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg border border-line-strong px-3 py-1.5 text-sm text-fg hover:bg-raised"
          >
            Open on the explorer ↗
          </a>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <p className="text-sm font-medium">Paid from this browser</p>
          {receipts && receipts.length > 0 && (
            <span className="flex items-center gap-4 font-mono text-[12px] text-fg-subtle">
              {receipts.length} calls · {total.toLocaleString("en-US", { maximumFractionDigits: 6 })} USDG
              <button
                type="button"
                onClick={() => {
                  clearReceipts();
                  setReceipts([]);
                }}
                className="text-fg-muted underline hover:text-fg"
              >
                Clear
              </button>
            </span>
          )}
        </div>
        {receipts === null ? (
          <p className="px-5 py-10 text-center text-sm text-fg-subtle">Loading…</p>
        ) : receipts.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-fg">No payments from this browser yet.</p>
            <p className="mt-1 text-sm text-fg-muted">Calls you pay for in a skill&apos;s Try it panel show up here, each with its transaction.</p>
            <Link href="/get-started" className="mt-5 inline-flex rounded-lg border border-line-strong px-4 py-2 text-sm hover:bg-raised">
              Get started
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-150 border-collapse text-sm">
              <thead>
                <tr className="border-b border-line">
                  {["When", "Skill", "Amount", "Wallet", "Transaction"].map((h) => (
                    <th key={h} className={`px-5 py-2.5 font-normal ${h === "Amount" ? "text-right" : "text-left"}`}>
                      <span className="eyebrow">{h}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {receipts.map((r) => (
                  <tr key={r.transaction} className="border-b border-line last:border-b-0">
                    <td className="px-5 py-2.5 font-mono text-[12px] text-fg-muted">{new Date(r.at).toLocaleString()}</td>
                    <td className="px-5 py-2.5 text-fg">{r.skill}</td>
                    <td className="px-5 py-2.5 text-right font-mono text-[12px] text-signal">{r.amount} USDG</td>
                    <td className="px-5 py-2.5 font-mono text-[12px] text-fg-muted">{shortHex(r.payer)}</td>
                    <td className="px-5 py-2.5 font-mono text-[12px]">
                      <a href={explorerTxUrl(ROBINHOOD, r.transaction)} target="_blank" rel="noopener noreferrer" className="text-fg hover:text-signal">
                        {shortHex(r.transaction, 8, 6)} ↗
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="text-xs text-fg-subtle">
        Receipts on this page are stored only in this browser. Clearing them never affects your payments, which stay on-chain.
      </p>
    </div>
  );
}
