"use client";

import { ROBINHOOD } from "@merxagent/sdk";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { useState } from "react";
import { erc20Abi, formatUnits } from "viem";
import { useAccount, useReadContract, useSwitchChain } from "wagmi";
import { explorerAddressUrl } from "@/lib/chain";
import { shortHex } from "@/lib/format";
import { CopyButton } from "./copy-button";

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4 rounded-xl border border-line bg-surface p-5 shadow-card">
      <span
        className={`flex size-7 shrink-0 items-center justify-center rounded-full font-mono text-xs ${done ? "bg-ok/15 text-ok" : "bg-raised text-fg-muted"}`}
        aria-label={done ? "done" : `step ${n}`}
      >
        {done ? "✓" : n}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="font-medium">{title}</h3>
        <div className="mt-1.5 space-y-3 text-sm leading-relaxed text-fg-muted">{children}</div>
      </div>
    </li>
  );
}

const button = "inline-flex h-9 items-center rounded-lg bg-signal px-3.5 text-sm font-medium text-signal-ink hover:opacity-90 disabled:opacity-50";

// Walks a person through wallet, network and USDG, reading their real state at each step.
export function WalletSetup() {
  const { address, chainId, isConnected } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { switchChainAsync, isPending } = useSwitchChain();
  const [switchError, setSwitchError] = useState<string | null>(null);
  const usdg = useReadContract({
    address: ROBINHOOD.usdg.address,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    chainId: ROBINHOOD.chainId,
    query: { enabled: !!address, refetchInterval: 15_000 },
  });
  const onChain = chainId === ROBINHOOD.chainId;
  const balance = usdg.data !== undefined ? Number(formatUnits(usdg.data, ROBINHOOD.usdg.decimals)) : null;
  const funded = balance !== null && balance > 0;

  async function addNetwork() {
    setSwitchError(null);
    try {
      await switchChainAsync({ chainId: ROBINHOOD.chainId });
    } catch (e) {
      const msg = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? "";
      setSwitchError(/reject|denied|cancel/i.test(msg) ? "Cancelled in your wallet." : "Your wallet could not add it automatically. Add chain ID 4663 in the wallet's network settings.");
    }
  }

  return (
    <ol className="space-y-4">
      <Step n={1} done={isConnected} title="Connect a wallet">
        <p>Any EVM wallet works: a browser extension, a mobile wallet or a hardware wallet. Merx Agent only reads your address and balances.</p>
        {isConnected && address ? (
          <p className="font-mono text-[13px] text-fg">Connected: {shortHex(address)}</p>
        ) : (
          <button type="button" className={button} onClick={() => openConnectModal?.()}>
            Connect wallet
          </button>
        )}
      </Step>

      <Step n={2} done={isConnected && onChain} title="Add chain 4663 to your wallet">
        <p>Payments settle on mainnet chain ID 4663. One click adds it to your wallet and switches to it.</p>
        {isConnected && !onChain && (
          <button type="button" className={button} onClick={addNetwork} disabled={isPending}>
            {isPending ? "Confirm in your wallet…" : "Add chain 4663"}
          </button>
        )}
        {switchError && <p className="text-xs text-amber">{switchError}</p>}
      </Step>

      <Step n={3} done={funded} title="Hold some USDG">
        <p>
          Skills are paid in USDG, a dollar stablecoin. Most calls cost less than one cent, so a dollar goes a long way. You don&apos;t need ETH:
          buyers never pay gas.
        </p>
        <p>
          Get USDG on chain 4663 from an exchange or bridge that supports it, and send it to your address. Before you send, check the token
          contract below: it is the only USDG Merx Agent accepts.
        </p>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[12px]">
          <span className="text-fg-subtle">USDG contract</span>
          <a href={explorerAddressUrl(ROBINHOOD.usdg.address)} target="_blank" rel="noopener noreferrer" className="break-all text-fg hover:text-signal">
            {ROBINHOOD.usdg.address} ↗
          </a>
          <CopyButton text={ROBINHOOD.usdg.address} label="Copy" className="h-6!" />
        </div>
        {isConnected && address && (
          <p className="text-[13px]">
            Your balance:{" "}
            <span className={`font-mono ${funded ? "text-ok" : "text-fg"}`}>
              {balance === null ? (usdg.isError ? "unavailable" : "…") : `${balance.toLocaleString("en-US", { maximumFractionDigits: 6 })} USDG`}
            </span>
            {!funded && balance !== null && <span className="text-fg-subtle"> · this updates by itself once USDG arrives</span>}
          </p>
        )}
      </Step>

      <Step n={4} done={false} title="Call your first skill">
        <p>
          Open a skill, tick the confirmation and press Pay. You sign one gasless authorization for the exact price, and the result comes back
          with its transaction.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/agents/warden#injection-scan" className={button}>
            Try Warden for 0.002 USDG
          </Link>
          <Link href="/payments" className="inline-flex h-9 items-center rounded-lg border border-line-strong px-3.5 text-sm text-fg hover:bg-raised">
            My payments
          </Link>
        </div>
      </Step>
    </ol>
  );
}
