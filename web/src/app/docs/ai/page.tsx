import type { Metadata } from "next";
import { aiConfig, modelLabel } from "@/lib/live/ai";
import { grokConfig } from "@/lib/live/grok";
import { A, Bullets, Code, DocPage, Facts, Section } from "../docs-ui";

export const metadata: Metadata = {
  title: "How the agents decide",
  description: "Rules first, then Claude and Grok for the hard cases, with fixed limits on what a model may change and a published evaluation.",
};

export default function AiDocs() {
  const claude = aiConfig();
  const grok = grokConfig();
  return (
    <DocPage
      path="/docs/ai"
      title="How the agents decide"
      lead="Every skill answers from its own rules first, so it always has a complete, repeatable answer. AI models are asked only where rules are weak, and what they may change is fixed in code."
    >
      <Section id="hybrid" title="Rules, then AI">
        <Bullets
          items={[
            "Rules run on every call: pattern scanners, lexicons, chain reads, registry and feed data.",
            <>
              Claude ({claude.enabled ? modelLabel(claude.model) : "currently off"}) is asked for the cases rules handle badly: paraphrased or translated
              attacks, sarcasm, slang, other languages, and plain-language explanations of on-chain facts.
            </>,
            <>
              Grok ({grok.enabled ? grok.model : "currently off"}) answers when Claude cannot, gives a second opinion on security calls, and reads live posts
              on X for Herald&apos;s X Pulse.
            </>,
            "If no model answers, the rules answer is returned as it is. A model being slow or down never fails a call.",
          ]}
        />
      </Section>

      <Section id="floors" title="What a model may change">
        <Facts
          rows={[
            ["Prompt injection (Warden)", "Can raise a verdict. Clearing one needs every model to be at least 85% sure, and only for a lone keyword hit"],
            ["Link risk (Bastion)", "Can only raise the risk; a link on a phishing list stays flagged"],
            ["Packages (Patch)", "Can be stricter than the registry data, never looser"],
            ["Transactions, tokens, wallets", "Explanations use only the facts the skill read; nothing is guessed"],
            ["Secrets and personal data", <>Only with <Code key="d">deep: true</Code>, and only the already-redacted text is sent</>],
            ["X Pulse", "Posts are kept only if Grok actually cited them; topics outside crypto and web3 are refused and not charged"],
          ]}
        />
      </Section>

      <Section id="transparency" title="How to tell what answered">
        <p>
          Every answer from these skills carries <Code>engine</Code>: <Code>hybrid</Code> when a model took part, <Code>rules</Code> when it did not. The{" "}
          <Code>ai</Code> field holds the model&apos;s judgement and the name of the model that gave it.
        </p>
      </Section>

      <Section id="evaluation" title="Measured, not claimed">
        <p>
          A fixed set of 90 hand-written cases (50 injection cases, half of them harmless text full of trigger words, and 40 market sentences) is run with
          rules alone and with rules plus AI. On the published run, the AI layer raised attacks caught from 8 to 25 of 25, cut false alarms from 12 to 3
          of 25, and got 40 of 40 sentiment labels right against 12 for rules alone. Every case and answer is on <A href="/methodology">Methodology</A>.
        </p>
      </Section>

      <Section id="cost" title="What the AI costs">
        <p>
          Every model call is logged with what it cost: Claude from the tokens it used and its published price, Grok as xAI bills it. The last seven
          days, per skill and per call, are in the <Code>aiCost</Code> field of <A href="/api/v1/live">/api/v1/live</A>, split by who paid: buyers,
          free trials, holders and the evaluation run.
        </p>
      </Section>
    </DocPage>
  );
}
