"use client";

// Declares the treasury as the ERC-8004 payment wallet of every house agent. The treasury signs one AgentWalletSet per
// agent; the relayer, which owns the identities, submits each one. Anyone can see the current wallets; only the
// treasury's signature can change them.

import { explorerTxUrl, ROBINHOOD } from "@merxagent/sdk";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useCallback, useEffect, useState } from "react";
import { getAddress, type Address } from "viem";
import { useAccount, useConfig } from "wagmi";
import { signTypedData } from "wagmi/actions";
import { agentWalletTypedData } from "@/lib/agent-wallet";
import { explorerAddressUrl } from "@/lib/chain";

interface Row {
  agent: string;
  name: string;
  agentId: number;
  owner: Address;
  wallet: Address;
  isTreasury: boolean;
}
interface State {
  treasury: Address | null;
  chainTime: number;
  agents: Row[];
}

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function AgentWallets() {
  const config = useConfig();
  const { address, connector } = useAccount();
  const { openConnectModal } = useConnectModal();
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [txs, setTxs] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const res = await fetch("/api/erc8004/agent-wallet", { cache: "no-store" });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw new Error(body?.detail ?? "Could not read the identity registry.");
    setState(body as State);
    return body as State;
  }, []);

  useEffect(() => {
    let live = true;
    fetch("/api/erc8004/agent-wallet", { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (!live) return;
        if (!res.ok || !body) setError(body?.detail ?? "Could not read the identity registry.");
        else setState(body as State);
      })
      .catch(() => live && setError("Could not read the identity registry."));
    return () => {
      live = false;
    };
  }, []);

  const isTreasury = !!address && !!state?.treasury && getAddress(address) === getAddress(state.treasury);

  /** Asks the wallet to choose which accounts this site may use, so the treasury can be picked (MetaMask and most others). */
  async function switchAccount() {
    setError(null);
    try {
      const provider = (await connector?.getProvider()) as { request(args: { method: string; params?: unknown[] }): Promise<unknown> } | undefined;
      if (!provider?.request) throw new Error("no provider");
      await provider.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
    } catch (e) {
      const message = (e as Error).message ?? "";
      if (message.includes("User rejected")) return;
      setError("This wallet cannot switch accounts from here. Disconnect it (top right), then connect again and choose the treasury account.");
    }
  }
  const pending = state?.agents.filter((a) => !a.isTreasury) ?? [];

  async function declareAll() {
    if (!address || !state?.treasury) return;
    setError(null);
    try {
      for (const row of pending) {
        setBusy(row.agent);
        // A fresh deadline for each signature: the registry accepts at most five minutes ahead of its own clock.
        const now = (await load()).chainTime;
        const deadline = BigInt(now + 240);
        const signature = await signTypedData(config, { account: address, ...agentWalletTypedData(ROBINHOOD.chain.id, BigInt(row.agentId), getAddress(state.treasury), row.owner, deadline) });
        const res = await fetch("/api/erc8004/agent-wallet", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ agentId: row.agentId, deadline: deadline.toString(), signature }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`${row.name}: ${body.detail ?? body.error ?? "the registry did not accept the update."}`);
        if (body.transaction) setTxs((t) => ({ ...t, [row.agent]: body.transaction }));
      }
      await load();
    } catch (e) {
      const message = (e as Error).message;
      setError(message.includes("User rejected") ? "You cancelled a signature. The agents already done stay done; run it again for the rest." : message);
      await load().catch(() => {});
    } finally {
      setBusy(null);
    }
  }

  if (!state) return <p className="mt-8 text-[13px] text-fg-subtle">{error ?? "Reading the identity registry…"}</p>;

  return (
    <div className="mt-10">
      <div className="overflow-x-auto border border-line">
        <table className="w-full min-w-[560px] text-left text-[13px]">
          <thead className="border-b border-line text-[12px] text-fg-subtle">
            <tr>
              <th className="px-4 py-2.5 font-normal">Agent</th>
              <th className="px-4 py-2.5 font-normal">ERC-8004 id</th>
              <th className="px-4 py-2.5 font-normal">Payment wallet</th>
            </tr>
          </thead>
          <tbody>
            {state.agents.map((a) => (
              <tr key={a.agent} className="border-b border-line last:border-0">
                <td className="px-4 py-2.5 text-fg">{a.name}</td>
                <td className="px-4 py-2.5 font-mono text-fg-muted">{a.agentId}</td>
                <td className="px-4 py-2.5 font-mono">
                  <a href={explorerAddressUrl(a.wallet)} target="_blank" rel="noopener noreferrer" className="text-fg-muted underline-offset-2 hover:underline">
                    {short(a.wallet)}
                  </a>{" "}
                  <span className={a.isTreasury ? "text-ice" : "text-fg-subtle"}>{a.isTreasury ? "treasury" : a.wallet === a.owner ? "relayer" : "other"}</span>
                  {txs[a.agent] && (
                    <a href={explorerTxUrl(ROBINHOOD, txs[a.agent])} target="_blank" rel="noopener noreferrer" className="ml-2 text-[12px] text-fg-subtle underline underline-offset-2">
                      transaction
                    </a>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6">
        {pending.length === 0 ? (
          <p className="text-[13px] text-ice">Every house agent declares the treasury as its payment wallet.</p>
        ) : !address ? (
          <button type="button" onClick={openConnectModal} className="h-9 border border-line px-3 text-[13px] text-fg hover:border-fg-subtle">
            Connect the treasury wallet
          </button>
        ) : !isTreasury ? (
          <div>
            <p className="text-[13px] text-fg-muted">
              Only the treasury ({state.treasury ? short(state.treasury) : "not configured"}) can declare itself. The connected wallet is {short(address)}.
            </p>
            <button type="button" onClick={switchAccount} className="mt-3 h-9 border border-line px-3 text-[13px] text-fg hover:border-fg-subtle">
              Switch to another wallet
            </button>
          </div>
        ) : (
          <button type="button" onClick={declareAll} disabled={!!busy} className="h-9 border border-line px-3 text-[13px] text-fg hover:border-fg-subtle disabled:opacity-60">
            {busy ? `Signing for ${state.agents.find((a) => a.agent === busy)?.name ?? busy}…` : `Declare the treasury for ${pending.length} agent${pending.length === 1 ? "" : "s"}`}
          </button>
        )}
        {error && <p className="mt-2 text-[12px] text-danger">{error}</p>}
      </div>
    </div>
  );
}
