"use client";

import { useState } from "react";
import { useAccount, useConfig } from "wagmi";
import { signMessage } from "wagmi/actions";
import { removalMessage } from "@/lib/listing-message";

/** Shown only to the wallet that owns the listing. */
export function RemoveListing({ id, owner }: { id: string; owner: string }) {
  const config = useConfig();
  const { address } = useAccount();
  const [state, setState] = useState<"idle" | "working" | "done" | "error">("idle");
  const [error, setError] = useState("");
  if (!address || address.toLowerCase() !== owner.toLowerCase()) return null;

  async function remove() {
    setState("working");
    try {
      const issued = new Date().toISOString();
      const signature = await signMessage(config, { account: address!, message: removalMessage(id, issued) });
      const res = await fetch("/api/listings", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, issued, signature }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Could not remove the listing");
      setState("done");
    } catch (e) {
      const msg = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? "";
      setError(/reject|denied|cancel/i.test(msg) ? "Cancelled in your wallet." : msg);
      setState("error");
    }
  }

  if (state === "done") return <p className="text-sm text-ok">Removed. It disappears from the marketplace within a minute.</p>;
  return (
    <div className="space-y-2">
      <button type="button" onClick={remove} disabled={state === "working"} className="rounded-lg border border-danger/40 px-3 py-1.5 text-sm text-danger hover:bg-danger/10 disabled:opacity-50">
        {state === "working" ? "Confirm in your wallet…" : "Remove this listing"}
      </button>
      {state === "error" && <p className="text-xs text-amber">{error}</p>}
    </div>
  );
}
