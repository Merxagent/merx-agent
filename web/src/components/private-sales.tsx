"use client";

import {
  checkStealthAddress,
  createPaymentPayload,
  explorerTxUrl,
  parseStealthMetaAddress,
  registryEntryTypedData,
  ROBINHOOD,
  spendingPublicKey,
  stealthKeysFromSignature,
  stealthMetaAddress,
  stealthPrivateKey,
  STEALTH_KEY_MESSAGE,
  type PaymentRequirements,
  type StealthAnnouncement,
  type StealthKeys,
} from "@merxagent/sdk";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useEffect, useState } from "react";
import { formatUnits, getAddress, isAddress, parseAbi, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { useAccount, useConfig } from "wagmi";
import { getPublicClient, signMessage, signTypedData } from "wagmi/actions";
import { explorerAddressUrl } from "@/lib/chain";
import { CopyButton } from "./copy-button";

const BALANCE_ABI = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const MIN_WITHDRAW = BigInt(1_000);

/** `balance` is null when it could not be read, which is shown as such and never as zero. */
type Found = StealthAnnouncement & { at: number; balance: bigint | null; withdrawn?: string; error?: string };

/** Derives the seller's stealth keys from one wallet signature. The keys stay in this tab and are never sent anywhere. */
export function usePrivateKeys() {
  const config = useConfig();
  const { address } = useAccount();
  const [keys, setKeys] = useState<StealthKeys | null>(null);
  const [error, setError] = useState("");
  async function unlock() {
    if (!address) return null;
    setError("");
    try {
      const signature = await signMessage(config, { account: address, message: STEALTH_KEY_MESSAGE });
      const k = stealthKeysFromSignature(signature);
      setKeys(k);
      return k;
    } catch (e) {
      setError((e as Error).message.includes("User rejected") ? "You cancelled the signature." : (e as Error).message);
      return null;
    }
  }
  return { keys, unlock, error, metaAddress: keys ? stealthMetaAddress(keys) : null };
}

export function PrivateSales() {
  const config = useConfig();
  const { address } = useAccount();
  const { openConnectModal } = useConnectModal();
  const { keys, unlock, error, metaAddress } = usePrivateKeys();
  const [found, setFound] = useState<Found[] | null>(null);
  const [busy, setBusy] = useState<"" | "scan" | "withdraw">("");
  const [note, setNote] = useState("");
  const [destination, setDestination] = useState("");
  const [understood, setUnderstood] = useState(false);

  async function scan(k: StealthKeys) {
    setBusy("scan");
    setNote("");
    try {
      const res = await fetch("/api/private/announcements", { cache: "no-store" });
      const { items } = (await res.json()) as { items: (StealthAnnouncement & { at: number })[] };
      const spendPub = spendingPublicKey(k);
      const mine = items.filter((a) => checkStealthAddress(a, k.viewingKey, spendPub));
      // Read from the chain directly. If the browser cannot, fetch the balances of every private-sale address from
      // Merx and pick ours out here: the request names none of them, so Merx cannot tell which ones are this seller's.
      const client = getPublicClient(config, { chainId: ROBINHOOD.chain.id });
      const balances: (bigint | null)[] = await Promise.all(
        mine.map((a) => client!.readContract({ address: ROBINHOOD.usdg.address, abi: BALANCE_ABI, functionName: "balanceOf", args: [a.stealthAddress] }).catch(() => null)),
      );
      if (balances.some((b) => b === null)) {
        const res = await fetch("/api/private/balances").catch(() => null);
        const fromServer = ((await res?.json().catch(() => null)) as { balances?: Record<string, string | null> } | null)?.balances ?? {};
        mine.forEach((a, i) => {
          const v = fromServer[a.stealthAddress];
          if (balances[i] === null && typeof v === "string") balances[i] = BigInt(v);
        });
      }
      setFound(mine.map((a, i) => ({ ...a, balance: balances[i] })).sort((a, b) => b.at - a.at));
    } catch {
      setNote("Could not load your sales. Try again in a moment.");
    } finally {
      setBusy("");
    }
  }

  async function start() {
    if (!address) return openConnectModal?.();
    const k = keys ?? (await unlock());
    if (k) await scan(k);
  }

  async function withdrawAll() {
    if (!keys || !found) return;
    const to = (destination.trim() || address || "") as Address;
    if (!isAddress(to)) return setNote("Enter a valid 0x address to withdraw to.");
    setBusy("withdraw");
    setNote("");
    const next = [...found];
    for (const [i, item] of next.entries()) {
      if (item.balance === null || item.balance < MIN_WITHDRAW || item.withdrawn) continue;
      try {
        const account = privateKeyToAccount(stealthPrivateKey(item, keys));
        const requirements: PaymentRequirements = {
          scheme: "exact",
          network: ROBINHOOD.caip2,
          amount: item.balance.toString(),
          asset: ROBINHOOD.usdg.address,
          payTo: getAddress(to),
          maxTimeoutSeconds: 600,
          extra: { assetTransferMethod: "eip3009", name: ROBINHOOD.usdg.name, version: ROBINHOOD.usdg.version },
        };
        const payload = await createPaymentPayload(account, requirements);
        const res = await fetch("/api/private/withdraw", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ payload }) });
        const body = await res.json().catch(() => ({}));
        next[i] = res.ok && body.success ? { ...item, balance: BigInt(0), withdrawn: body.transaction } : { ...item, error: body.detail ?? body.errorReason ?? body.error ?? "Withdrawal failed" };
      } catch (e) {
        next[i] = { ...item, error: (e as Error).message };
      }
      setFound([...next]);
    }
    setBusy("");
  }

  const total = found?.reduce((n, f) => n + (f.balance ?? BigInt(0)), BigInt(0)) ?? BigInt(0);
  const unreadable = found?.filter((f) => f.balance === null && !f.withdrawn).length ?? 0;
  const usdg = (v: bigint) => Number(formatUnits(v, ROBINHOOD.usdg.decimals)).toLocaleString("en-US", { maximumFractionDigits: 6 });

  return (
    <div className="grid gap-6">
      <section className="border border-line bg-surface p-5 sm:p-6">
        <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em]">Your private sales</h2>
        <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-fg-muted">
          Sign once with your wallet to unlock your private keys. They are worked out in this tab from the signature and never leave it, so
          the same wallet always gets the same keys. Signing is free and moves no funds.
        </p>
        <button type="button" onClick={start} disabled={!!busy} className="btn-shine mt-4 h-10 bg-signal px-4 text-sm font-medium text-signal-ink disabled:opacity-60">
          {!address ? "Connect your wallet" : busy === "scan" ? "Looking for your sales…" : keys ? "Refresh" : "Sign to unlock"}
        </button>
        {error && <p className="mt-3 text-[12px] text-danger">{error}</p>}
        {metaAddress && (
          <div className="mt-5">
            <p className="text-[12px] text-fg-subtle">Your private receiving address (stealth meta-address). Share it instead of your wallet:</p>
            <div className="mt-1.5 flex items-start gap-2">
              <code className="min-w-0 flex-1 break-all border border-line bg-canvas px-3 py-2 font-mono text-[11px] text-fg-muted">{metaAddress}</code>
              <CopyButton text={metaAddress} />
            </div>
            {address && <RegistryEntry address={address} metaAddress={metaAddress} />}
          </div>
        )}
      </section>

      {found && (
        <section className="border border-line bg-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="font-display text-[20px] font-semibold tracking-[-0.02em]">
              {found.length} {found.length === 1 ? "sale" : "sales"} · {usdg(total)} USDG to withdraw
            </h2>
          </div>
          {unreadable > 0 && (
            <p className="mt-2 text-[13px] text-amber">
              {unreadable} {unreadable === 1 ? "balance" : "balances"} could not be read from the chain right now. Your funds are not affected; refresh in a moment.
            </p>
          )}
          {found.length === 0 ? (
            <p className="mt-3 text-[14px] text-fg-muted">No private sales yet. Turn on private sales when you list a Studio agent, and they will show up here.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line border border-line">
              {found.map((f) => (
                <li key={f.stealthAddress} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-[13px]">
                  <a href={explorerAddressUrl(f.stealthAddress)} target="_blank" rel="noopener noreferrer" className="font-mono text-fg-muted hover:underline">
                    {f.stealthAddress.slice(0, 8)}…{f.stealthAddress.slice(-6)}
                  </a>
                  <span className="text-fg-subtle">{new Date(f.at).toISOString().slice(0, 10)}</span>
                  <span className="tabular-nums text-fg">
                    {f.withdrawn ? (
                      <a href={explorerTxUrl(ROBINHOOD, f.withdrawn)} target="_blank" rel="noopener noreferrer" className="text-ice hover:underline">
                        withdrawn
                      </a>
                    ) : f.balance === null ? (
                      <span className="text-amber">balance unavailable</span>
                    ) : (
                      `${usdg(f.balance)} USDG`
                    )}
                  </span>
                  {f.error && <span className="w-full text-[12px] text-danger">{f.error}</span>}
                </li>
              ))}
            </ul>
          )}
          {total >= MIN_WITHDRAW && (
            <div className="mt-5 grid gap-3">
              <label className="grid gap-1.5 text-[12px] text-fg-subtle">
                Withdraw to (your wallet if left empty; an exchange deposit address also works)
                <input value={destination} onChange={(e) => setDestination(e.target.value)} placeholder={address ?? "0x…"} className="h-10 border border-line bg-canvas px-3 font-mono text-[12px] text-fg" />
              </label>
              <label className="flex items-start gap-2 text-[12px] leading-relaxed text-fg-muted">
                <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} className="mt-0.5" />
                I understand that moving every sale to one address shows publicly that they belong together. Merx pays the gas.
              </label>
              <button type="button" onClick={withdrawAll} disabled={!understood || !!busy} className="h-10 w-fit bg-signal px-4 text-sm font-medium text-signal-ink disabled:opacity-50">
                {busy === "withdraw" ? "Withdrawing…" : `Withdraw ${usdg(total)} USDG`}
              </button>
            </div>
          )}
        </section>
      )}
      {note && <p className="text-[13px] text-danger">{note}</p>}
    </div>
  );
}

type RegistryState = { status: "loading" | "none" | "published" | "different" | "unavailable"; nonce?: string };

/**
 * Publishes the meta-address in the standard ERC-6538 registry, so any wallet or app that supports it can pay this
 * seller privately by looking up their wallet. The wallet signs the registry's entry; the Merx relayer pays the gas.
 */
function RegistryEntry({ address, metaAddress }: { address: Address; metaAddress: string }) {
  const config = useConfig();
  const [state, setState] = useState<RegistryState>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ tx?: string; error?: string }>({});

  useEffect(() => {
    let live = true;
    fetch(`/api/private/registry?address=${address}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { metaAddress: string | null; nonce: string } | null) => {
        if (!live) return;
        if (!b) return setState({ status: "unavailable" });
        setState({ status: !b.metaAddress ? "none" : b.metaAddress === metaAddress.toLowerCase() ? "published" : "different", nonce: b.nonce });
      })
      .catch(() => live && setState({ status: "unavailable" }));
    return () => {
      live = false;
    };
  }, [address, metaAddress]);

  async function publish() {
    const meta = parseStealthMetaAddress(metaAddress);
    if (!meta || state.nonce === undefined) return;
    setBusy(true);
    setResult({});
    try {
      const typed = registryEntryTypedData(meta, BigInt(state.nonce), ROBINHOOD.chain.id);
      const signature = await signTypedData(config, { account: address, ...typed });
      const res = await fetch("/api/private/registry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ registrant: address, metaAddress, signature }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail ?? body.error ?? "The registry did not accept the update.");
      setResult({ tx: body.transaction ?? undefined });
      setState((s) => ({ ...s, status: "published" }));
    } catch (e) {
      const message = (e as Error).message;
      setResult({ error: message.includes("User rejected") ? "You cancelled the signature. Nothing was changed." : message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-line pt-4">
      <p className="text-[13px] text-fg">On-chain registry (ERC-6538)</p>
      <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-fg-muted">
        Publish this address in the standard registry so any wallet or app that supports it can pay you privately from your wallet address alone.
        It shows publicly that this wallet has a private receiving address. It does not reveal any of your sales. Merx pays the gas.
      </p>
      {state.status === "published" ? (
        <p className="mt-2 text-[12px] text-ice">
          Published.{" "}
          {result.tx && (
            <a href={explorerTxUrl(ROBINHOOD, result.tx)} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
              View transaction
            </a>
          )}
        </p>
      ) : state.status === "loading" ? (
        <p className="mt-2 text-[12px] text-fg-subtle">Checking the registry…</p>
      ) : state.status === "unavailable" ? (
        <p className="mt-2 text-[12px] text-amber">The registry could not be read right now. Try again in a moment.</p>
      ) : (
        <button type="button" onClick={publish} disabled={busy} className="mt-3 h-9 border border-line px-3 text-[13px] text-fg hover:border-fg-subtle disabled:opacity-60">
          {busy ? "Publishing…" : state.status === "different" ? "Replace the address in the registry" : "Publish to the registry"}
        </button>
      )}
      {result.error && <p className="mt-2 text-[12px] text-danger">{result.error}</p>}
    </div>
  );
}
