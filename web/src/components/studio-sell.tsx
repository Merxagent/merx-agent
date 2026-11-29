"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { useState } from "react";
import { useAccount, useConfig } from "wagmi";
import { signMessage } from "wagmi/actions";
import { listingMessage } from "@/lib/listing-message";
import type { StudioDraft } from "@/lib/studio";
import { stealthMetaAddress } from "@merxagent/sdk";
import { usePrivateKeys } from "./private-sales";

/**
 * Lists a saved Studio agent on the market, hosted by Merx. The connected wallet is the seller: buyers pay it
 * directly, and it signs the listing, so nobody can list an agent to someone else's address.
 */
const stealthMeta = (keys: Parameters<typeof stealthMetaAddress>[0] | null) => (keys ? stealthMetaAddress(keys) : null);

export function StudioSell({ agentId, draft, siteUrl, sample }: { agentId: string; draft: StudioDraft; siteUrl: string; sample: Record<string, string> }) {
  const config = useConfig();
  const { address } = useAccount();
  const { openConnectModal } = useConnectModal();
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");
  const [message, setMessage] = useState("");
  const [listing, setListing] = useState<string | null>(null);
  const [privately, setPrivately] = useState(false);
  const { unlock, metaAddress } = usePrivateKeys();
  const seller = privately ? metaAddress : address;
  const endpoint = address && seller ? `${siteUrl}/api/studio/x402/${agentId}/${seller}` : null;

  async function sell() {
    if (!address) return openConnectModal?.();
    setState("working");
    setMessage("");
    try {
      // Private sales pay a stealth meta-address; the listing is still signed by the wallet, which owns it.
      const meta = privately ? (metaAddress ?? stealthMeta(await unlock())) : null;
      if (privately && !meta) throw new Error("You cancelled the signature. Nothing was listed.");
      const endpoint = `${siteUrl}/api/studio/x402/${agentId}/${meta ?? address}`;
      const issued = new Date().toISOString();
      const fields = { agentName: draft.name, name: draft.name, endpoint, payTo: address, issued };
      const signature = await signMessage(config, { account: address, message: listingMessage(fields) });
      const sampleInput = Object.fromEntries(draft.inputs.map((f) => [f, sample[f]?.trim() || "example"]));
      const res = await fetch("/api/listings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...fields,
          summary: draft.description || `${draft.name}, built in Merx Studio.`,
          category: "Studio",
          sampleInput,
          input: Object.fromEntries(draft.inputs.map((f) => [f, "string"])),
          output: { result: "object", outcome: "done | stopped", steps: "{ step, status }[]" },
          signature,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail ?? body.error ?? "The listing was not accepted.");
      setListing(body.listing?.id ?? body.id ?? null);
      setState("done");
    } catch (e) {
      setState("error");
      setMessage((e as Error).message.includes("User rejected") ? "You cancelled the signature. Nothing was listed." : (e as Error).message);
    }
  }

  return (
    <div className="mt-6 border border-signal/40 bg-signal/[0.04] p-4 sm:p-5">
      <p className="font-display text-[18px] font-semibold tracking-[-0.02em]">Sell it on the market</p>
      <p className="mt-1.5 text-[13px] leading-relaxed text-fg-muted">
        Merx hosts this agent as a paid endpoint. Buyers pay {draft.price} USDG per call; in the same transaction you receive the price minus the
        skills it uses, and Merx receives the skills cost. No server, no code.
      </p>
      <label className="mt-3 flex items-start gap-2 text-[13px] leading-relaxed text-fg-muted">
        <input type="checkbox" checked={privately} onChange={(e) => setPrivately(e.target.checked)} className="mt-1" disabled={state === "working" || state === "done"} />
        <span>
          Shield Payouts: every call pays a fresh one-time address only you can open, so nobody can add up your earnings.{" "}
          <Link href="/private" className="underline underline-offset-2">
            How it works
          </Link>
        </span>
      </label>
      {endpoint && (
        <p className="mt-3 break-all border border-line bg-canvas px-3 py-2 font-mono text-[11px] text-fg-muted">
          POST {endpoint.replace("https://", "")}
        </p>
      )}
      {state === "done" ? (
        <p className="mt-4 text-[13px] text-ice">
          Listed. It is on the market now{listing ? (
            <>
              :{" "}
              <Link href={`/listing/${listing}`} className="underline underline-offset-2">
                open your listing
              </Link>
            </>
          ) : (
            "."
          )}
        </p>
      ) : (
        <button type="button" onClick={sell} disabled={state === "working"} className="btn-shine mt-4 h-10 bg-signal px-4 text-sm font-medium text-signal-ink disabled:opacity-60">
          {state === "working" ? "Waiting for your signature…" : address ? "Sign and list it" : "Connect the wallet that gets paid"}
        </button>
      )}
      {state === "error" && <p className="mt-3 text-[12px] text-danger">{message}</p>}
      <p className="mt-3 text-[11px] leading-relaxed text-fg-subtle">
        You set the price and you are responsible for what the agent does. Signing is free and moves no funds.
      </p>
    </div>
  );
}
