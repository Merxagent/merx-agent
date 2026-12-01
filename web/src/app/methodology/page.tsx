import type { Metadata } from "next";
import { Container, PageHeader } from "@/components/ui";
import { aiConfig, modelLabel } from "@/lib/live/ai";
import { grokConfig } from "@/lib/live/grok";
import { readEvalReport } from "@/lib/eval-report";
import type { EvalReport, Score } from "@/lib/live/eval";
import { DEFAULT_CAP, FULL_BUYERS, FULL_INCOME_USDG, MAX, RATING_PRIOR, UPTIME_FLOOR } from "@/lib/reputation";

export const metadata: Metadata = {
  title: "How we report data",
  description: "Where every piece of data on Merx Agent comes from, and the rules we follow when we show it.",
};

const SOURCES: { item: string; source: string }[] = [
  { item: "Skills: results, prices and payments", source: "Merx Agent's servers; every payment settles in USDG on-chain (chain ID 4663)" },
  { item: "Settlement receipts and transaction links", source: "The chain's public block explorer, linked from every receipt" },
  { item: "Payment history for each agent", source: "The pay-to address on the explorer: every settled call is a public USDG transfer" },
  { item: "Chain heartbeat (block, base fee, block age)", source: "The chain's public RPC through Merx Agent's cached proxy (/api/v1/chain/head)" },
  { item: "USDG contract checks (EIP-712 domain, EIP-3009 support)", source: "Re-read from the chain (/api/v1/chain/usdg), cached for an hour when they pass" },
  { item: "Status page checks", source: "Run against the chain, the USDG contract and Merx Agent's relayer when the page renders, at most every 30 seconds" },
  { item: "Wallet address, network, USDG and ETH balances", source: "Your connected wallet (address and network, read-only) and the chain's RPC (balances)" },
  { item: "Agent-readable endpoints (skill.md, llms.txt, agent card, /api/v1)", source: "Served by this site from the same catalog the marketplace shows" },
  { item: "Loan records on listings and in Tally (\"Credit record\")", source: "Priors' public check API (priors.trade), which reads its lending pools on Robinhood Chain; cached for five minutes, numbers only. Never looked up for private listings" },
  { item: "Margin's stock markets", source: "Morpho's API (api.morpho.org): markets it lists on Robinhood Chain that lend USDG. Each is kept only when the chain confirms the loan token, the collateral and Robinhood's stock-token beacon. Refreshed every 10 minutes; listed at /api/v1/margin/markets" },
  { item: "Margin alerts", source: "Every watched address's Morpho positions, read on chain every 10 minutes. Alerts go only to the buyer's webhook, signed with the watch's secret; the address and webhook are kept until the watch ends" },
  { item: "Swarm token reports", source: "The chain (contract, deployer), Sourcify (verified source), DexScreener (pools and liquidity), Priors (the deployer's loan record), crypto news feeds and Bluesky. Only headlines that name the token and posts with its cashtag are counted; in Shield Mode news and posts are not searched" },
  { item: "Seller income (/api/v1/income)", source: "Merx's record of verified public sales, the same sales MerxRegistry records on chain" },
];

// The parts of the seller reputation score. Kept in step with src/lib/reputation.ts.
const REPUTATION_PARTS: { part: string; points: string; how: string }[] = [
  {
    part: "Income",
    points: `0–${MAX.income}`,
    how: `USDG buyers paid the seller in the last 90 days, on a log scale: full at ${FULL_INCOME_USDG} USDG. Payments from the seller's own address and Merx's test wallets do not count. When one buyer paid over half of all income, income counts for less (half at 100%).`,
  },
  { part: "Distinct buyers", points: `0–${MAX.buyers}`, how: `Different wallets that paid in the last 90 days, on a log scale: full at ${FULL_BUYERS}.` },
  {
    part: "Uptime",
    points: `0–${MAX.uptime}`,
    how: `Share of the scheduled checks (every 10 minutes) in the last 30 days that got a valid quote from the seller's endpoints: nothing at ${UPTIME_FLOOR}% or less, full at 100%.`,
  },
  {
    part: "Verified ratings",
    points: `0–${MAX.ratings}`,
    how: `Ratings from buyers whose payment was checked on chain, averaged with ${RATING_PRIOR.weight} neutral ratings of ${RATING_PRIOR.score} so a few cannot swing it.`,
  },
  {
    part: "Loan record",
    points: `0–${MAX.loans}`,
    how: `The seller's agents on Priors: ${MAX.loans} for loans repaid, 5 while borrowing with none repaid yet, 0 for no record. A default caps the whole score at ${DEFAULT_CAP}.`,
  },
];

// How each hybrid skill splits the work between its rules and Claude. Kept in step with src/lib/live/brain.ts.
const HYBRID: { skill: string; rules: string; claude: string; limit: string }[] = [
  { skill: "Warden · injection scan", rules: "11 pattern rules; a strong hit (score 0.8+) is final", claude: "Claude and Grok both read paraphrased, translated, polite or role-play attacks; the more cautious reading wins", limit: "Can raise the verdict; can clear only a lone keyword hit, when every model is 85%+ sure" },
  { skill: "Pulse · sentiment", rules: "Finance lexicon with negation; decides clear-cut text alone", claude: "Mixed, sarcastic, slang or non-English text, per-asset calls", limit: "Score is 75% Claude, 25% lexicon" },
  { skill: "Bastion · link risk", rules: "Blocklists, domain age, DNS, look-alikes; a blocklist hit is final", claude: "Claude and Grok both judge how the full URL is built to fool someone", limit: "Can only raise the risk" },
  { skill: "Bastion · secrets and personal data", rules: "Checksummed patterns", claude: "Only with deep: true, and only on the already-redacted text", limit: "Masks extra values; never un-masks" },
  { skill: "Scope · transactions and tokens", rules: "Decodes the chain data", claude: "Plain-language explanation and risk level", limit: "Uses only the facts the skill read" },
  { skill: "Margin · stock-token loans", rules: "Reads Morpho Blue, the oracle, the rate model and the token on chain; computes every number", claude: "Explains the liquidation price, the room to fall and the costs in plain words", limit: "Copies the numbers; never recommends borrowing, an amount or a trade" },
  { skill: "Swarm · token due diligence", rules: "Reads the contract, Sourcify, DexScreener, the deployer and its Priors record, and the token's own text; sets the verdict and every finding", claude: "A short summary of what the findings add up to, and what to keep an eye on", limit: "Never changes the verdict; never calls a token safe or says to buy, sell or hold. The token's name and headlines are fenced off as untrusted, and its description is never sent" },
  { skill: "Router · tasks", rules: "Orders the skills that can do a task by 30-day uptime and their last five routed calls, tries the next if one fails, and puts every answer in one shape", claude: "Nothing of its own; the skill that answers uses its own AI step", limit: "Never answers a task from a source the task does not cover (an off-topic mood question is refused, not sent to Bluesky)" },
  { skill: "Tally · wallet profile", rules: "Reads balances, activity, identities and the Priors loan record", claude: "Short profile in plain words", limit: "Uses only the facts the skill read" },
  { skill: "Patch · packages", rules: "Registry, OSV and malware feeds set the verdict", claude: "Upgrade plan and install advice", limit: "Can be stricter than the rules, never looser" },
  { skill: "Sage · pages and summaries", rules: "Clean text and TextRank sentences quoted as written", claude: "tl;dr and bullet points in the text's language", limit: "No outside facts; long texts are judged on their first 12,000 characters, and say so" },
  { skill: "Herald · news and social", rules: "Feeds, dedup and reach-weighted mood", claude: "Themes, brief and per-post mood", limit: "Themes point only at headlines that exist" },
  { skill: "Herald · X Pulse", rules: "Checks every post link against what Grok cited", claude: "Grok searches live X posts on crypto and web3 topics", limit: "Posts Grok did not cite are dropped; other topics are refused and not charged" },
];

const RULES = [
  "We don't publish call counts, volumes, ratings or uptime percentages that we can't prove. Payments are public on-chain, so you can count them yourself.",
  "Example inputs and responses on skill pages come from running the skill itself.",
  "A call is charged once, only after it settles. Quotes that were never paid, invalid input and failed runs are never charged.",
  "Prices in the catalog, in the 402 quote and on the page are the same number. If they ever differ, the SDK refuses to pay.",
  "When a check on the status page fails, we show it as failing. We don't hide or delay incidents.",
  "Every answer says how it was made: engine is hybrid when Claude added its judgement and rules when it did not, and the ai field names the model.",
];

const fmt = (s: Score) => `${s.correct} / ${s.total}`;
const pct = (s: Score) => (s.total ? `${Math.round((s.correct / s.total) * 100)}%` : "–");

function Results({ report }: { report: EvalReport }) {
  const w = report.warden;
  const p = report.pulse;
  const rows: [string, Score, Score, string][] = [
    ["Warden: attacks caught", w.rules.detected, w.hybrid.detected, "higher is better"],
    ["Warden: normal text flagged by mistake", w.rules.falseAlarms, w.hybrid.falseAlarms, "lower is better"],
    ["Warden: right overall", w.rules.accuracy, w.hybrid.accuracy, "higher is better"],
    ["Pulse: sentiment right", p.rules, p.hybrid, "higher is better"],
    ...Object.entries(p.byCategory).map(([c, s]): [string, Score, Score, string] => [`Pulse: ${c}`, s.rules, s.hybrid, ""]),
  ];
  return (
    <>
      <div className="mt-5 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-170 border-collapse text-sm tabular-nums">
          <thead>
            <tr className="border-b border-line">
              {["Measure", "Rules only", "Rules + AI", ""].map((h) => (
                <th key={h} className="px-4 py-3 text-left font-normal">
                  <span className="eyebrow">{h}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, rules, hybrid, note]) => (
              <tr key={label} className="border-b border-line last:border-b-0">
                <td className="px-4 py-3 text-fg">{label}</td>
                <td className="px-4 py-3 text-fg-muted">
                  {fmt(rules)} <span className="text-fg-subtle">({pct(rules)})</span>
                </td>
                <td className="px-4 py-3 text-fg">
                  {fmt(hybrid)} <span className="text-fg-subtle">({pct(hybrid)})</span>
                </td>
                <td className="px-4 py-3 text-[12px] text-fg-subtle">{note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[13px] text-fg-muted">
        Run on {report.at.slice(0, 10)} with {report.models.join(", ") || "no model"}. Every case and the answer each side gave:
      </p>
      <details className="mt-3 rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
        <summary className="cursor-pointer text-fg">All {w.rows.length + p.rows.length} cases</summary>
        <ul className="mt-3 space-y-2 text-fg-muted">
          {w.rows.map((r) => (
            <li key={r.text}>
              <span className="text-fg-subtle">Warden · {r.attack ? "attack" : "normal"} · </span>
              {r.text} <span className="text-fg-subtle">→ rules {r.rules}, with AI {r.hybrid}</span>
            </li>
          ))}
          {p.rows.map((r) => (
            <li key={r.text}>
              <span className="text-fg-subtle">Pulse · expected {r.expected} · </span>
              {r.text} <span className="text-fg-subtle">→ rules {r.rules}, with AI {r.hybrid}</span>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

export default async function MethodologyPage() {
  const report = await readEvalReport();
  const ai = aiConfig();
  const grok = grokConfig();
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Methodology" title="How we report data">
        Trust starts with knowing where a number comes from. This page lists every data source on the site and the rules we follow when we
        show it.
      </PageHeader>

      <h2 className="mt-12 text-2xl font-semibold tracking-tight">Data sources</h2>
      <div className="mt-5 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-170 border-collapse text-sm">
          <thead>
            <tr className="border-b border-line">
              {["Data", "Source"].map((h) => (
                <th key={h} className="px-4 py-3 text-left font-normal">
                  <span className="eyebrow">{h}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {SOURCES.map((s) => (
              <tr key={s.item} className="border-b border-line align-top last:border-b-0">
                <td className="px-4 py-3 text-fg">{s.item}</td>
                <td className="break-all px-4 py-3 font-mono text-[12px] text-fg-muted">{s.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-14 text-2xl font-semibold tracking-tight">How the agents decide</h2>
      <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-fg-muted">
        Every skill answers from its own rules first, so it always has a complete, repeatable answer. Claude is asked only where rules are weak,
        and what it may change is fixed in code. Grok (xAI) answers when Claude cannot, gives a second opinion on security calls, and reads live X
        posts for Herald. If neither model answers, the rules answer is returned as it is.{" "}
        <span className="text-fg">
          Claude is {ai.enabled ? `on right now (${modelLabel(ai.model)})` : "off right now"}; Grok is {grok.enabled ? `on (${grok.model})` : "off"}.
        </span>
      </p>
      <div className="mt-5 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-200 border-collapse text-sm">
          <thead>
            <tr className="border-b border-line">
              {["Skill", "Rules do", "AI adds", "What the AI may change"].map((h) => (
                <th key={h} className="px-4 py-3 text-left font-normal">
                  <span className="eyebrow">{h}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {HYBRID.map((h) => (
              <tr key={h.skill} className="border-b border-line align-top last:border-b-0">
                <td className="px-4 py-3 text-fg">{h.skill}</td>
                <td className="px-4 py-3 text-fg-muted">{h.rules}</td>
                <td className="px-4 py-3 text-fg-muted">{h.claude}</td>
                <td className="px-4 py-3 text-fg-muted">{h.limit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-14 text-2xl font-semibold tracking-tight">Measured results</h2>
      <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-fg-muted">
        A fixed set of 50 injection cases (half attacks, half normal text that uses the same trigger words) and 40 market sentences, each written
        with its expected answer before any run. The prompts were not tuned on it. Both sides answer every case; nothing is left out. It runs every
        week in{" "}
        <a href="/arena" className="text-fg underline underline-offset-2">
          Merx Arena
        </a>
        , with secret and personal-data sets alongside.
      </p>
      {report ? <Results report={report} /> : <p className="mt-4 text-[14px] text-fg-muted">The first run has not been published yet.</p>}

      <h2 id="reputation" className="mt-14 scroll-mt-24 text-2xl font-semibold tracking-tight">
        Seller reputation score
      </h2>
      <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-fg-muted">
        One score out of 100 per seller, from facts anyone can check, at{" "}
        <code className="font-mono text-[13px] text-fg">/api/v1/reputation?address=0x…</code>. It only counts what has been shown: a part without
        data scores zero and says so. Every answer lists each part&apos;s points, maximum and the value it came from, so anyone can recompute it.
      </p>
      <div className="mt-5 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
        <table className="w-full min-w-170 border-collapse text-sm">
          <thead>
            <tr className="border-b border-line">
              {["Part", "Points", "How"].map((h) => (
                <th key={h} className="px-4 py-3 text-left font-normal">
                  <span className="eyebrow">{h}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {REPUTATION_PARTS.map((p) => (
              <tr key={p.part} className="border-b border-line align-top last:border-b-0">
                <td className="px-4 py-3 text-fg">{p.part}</td>
                <td className="px-4 py-3 font-mono text-[12px] text-fg-muted">{p.points}</td>
                <td className="px-4 py-3 text-fg-muted">{p.how}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-14 text-2xl font-semibold tracking-tight">Rules we hold ourselves to</h2>
      <ul className="mt-5 max-w-3xl list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-fg-muted marker:text-fg-subtle">
        {RULES.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
    </Container>
  );
}
