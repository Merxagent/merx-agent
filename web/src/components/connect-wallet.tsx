"use client";

import { ROBINHOOD } from "@merxagent/sdk";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, useAccountEffect, useBalance, useDisconnect, useReadContract, useSwitchChain } from "wagmi";
import { explorerAddressUrl, ROBINHOOD_CHAIN } from "@/lib/chain";
import { shortHex } from "@/lib/format";

const BALANCE_QUERY = { refetchInterval: 30_000 } as const;

// Read-only connection: the header button never asks for a signature or a transaction.
// RainbowKit's modal lists every supported wallet; the panel below shows Merx Agent's own view of the account.
export function ConnectWallet({ className = "" }: { className?: string }) {
  const { address, chainId, connector, isConnected } = useAccount();
  const { openConnectModal, connectModalOpen } = useConnectModal();
  const { disconnect } = useDisconnect();
  const { switchChainAsync, isPending: switching } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  // Balances come from the chain directly, so they show even while the wallet sits on another network.
  const eth = useBalance({ address, chainId: ROBINHOOD.chainId, query: { enabled: !!address, ...BALANCE_QUERY } });
  const usdg = useReadContract({
    address: ROBINHOOD.usdg.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: ROBINHOOD.chainId,
    query: { enabled: !!address, ...BALANCE_QUERY },
  });

  useAccountEffect({
    onDisconnect() {
      setOpen(false);
      setError(null);
    },
  });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function switchChain() {
    setError(null);
    try {
      await switchChainAsync({ chainId: ROBINHOOD.chainId });
    } catch (e) {
      const message = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? "";
      setError(
        /reject|denied|cancel/i.test(message)
          ? "Network switch was cancelled in your wallet."
          : "This wallet could not switch automatically. Switch to chain ID 4663 inside the wallet app.",
      );
    }
  }

  const onRobinhood = chainId === ROBINHOOD.chainId;

  return (
    <div ref={ref} className={`relative ${className}`}>
      {isConnected && address ? (
        <button
          type="button"
          onClick={() => {
            setError(null);
            setOpen((v) => !v);
          }}
          aria-expanded={open}
          className="flex h-9 items-center gap-2 rounded-lg border border-line px-3 font-mono text-[12px] text-fg hover:border-line-strong"
        >
          <span className={`size-1.5 rounded-full ${onRobinhood ? "bg-ok" : "bg-amber"}`} />
          {shortHex(address)}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => openConnectModal?.()}
          disabled={connectModalOpen}
          className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-line px-3 text-sm text-fg hover:border-line-strong disabled:opacity-60"
        >
          <svg viewBox="0 0 20 20" className="size-4 text-fg-muted" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <rect x="2.5" y="5" width="15" height="11" rx="2" />
            <path d="M2.5 8h15M13.5 12h1" strokeLinecap="round" />
          </svg>
          Connect wallet
        </button>
      )}

      {open && isConnected && address && (
        <div className="absolute right-0 top-11 z-50 w-72 rounded-xl border border-line-strong bg-surface p-4 shadow-card" role="dialog" aria-label="Wallet">
          <p className="eyebrow">Connected{connector?.name ? ` · ${connector.name}` : ""} (read-only)</p>
          <p className="mt-1 break-all font-mono text-[13px]">{address}</p>
          <dl className="mt-3 space-y-1.5 text-sm">
            <div className="flex justify-between">
              <dt className="text-fg-subtle">Network</dt>
              <dd className={onRobinhood ? "text-ok" : "text-amber"}>{onRobinhood ? ROBINHOOD_CHAIN.name : "Other network"}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-fg-subtle">USDG</dt>
              <dd className="font-mono text-[13px]">
                {usdg.data !== undefined ? Number(formatUnits(usdg.data, ROBINHOOD.usdg.decimals)).toLocaleString("en-US", { maximumFractionDigits: 6 }) : usdg.isError ? "unavailable" : "…"}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-fg-subtle">ETH</dt>
              <dd className="font-mono text-[13px]">{eth.data ? Number(formatUnits(eth.data.value, 18)).toFixed(6) : eth.isError ? "unavailable" : "…"}</dd>
            </div>
          </dl>
          {usdg.data === BigInt(0) && (
            <Link href="/get-started" onClick={() => setOpen(false)} className="mt-3 block rounded-lg border border-signal/40 bg-signal/5 px-3 py-2 text-xs text-fg hover:bg-signal/10">
              No USDG yet. See how to get some →
            </Link>
          )}
          {!onRobinhood && (
            <button
              type="button"
              onClick={switchChain}
              disabled={switching}
              className="mt-3 w-full rounded-lg bg-signal px-3 py-2 text-sm font-medium text-signal-ink hover:opacity-90 disabled:opacity-60"
            >
              {switching ? "Confirm in your wallet…" : "Switch to chain 4663"}
            </button>
          )}
          <div className="mt-3 flex gap-2">
            <Link
              href="/payments"
              onClick={() => setOpen(false)}
              className="flex-1 rounded-lg border border-line px-3 py-1.5 text-center text-xs text-fg-muted hover:text-fg"
            >
              My payments
            </Link>
            <Link
              href="/dashboard"
              onClick={() => setOpen(false)}
              className="flex-1 rounded-lg border border-line px-3 py-1.5 text-center text-xs text-fg-muted hover:text-fg"
            >
              Earnings
            </Link>
            <a
              href={explorerAddressUrl(address)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 rounded-lg border border-line px-3 py-1.5 text-center text-xs text-fg-muted hover:text-fg"
            >
              Explorer ↗
            </a>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                disconnect();
              }}
              className="flex-1 rounded-lg border border-line px-3 py-1.5 text-xs text-fg-muted hover:text-fg"
            >
              Disconnect
            </button>
          </div>
          {error && <p className="mt-3 text-xs text-amber">{error}</p>}
          <p className="mt-3 border-t border-line pt-3 text-[11px] leading-relaxed text-fg-subtle">
            Merx Agent only reads your address and balances here. It never holds your funds. You are responsible for every transaction you sign.{" "}
            <Link href="/terms" className="underline hover:text-fg">
              Terms
            </Link>
          </p>
        </div>
      )}
    </div>
  );
}
