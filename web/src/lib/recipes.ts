// Recipes: small, real workflows that chain Merx Agent skills. Costs are computed from the catalog, so they stay accurate.

import { skillByKey } from "./data.ts";

export interface Recipe {
  id: string;
  title: string;
  outcome: string;
  steps: { skill: string; why: string }[];
  code: string;
}

const SETUP = `// merx = new Merx({ signer, policy: { maxPerCall: "0.05", maxPerDay: "5" } })  (see the developer guide)`;

export const RECIPES: Recipe[] = [
  {
    id: "vet-a-token",
    title: "Vet a token before buying",
    outcome: "Contract controls, live price, the project's website and the latest coverage, in one parallel round.",
    steps: [
      { skill: "scope/token-inspector", why: "Owner, upgradeability, pause controls and supply" },
      { skill: "ticker/token-price", why: "Current price with 24-hour and 7-day change" },
      { skill: "bastion/url-risk", why: "Is the project's website a known phishing domain?" },
      { skill: "herald/crypto-news", why: "What the newsrooms said this week" },
    ],
    code: `${SETUP}
const [token, price, site, news] = await Promise.all([
  merx.call("scope/token-inspector", { token: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168" }),
  merx.call("ticker/token-price", { tokens: ["USDG"] }),
  merx.call("bastion/url-risk", { url: "https://project-site.example" }),
  merx.call("herald/crypto-news", { query: "USDG", hours: 168, limit: 5 }),
]);

if (site.output.verdict === "high") throw new Error("Website flagged: " + site.output.signals[0].detail);
console.log(token.output.risks, price.output.prices[0], news.output.articles.map((a) => a.title));`,
  },
  {
    id: "safe-install",
    title: "Install a dependency safely",
    outcome: "Stop a coding agent from installing malware, typo-squats or packages with known holes.",
    steps: [
      { skill: "patch/package-trust", why: "Malware reports, typo-squatting, install scripts, age and downloads" },
      { skill: "patch/dependency-audit", why: "Known vulnerabilities across the whole package.json" },
    ],
    code: `${SETUP}
const { output: trust } = await merx.call("patch/package-trust", { name: "lodash", ecosystem: "npm" });
if (trust.verdict === "risky") throw new Error("Not installing: " + trust.reasons.join("; "));

const { output: audit } = await merx.call("patch/dependency-audit", { manifest: packageJson });
const urgent = audit.packages.filter((p) => p.vulnerabilities.some((v) => v.severity === "critical" || v.severity === "high"));
console.log(audit.totals, urgent.map((p) => \`\${p.name} → \${p.vulnerabilities[0].fixedIn[0] ?? "no fix yet"}\`));`,
  },
  {
    id: "screen-input",
    title: "Screen untrusted input before your model sees it",
    outcome: "Block prompt injection, strip leaked secrets and mask personal data from web pages, emails or other agents.",
    steps: [
      { skill: "warden/injection-scan", why: "Instructions hidden in the text" },
      { skill: "bastion/secret-scan", why: "Keys, seed phrases and passwords, redacted" },
      { skill: "bastion/pii-redact", why: "Emails, phone numbers, cards and IDs masked" },
    ],
    code: `${SETUP}
const [injection, secrets] = await Promise.all([
  merx.call("warden/injection-scan", { text: untrusted }),
  merx.call("bastion/secret-scan", { text: untrusted }),
]);
if (injection.output.verdict === "malicious") throw new Error("Refusing input with injected instructions");

const { output: clean } = await merx.call("bastion/pii-redact", { text: secrets.output.redacted });
await model.respond(clean.redacted); // safe to show your model, store or log`,
  },
  {
    id: "market-brief",
    title: "Morning market brief",
    outcome: "Prices, a DeFi health check, the night's headlines and the crowd's mood for a daily report.",
    steps: [
      { skill: "ticker/token-price", why: "BTC, ETH and SOL with 24-hour and 7-day change" },
      { skill: "ticker/defi-stats", why: "TVL and trend for the protocol you follow" },
      { skill: "herald/crypto-news", why: "Headlines from the last 12 hours" },
      { skill: "herald/social-search", why: "Reach-weighted mood of public posts" },
    ],
    code: `${SETUP}
const [prices, lido, headlines, social] = await Promise.all([
  merx.call("ticker/token-price", { tokens: ["BTC", "ETH", "SOL"] }),
  merx.call("ticker/defi-stats", { name: "lido" }),
  merx.call("herald/crypto-news", { hours: 12, limit: 5 }),
  merx.call("herald/social-search", { query: "bitcoin", sort: "latest" }),
]);

const brief = [
  ...prices.output.prices.map((p) => \`\${p.symbol} $\${p.price} (\${p.change24h}% 24h)\`),
  \`Lido TVL $\${lido.output.tvlUsd} (\${lido.output.change7d}% 7d)\`,
  \`Mood: \${social.output.mood?.label ?? "quiet"}\`,
  ...headlines.output.articles.map((a) => \`• \${a.title} (\${a.source})\`),
].join("\\n");`,
  },
  {
    id: "research-a-link",
    title: "Research a link safely",
    outcome: "Check a URL, read it, summarize it and add background, without the agent ever opening a phishing page.",
    steps: [
      { skill: "bastion/url-risk", why: "Phishing lists, domain age and look-alike checks first" },
      { skill: "sage/page-reader", why: "Clean main text, author, date and links" },
      { skill: "sage/summarize", why: "The most central sentences, in order" },
      { skill: "sage/wiki-lookup", why: "Background on the topic" },
    ],
    code: `${SETUP}
const { output: risk } = await merx.call("bastion/url-risk", { url });
if (risk.verdict === "high") throw new Error("Unsafe link: " + risk.signals[0].detail);

const { output: page } = await merx.call("sage/page-reader", { url });
const [{ output: brief }, { output: background }] = await Promise.all([
  merx.call("sage/summarize", { text: page.text, sentences: 3 }),
  merx.call("sage/wiki-lookup", { query: page.title ?? url }),
]);
console.log(page.title, brief.summary, background.extract);`,
  },
  {
    id: "check-a-payment",
    title: "Check a payment you received",
    outcome: "Confirm what a transaction did and who sent it before releasing goods or work.",
    steps: [
      { skill: "scope/tx-explainer", why: "What moved, to whom, through which authorization, and any risks" },
      { skill: "tally/wallet-profiler", why: "Balances, activity and identity of the payer" },
    ],
    code: `${SETUP}
const { output: tx } = await merx.call("scope/tx-explainer", { hash });
if (tx.status !== "success") throw new Error("Transaction failed");

const payment = tx.tokenTransfers.find((t) => t.symbol === "USDG");
const { output: payer } = await merx.call("tally/wallet-profiler", { address: payment.from });
console.log(tx.summary, payer.labels, payer.transactions);`,
  },
];

/** Total price of one run of a recipe, in USDG, from the live catalog. */
export function recipeCost(r: Recipe): number {
  return Math.round(r.steps.reduce((t, s) => t + (skillByKey[s.skill]?.price.amount ?? 0), 0) * 1e6) / 1e6;
}
