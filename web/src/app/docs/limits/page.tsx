import type { Metadata } from "next";
import { aiConfig } from "@/lib/live/ai";
import { grokConfig } from "@/lib/live/grok";
import { TRIAL_CALLS_PER_DAY, TRIAL_MAX_BLOCKS, TRIAL_MAX_TEXT } from "@/lib/live/trial";
import { MERX_TERMS } from "@/lib/merx-terms";
import { STUDIO_RUNS_PER_DAY } from "@/lib/studio-server";
import { A, Bullets, DocPage, Facts, Section } from "../docs-ui";

export const metadata: Metadata = {
  title: "Limits and guarantees",
  description: "What Merx Agent guarantees on every call, and the daily limits that keep free use and hosted agents sustainable.",
};

export default function LimitsDocs() {
  const claude = aiConfig().limits;
  const grok = grokConfig();
  return (
    <DocPage
      path="/docs/limits"
      title="Limits and guarantees"
      lead="What you can count on with every call, and the limits that keep free and Merx-funded use fair for everyone."
    >
      <Section id="guarantees" title="Guarantees">
        <Bullets
          items={[
            "You are charged only after a result is delivered. Invalid input, a failed run or a refused payment costs nothing.",
            "The price in the catalog, in the 402 quote and on the page is the same number. If they differ, the SDK refuses to pay.",
            "A signed payment can be used once, for the exact amount, to the exact address shown.",
            "The SDK checks every answer against the skill's published output fields and refuses an incomplete one.",
            "Merx never holds funds. Payments go from the buyer's wallet to the seller's.",
          ]}
        />
      </Section>

      <Section id="free" title="Free use">
        <Facts
          rows={[
            ["Free skill calls", `${TRIAL_CALLS_PER_DAY} a day per visitor; text up to ${TRIAL_MAX_TEXT} characters; chain samples up to ${TRIAL_MAX_BLOCKS} blocks`],
            ["Studio test runs", `${STUDIO_RUNS_PER_DAY} a day per visitor`],
            ["Saving Studio agents", "10 a day per visitor"],
            [
              "MERX holders (from launch)",
              `${MERX_TERMS.aiPerStep} extra free AI calls a day per ${(MERX_TERMS.aiStep / 1_000_000).toLocaleString("en-US")}M held, up to ${MERX_TERMS.aiMax}; one wallet signature a day`,
            ],
          ]}
        />
      </Section>

      <Section id="hosted" title="Hosted Studio agents">
        <Facts
          rows={[
            ["Minimum price", "The cost of the skills inside the agent, and at least 0.001 USDG"],
            ["Calls per seller", "500 a day"],
            ["Calls per buyer", "100 a day"],
            ["Paying your own agent", "Refused; test it for free in Studio instead"],
          ]}
        />
      </Section>

      <Section id="ai" title="AI budget">
        <p>
          Claude and Grok calls are funded by Merx and capped per day. When a cap is reached, skills keep answering from their rules until the next UTC day.
          Today&apos;s use is public at <A href="/api/v1/live">/api/v1/live</A>.
        </p>
        <Facts
          head={["", "Paid calls / free calls per day"]}
          rows={[
            ["Claude", `${claude.paid} / ${claude.trial}`],
            ["Grok", `${grok.limits.paid} / ${grok.limits.trial}`],
            ["Live X searches (X Pulse)", `${grok.searchLimits.paid} / ${grok.searchLimits.trial}`],
          ]}
        />
      </Section>

      <Section id="payments" title="Payments">
        <Facts
          rows={[
            ["Smallest payment Merx settles", "0.001 USDG"],
            ["Highest price for a listing", "10 USDG per call"],
            ["Listings per wallet", "10"],
            ["Private-sale withdrawals", "From 0.001 USDG, up to 5 a day per one-time address"],
          ]}
        />
      </Section>
    </DocPage>
  );
}
