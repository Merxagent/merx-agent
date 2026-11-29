"use client";

import { useState } from "react";
import { useConfig } from "wagmi";
import { signMessage } from "wagmi/actions";
import { cleanComment, MAX_COMMENT, ratingMessage } from "@/lib/rating-message";

const ERRORS: Record<string, string> = {
  no_matching_payment: "That transaction isn't a payment from this wallet for this skill.",
  already_rated: "This call was already rated by another wallet.",
  transaction_not_found: "The transaction isn't visible yet. Try again in a moment.",
};

/** Lets a buyer rate a call they just paid for. The rating is signed by the paying wallet and checked on-chain. */
export function RateCall({ skill, tx, account }: { skill: string; tx: string; account: `0x${string}` }) {
  const config = useConfig();
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState("");
  const [state, setState] = useState<"idle" | "signing" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  async function submit() {
    setState("signing");
    setError("");
    try {
      const clean = cleanComment(comment);
      const signature = await signMessage(config, { account, message: ratingMessage({ skill, tx, score, comment: clean }) });
      const res = await fetch("/api/ratings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ skill, tx, score, comment: clean, signature }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(ERRORS[body.error] ?? `Not accepted: ${body.error ?? res.status}`);
        setState("error");
        return;
      }
      setState("sent");
    } catch (e) {
      const msg = (e as { shortMessage?: string; message?: string }).shortMessage ?? (e as Error).message ?? "";
      setError(/reject|denied|cancel/i.test(msg) ? "Cancelled in your wallet." : "Could not send the rating.");
      setState("error");
    }
  }

  if (state === "sent") return <p className="rounded-lg border border-ok/30 bg-ok/5 px-3 py-2 text-xs text-ok">Thanks. Your rating is published with its payment.</p>;

  return (
    <div className="space-y-2 rounded-lg border border-line bg-surface p-3">
      <p className="text-xs text-fg-muted">Rate this call. Only you can, because only your wallet paid for it.</p>
      <div className="flex items-center gap-1" role="radiogroup" aria-label="Score">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={score === n}
            aria-label={`${n} of 5`}
            onClick={() => setScore(n)}
            className={`text-lg leading-none ${n <= score ? "text-signal" : "text-fg-subtle hover:text-fg-muted"}`}
          >
            ★
          </button>
        ))}
      </div>
      <input
        value={comment}
        onChange={(e) => setComment(e.target.value.slice(0, MAX_COMMENT))}
        placeholder="Optional comment"
        aria-label="Comment"
        className="h-8 w-full rounded-md border border-line bg-canvas px-2 text-xs text-fg focus:border-line-strong focus:outline-none"
      />
      <button
        type="button"
        onClick={submit}
        disabled={score === 0 || state === "signing"}
        className="h-8 w-full rounded-md border border-line-strong text-xs text-fg hover:bg-raised disabled:opacity-50"
      >
        {state === "signing" ? "Confirm in your wallet…" : "Sign and post rating"}
      </button>
      {state === "error" && <p className="text-xs text-amber">{error}</p>}
    </div>
  );
}
