"use client";

import {
  createPaymentPayload,
  encodeHeader,
  explorerTxUrl,
  HEADER_PAYMENT_REQUIRED,
  HEADER_PAYMENT_RESPONSE,
  HEADER_PAYMENT_SIGNATURE,
  isCounterfactualSignature,
  PolicyGuard,
  ROBINHOOD,
  tryDecodeHeader,
  type PaymentRequired,
  type SettleResponse,
  type TypedDataSigner,
} from "@merxagent/sdk";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { erc20Abi, formatUnits, getAddress } from "viem";
import { useAccount, useConfig } from "wagmi";
import { getAccount, readContract, signMessage, signTypedData, switchChain } from "wagmi/actions";
import { skillByKey } from "@/lib/data";
import { holderPassMessage, utcDay } from "@/lib/merx-terms";
import { CONTRACT_ADDRESS, TOKEN_SYMBOL } from "@/lib/site";
import { formatAmount, shortHex } from "@/lib/format";
import { saveReceipt } from "@/lib/receipts";
import { RateCall } from "./rate-call";

type Line = { text: string; tone?: "muted" | "amber" | "ok" | "eth" | "danger"; href?: string };
type Phase = "idle" | "running" | "done" | "blocked" | "invalid";


const toneClass: Record<NonNullable<Line["tone"]>, string> = {
  muted: "tok-muted",
  amber: "tok-amber",
  ok: "tok-ok",
  eth: "tok-eth",
  danger: "tok-danger",
};

export function Playground({ skillKey, liveEnabled = false }: { skillKey: string; liveEnabled?: boolean }) {
  const skill = skillByKey[skillKey];
  const [input, setInput] = useState(() => JSON.stringify(skill.example.input, null, 2));
  const [cap, setCap] = useState(() => String(skill.price.token === "ETH" ? 0.005 : Math.max(0.05, skill.price.amount)));
  const [confirmReal, setConfirmReal] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const runId = useRef(0);
  const config = useConfig();
  const { isConnected, address } = useAccount();
  const { openConnectModal } = useConnectModal();
  const [freeLeft, setFreeLeft] = useState<number | null>(null);
  const [holderLeft, setHolderLeft] = useState<number | null>(null);
  const [paid, setPaid] = useState<{ tx: string; account: `0x${string}` } | null>(null);

  useEffect(() => {
    const ref = runId;
    return () => {
      ref.current++;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/trial/${skillKey}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => !cancelled && b && typeof b.remaining === "number" && setFreeLeft(b.remaining))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [skillKey]);

  /** A holder pass for today: one signature a day, kept in this browser, proving which wallet holds MERX. */
  async function holderPass(): Promise<string | null> {
    if (!address) return null;
    const day = utcDay();
    const stored = `merx-holder-pass:${address}:${day}`;
    const saved = localStorage.getItem(stored);
    if (saved) return saved;
    const signature = await signMessage(config, { account: address, message: holderPassMessage(getAddress(address), day) });
    const pass = btoa(JSON.stringify({ address, day, signature }));
    localStorage.setItem(stored, pass);
    return pass;
  }

  async function runFree(asHolder = false) {
    const id = ++runId.current;
    setPaid(null);
    const push = (l: Line) => id === runId.current && setLines((prev) => [...prev, l]);
    setLines([]);
    setPhase("running");
    const parsed = parseInput();
    if (!parsed) return;
    let pass: string | null = null;
    if (asHolder) {
      try {
        pass = await holderPass();
      } catch {
        push({ text: "✗ You cancelled the holder pass signature. Nothing was used.", tone: "danger" });
        if (id === runId.current) setPhase("blocked");
        return;
      }
    }
    push({ text: `→ POST /api/trial/${skillKey}  (${pass ? "holder call" : "free call"}, no payment)`, tone: "eth" });
    try {
      const res = await fetch(`/api/trial/${skillKey}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(pass ? { "x-merx-holder-pass": pass } : {}) },
        body: JSON.stringify(parsed),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        push({ text: `← ${res.status} ${body.error ?? ""}`.trim(), tone: "danger" });
        if (body.detail) push({ text: `  ${body.detail}`, tone: "muted" });
        if (res.status === 429) setFreeLeft(0);
        if (id === runId.current) setPhase(res.status === 400 ? "invalid" : "blocked");
        return;
      }
      const holderLeftNow = res.headers.get("x-holder-remaining");
      if (holderLeftNow !== null) {
        setHolderLeft(Number(holderLeftNow));
        push({ text: `← 200 OK  (holder call · ${holderLeftNow} holder calls left today)`, tone: "ok" });
      } else {
        const left = Number(res.headers.get("x-trial-remaining"));
        if (Number.isFinite(left)) setFreeLeft(left);
        if (pass) setHolderLeft(0);
        push({ text: `← 200 OK  (free call · ${Number.isFinite(left) ? left : "?"} left today)`, tone: "ok" });
      }
      for (const l of JSON.stringify(body, null, 2).split("\n")) push({ text: `  ${l}` });
      push({ text: "  No payment was made. Paid calls have no size limit and come with a receipt.", tone: "muted" });
      if (id === runId.current) setPhase("done");
    } catch {
      push({ text: "✗ Network error. Nothing was charged.", tone: "danger" });
      if (id === runId.current) setPhase("blocked");
    }
  }

  const endpoint = `/api/x402/${skillKey}`;
  const price = formatAmount(skill.price.amount, skill.price.token);

  function parseInput(): Record<string, unknown> | null {
    try {
      const parsed = JSON.parse(input);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("Input must be a JSON object");
      return parsed;
    } catch (e) {
      setLines([{ text: `✗ Invalid JSON: ${(e as Error).message}`, tone: "danger" }]);
      setPhase("invalid");
      return null;
    }
  }

  async function runReal() {
    const id = ++runId.current;
    setPaid(null);
    const push = (l: Line) => id === runId.current && setLines((prev) => [...prev, l]);
    const stop = (p: Phase) => id === runId.current && setPhase(p);
    setLines([]);
    setPhase("running");
    const parsed = parseInput();
    if (!parsed) return;

    const account = getAccount(config);
    if (account.status !== "connected" || !account.address) {
      push({ text: "✗ Connect a wallet first. Nothing was signed.", tone: "danger" });
      openConnectModal?.();
      return stop("idle");
    }
    const address = account.address;
    try {
      push({ text: `✓ Wallet ${shortHex(address)}${account.connector?.name ? ` (${account.connector.name})` : ""}`, tone: "ok" });
      if (account.chainId !== ROBINHOOD.chainId) {
        push({ text: "… approve the switch to mainnet (chain 4663) in your wallet", tone: "muted" });
        await switchChain(config, { chainId: ROBINHOOD.chainId });
      }
      push({ text: "✓ Network: chain 4663", tone: "ok" });

      push({ text: `→ POST ${endpoint}`, tone: "eth" });
      const first = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(parsed) });
      if (first.status !== 402) {
        const body = await first.json().catch(() => ({}));
        push({ text: `← ${first.status} ${body.error ?? ""}`.trim(), tone: "danger" });
        if (body.detail) push({ text: `  ${body.detail}`, tone: "muted" });
        return stop(first.status === 400 ? "invalid" : "blocked");
      }
      const required = tryDecodeHeader<PaymentRequired>(first.headers.get(HEADER_PAYMENT_REQUIRED));
      if (!required || !Array.isArray(required.accepts)) {
        push({ text: "✗ The seller sent a malformed 402 response", tone: "danger" });
        return stop("blocked");
      }
      const option = required.accepts.find((a) => a.network === ROBINHOOD.caip2 && a.asset.toLowerCase() === ROBINHOOD.usdg.address.toLowerCase());
      if (!option) {
        push({ text: "✗ Seller did not offer a USDG payment on chain 4663", tone: "danger" });
        return stop("blocked");
      }
      const amount = BigInt(option.amount);
      const shown = `${formatUnits(amount, ROBINHOOD.usdg.decimals)} USDG`;
      push({ text: "← 402 Payment Required", tone: "amber" });
      push({ text: `  amount=${shown}  payTo=${shortHex(option.payTo)}  network=${option.network}`, tone: "muted" });

      const policy = new PolicyGuard({ maxPerCall: cap }).check({ amount });
      if (!policy.ok) {
        push({ text: `✗ Blocked by spending policy: ${policy.reason}`, tone: "danger" });
        push({ text: "  Nothing was signed. No funds moved.", tone: "muted" });
        return stop("blocked");
      }
      const balance = await readContract(config, {
        address: ROBINHOOD.usdg.address,
        abi: erc20Abi,
        functionName: "balanceOf",
        args: [address],
        chainId: ROBINHOOD.chainId,
      });
      if (balance < amount) {
        push({ text: `✗ USDG balance ${formatUnits(balance, 6)} is below ${shown}`, tone: "danger" });
        push({ text: "  Nothing was signed. No funds moved.", tone: "muted" });
        return stop("blocked");
      }
      push({ text: `✓ Policy and balance checks passed (${formatUnits(balance, 6)} USDG available)`, tone: "ok" });
      // Say exactly what the wallet will show, before it opens, so the buyer can match it field by field. Some wallets
      // (MetaMask with Blockaid) flag every gasless USDG transfer signature, because scams use the same type.
      const minutes = Math.max(1, Math.round((option.maxTimeoutSeconds ?? 300) / 60));
      push({ text: "… your wallet will ask you to sign ONE USDG transfer (TransferWithAuthorization):", tone: "muted" });
      push({ text: `    to     ${option.payTo}`, tone: "muted" });
      push({ text: `    value  ${option.amount}  (= ${shown}; USDG has 6 decimals)`, tone: "muted" });
      push({ text: `    valid  about ${minutes} min, usable once, no gas`, tone: "muted" });
      push({ text: "  If your wallet labels this high-risk: it flags this signature type in general. Confirm only if 'to' and 'value' match above.", tone: "amber" });

      const signer: TypedDataSigner = { address, signTypedData: (args) => signTypedData(config, { account: address, ...args }) };
      const payload = await createPaymentPayload(signer, option, { resource: required.resource });
      // Contract wallets (EIP-1271) can pay once they exist on Robinhood Chain. One that is not deployed there yet signs
      // with ERC-6492, which USDG cannot check, so the payment would only fail.
      if (isCounterfactualSignature(payload.payload.signature)) {
        push({ text: "✗ This smart wallet is not deployed on Robinhood Chain yet, so USDG cannot check its signature.", tone: "danger" });
        push({ text: "  Deploy it on Robinhood Chain first, or pay from a standard wallet. The signature was not sent. No funds moved.", tone: "muted" });
        return stop("blocked");
      }
      push({ text: `→ POST ${endpoint}`, tone: "eth" });
      push({ text: `  PAYMENT-SIGNATURE  ${payload.payload.signature.slice(0, 34)}…`, tone: "muted" });
      const second = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", [HEADER_PAYMENT_SIGNATURE]: encodeHeader(payload) },
        body: JSON.stringify(parsed),
      });
      const receipt = tryDecodeHeader<SettleResponse>(second.headers.get(HEADER_PAYMENT_RESPONSE));
      const text = await second.text();
      if (!second.ok) {
        push({ text: `← ${second.status} ${receipt?.errorReason ?? ""}`.trim(), tone: "danger" });
        push({ text: receipt?.success ? "  Payment settled but the call failed. Keep the transaction hash." : "  Payment was not settled. No funds moved.", tone: "muted" });
        return stop("blocked");
      }
      push({ text: "← 200 OK", tone: "ok" });
      let pretty = text;
      try {
        pretty = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // Leave the raw text as is.
      }
      for (const l of pretty.split("\n")) push({ text: `  ${l}` });
      if (receipt?.success && receipt.transaction) {
        push({ text: `  PAYMENT-RESPONSE  settled · tx ${shortHex(receipt.transaction, 8, 6)} ↗`, tone: "ok", href: explorerTxUrl(ROBINHOOD, receipt.transaction) });
        saveReceipt({ skill: skillKey, amount: formatUnits(amount, ROBINHOOD.usdg.decimals), transaction: receipt.transaction, payer: address, at: Date.now() });
        if (id === runId.current) setPaid({ tx: receipt.transaction, account: address });
      }
      stop("done");
    } catch (e) {
      const message = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? "Unknown error";
      push({ text: `✗ ${/reject|denied|cancel/i.test(message) ? "Cancelled in the wallet. Nothing was signed." : message}`, tone: "danger" });
      stop("blocked");
    }
  }

  const realDisabled = phase === "running" || !liveEnabled || !confirmReal;

  return (
    <div className="rounded-xl border border-line bg-canvas">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <p className="flex items-center gap-2 text-sm font-medium">
          <svg viewBox="0 0 16 16" className="size-4 text-signal" fill="currentColor" aria-hidden="true">
            <path d="M4.5 3.2v9.6a.6.6 0 0 0 .9.5l7.6-4.8a.6.6 0 0 0 0-1L5.4 2.7a.6.6 0 0 0-.9.5z" />
          </svg>
          Try it
        </p>
        <span className="rounded-full border border-ok/30 bg-ok/5 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ok">
          real payment · USDG
        </span>
      </div>
      <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-3">
          <label className="block">
            <span className="eyebrow">Input (JSON)</span>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              spellCheck={false}
              rows={Math.min(10, input.split("\n").length + 1)}
              className="mt-1.5 w-full resize-y rounded-lg border border-line bg-surface p-3 font-mono text-[12px] leading-relaxed text-fg focus:border-line-strong focus:outline-none"
            />
          </label>
          <label className="block">
            <span className="eyebrow">Per-call cap ({skill.price.token})</span>
            <input
              value={cap}
              onChange={(e) => setCap(e.target.value)}
              inputMode="decimal"
              className="mt-1.5 h-9 w-full rounded-lg border border-line bg-surface px-3 font-mono text-[13px] text-fg focus:border-line-strong focus:outline-none"
            />
            <span className="mt-1 block text-xs text-fg-subtle">Set it below {price} to watch the policy block the payment.</span>
          </label>

          <>
              <button
                type="button"
                onClick={() => runFree()}
                disabled={phase === "running" || freeLeft === 0}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-line-strong text-sm text-fg transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
              >
                {freeLeft === 0 ? "Free calls used for today" : `Try free${freeLeft === null ? "" : ` · ${freeLeft} left today`}`}
              </button>
              {CONTRACT_ADDRESS && (
                <button
                  type="button"
                  onClick={() => (isConnected ? runFree(true) : openConnectModal?.())}
                  disabled={phase === "running" || holderLeft === 0}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-signal/50 text-sm text-signal transition-colors hover:bg-signal/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {!isConnected
                    ? `Connect to use $${TOKEN_SYMBOL} holder calls`
                    : holderLeft === 0
                      ? "Holder calls used for today"
                      : `Use a $${TOKEN_SYMBOL} holder call${holderLeft === null ? "" : ` · ${holderLeft} left`}`}
                </button>
              )}
              <p className="text-[11px] leading-relaxed text-fg-subtle">Free calls take small inputs and need no wallet. Paid calls below have no limit.</p>
              {!liveEnabled && (
                <p className="rounded-lg border border-amber/30 bg-amber/5 px-3 py-2 text-xs text-amber">
                  Payments are temporarily unavailable, so this skill can&apos;t be called right now. Nothing will be charged.
                </p>
              )}
              <label className="flex items-start gap-2 text-xs leading-relaxed text-fg-muted">
                <input type="checkbox" checked={confirmReal} onChange={(e) => setConfirmReal(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-signal" />
                <span>
                  I understand this is a real {price} payment in USDG on mainnet (chain 4663), signed by my wallet, and that payments are final.
                </span>
              </label>
              <p className="border-l-2 border-amber/60 pl-3 text-[11px] leading-relaxed text-fg-muted">
                Your wallet will ask you to sign a <span className="font-mono text-fg">TransferWithAuthorization</span>: one gasless USDG transfer of
                exactly {price}, usable once. Some wallets, such as MetaMask, label every signature of this type as high-risk because scams use it
                too. Before you confirm, check that the amount and the receiving address match what this panel shows.
              </p>
              {isConnected ? (
                <button
                  type="button"
                  onClick={runReal}
                  disabled={realDisabled}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-signal text-sm font-medium text-signal-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {phase === "running" ? "Waiting…" : `Pay ${price} and run`}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openConnectModal?.()}
                  disabled={!liveEnabled}
                  className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-signal text-sm font-medium text-signal-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Connect wallet to pay
                </button>
              )}
              {paid && <RateCall key={paid.tx} skill={skillKey} tx={paid.tx} account={paid.account} />}
            </>
        </div>
        <div className="code-panel min-h-56 overflow-x-auto rounded-lg border p-3 font-mono text-[12px] leading-[1.7]" aria-live="polite">
          {lines.length === 0 ? (
            <p className="tok-muted">
              Try it free first, or connect your wallet, confirm and pay. A paid call shows the 402 quote, the policy and balance checks, your
              signature, the result and the settlement transaction.
            </p>
          ) : (
            lines.map((l, i) =>
              l.href ? (
                <a key={i} href={l.href} target="_blank" rel="noopener noreferrer" className={`animate-step-in block whitespace-pre underline ${l.tone ? toneClass[l.tone] : ""}`}>
                  {l.text}
                </a>
              ) : (
                <div key={i} className={`animate-step-in whitespace-pre ${l.tone ? toneClass[l.tone] : ""}`}>
                  {l.text}
                </div>
              ),
            )
          )}
        </div>
      </div>
      <p className="border-t border-line px-4 py-2.5 text-[11px] leading-relaxed text-fg-subtle">
        Payments are signed by your wallet and settle on-chain. You are responsible for every payment you sign.{" "}
        <Link href="/terms" className="underline hover:text-fg">
          Terms
        </Link>
      </p>
    </div>
  );
}
