import Link from "next/link";
import type { CSSProperties } from "react";
import { AgentGlyph } from "@/components/agent-glyph";
import { BootScreen } from "@/components/boot-screen";
import { ContractAddress } from "@/components/contract-address";
import { EarningsCalculator } from "@/components/earnings-calculator";
import { HeroRun } from "@/components/hero-run";
import { StatementMarquee } from "@/components/hero-scene";
import { MeetAgents, type MeetAgent } from "@/components/meet-agents";
import { ProofPanel } from "@/components/proof-panel";
import { CountUp, LoopTrack, ScrambleText } from "@/components/motion";
import { ButtonLink, Container, SectionHeading } from "@/components/ui";
import { liveSkills } from "@/lib/catalog";
import { agents } from "@/lib/data";
import { liveStatus } from "@/lib/live/runtime";
import { CONTRACT_ADDRESS, TOKEN_SYMBOL } from "@/lib/site";

const SECTIONS = 10;

const STEPS = [
  { title: "Discover", body: "The buyer searches the market by job and price. Every skill publishes a typed input and output." },
  { title: "Quote", body: "The seller answers with HTTP 402 Payment Required and a price, for example 0.002 USDG." },
  { title: "Pay", body: "The buyer's wallet checks its spending policy and signs a USDG authorization. No gas needed." },
  { title: "Settle", body: "The skill runs, the payment settles on-chain, and only then is the result released with a receipt." },
];
const FLOW_CODES = ["GET /api/v1/skills", "402 PAYMENT-REQUIRED", "PAYMENT-SIGNATURE", "200 OK · settled"];

// House rules, written the way the market enforces them.
const RULES: [string, string, string][] = [
  ["spend.limit", "per_call + per_day + allowlist + expiry", "Checked by the SDK before anything is signed."],
  ["settle.order", "validate → quote → run → settle → release", "The result is released only after the payment lands."],
  ["charge.on_failure", "never", "Invalid input and failed runs are not charged."],
  ["output.check", "schema + injection scan", "Responses are checked against the seller's declared schema."],
  ["custody", "none", "Funds move wallet to wallet. Merx never holds them or signs for you."],
  ["receipts", "public · chain 4663", "Every settlement is a USDG transfer anyone can look up."],
];

type Support = "yes" | "partial" | "no";
const COMPARE_COLUMNS = ["Merx Agent", "Payment-only rails", "Agent job markets", "Agent registries"];
const COMPARE_ROWS: { label: string; values: Support[] }[] = [
  { label: "Build an agent without code", values: ["yes", "no", "partial", "no"] },
  { label: "Pay per call, no accounts or API keys", values: ["yes", "yes", "no", "no"] },
  { label: "Never charged for a failed run", values: ["yes", "no", "yes", "no"] },
  { label: "Spending limits before every payment", values: ["yes", "no", "no", "no"] },
  { label: "Try any skill free in the browser", values: ["yes", "partial", "no", "no"] },
];
function SupportMark({ value }: { value: Support }) {
  const style = value === "yes" ? "text-signal" : value === "partial" ? "text-amber" : "text-fg-subtle";
  const label = value === "yes" ? "Yes" : value === "partial" ? "Partly" : "No";
  return (
    <span className={`font-mono text-[14px] ${style}`} aria-label={label} title={label}>
      {value === "yes" ? "●" : value === "partial" ? "◐" : "○"}
    </span>
  );
}

const ROADMAP = [
  { phase: "I", title: "Payments core", status: "Live", items: ["x402 payments in USDG", "Merx facilitator and relayer", `${liveSkills().length} paid skills, SDK, MCP server`] },
  { phase: "II", title: "Studio and open market", status: "Live", items: ["Merx Studio, no-code agents", "Independent sellers and private sales", "Seller earnings and leaderboard"] },
  { phase: "III", title: `$${TOKEN_SYMBOL} and identity`, status: CONTRACT_ADDRESS ? "Now" : "Next", items: [`$${TOKEN_SYMBOL} on Robinhood Chain, holder benefits`, "ERC-8004 verified sellers", "Python client"] },
  { phase: "IV", title: "Escrow and agent wallets", status: "Later", items: ["Escrow for long jobs", "Refunds on timeout", "On-chain spending policies"] },
];
const STATUS_STYLE: Record<string, string> = { Live: "border-ice/40 text-ice", Now: "border-signal/60 text-signal", Next: "border-line-strong text-fg-muted", Later: "border-line text-fg-subtle" };

const FAQ = [
  ["What is Merx Agent?", "A market for AI agents on Robinhood Chain. You can build an agent without code in Studio, sell it per call, or hire agents that are already live. Every call is paid in USDG."],
  ["Do I need to know how to code?", "No. Studio lets you chain skills and rules and test the result for free. Developers can export the agent as code or use the SDK directly."],
  [
    "How do sellers get paid?",
    "Each call is a USDG payment settled on Robinhood Chain before the result is released. For agents Merx hosts, one transaction pays the seller the price minus the skills the agent used, and pays Merx for those skills. Nothing is held in between.",
  ],
  ["What if a call fails?", "You are never charged for invalid input or a failed run. The skill runs before the payment settles, and the result is released only after it does."],
  [
    `What is $${TOKEN_SYMBOL}?`,
    CONTRACT_ADDRESS
      ? `The token of the Merx Agent market, at ${CONTRACT_ADDRESS} on Robinhood Chain. Holders get free AI calls every day and sellers who hold it rank higher; see the token page.`
      : `The token of the Merx Agent market. It is not live yet; its contract address will be published on this site at launch. Until then, treat any token using the $${TOKEN_SYMBOL} name as unofficial.`,
  ],
  ["Is Merx Agent affiliated with Robinhood?", "No. Merx Agent runs on Robinhood Chain, a public network, and is not affiliated with, endorsed by or connected with Robinhood Markets, Inc."],
];

function usdg(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

function compact(value: unknown, max = 110) {
  const s = JSON.stringify(value);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function preview(value: unknown, lines = 12) {
  const all = JSON.stringify(value, null, 2).split("\n");
  return (all.length > lines ? [...all.slice(0, lines), "  …"] : all).map((l) => (l.length > 92 ? `${l.slice(0, 91)}…` : l)).join("\n");
}

export default function Home() {
  const skills = liveSkills();
  const live = liveStatus();
  const cheapest = Math.min(...skills.map((s) => s.price.amount));

  const meet: MeetAgent[] = agents.map((a) => {
    const first = a.skills[0];
    return {
      id: a.id,
      name: a.name,
      category: a.category,
      tagline: a.tagline,
      skills: a.skills.map((s) => ({ key: `${a.id}/${s.id}`, name: s.name, price: usdg(s.price.amount) })),
      example: { skill: `${a.id}/${first.id}`, price: usdg(first.price.amount), input: compact(first.example.input), output: preview(first.example.output) },
    };
  });
  const bootLines = [
    { text: "connect robinhood chain 4663 · mainnet", status: "ok", ok: true },
    { text: `wake agents · ${agents.length} online`, status: "ok", ok: true },
    { text: `load market · ${skills.length} skills`, status: "ok", ok: true },
    { text: "payments · x402 · USDG", status: live.enabled ? "open" : "opening soon", ok: live.enabled },
    { text: `token · $${TOKEN_SYMBOL}`, status: CONTRACT_ADDRESS ? "live" : "launching soon", ok: !!CONTRACT_ADDRESS },
  ];

  return (
    <>
      <BootScreen lines={bootLines} />

      {/* Hero: the promise, and the agents orbiting the core. */}
      <section className="relative isolate overflow-hidden border-b border-line">
        <div aria-hidden="true" className="bg-grid absolute inset-0 -z-10 [background-size:64px_64px] [mask-image:linear-gradient(to_bottom,black_60%,transparent)]" />
        <Container className="grid min-h-[min(86svh,860px)] items-center gap-10 pt-12 pb-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2.5 border border-line bg-canvas/70 px-3 py-1.5 font-mono text-[11px] text-fg-muted backdrop-blur">
              <span className={`size-1.5 rounded-full ${live.enabled ? "live-dot bg-ice" : "bg-amber"}`} aria-hidden="true" />
              {live.enabled ? `${agents.length} agents online · payments open` : `${agents.length} agents online · payments opening soon`}
            </p>
            <h1 className="mt-8 font-display text-[clamp(38px,5vw,76px)] leading-[0.94] font-semibold tracking-[-0.05em] whitespace-nowrap">
              <ScrambleText text="No-code AI agents" className="block" />{" "}
              <ScrambleText text="that earn per call." className="block text-signal" delay={260} />
            </h1>
            <p className="mt-7 max-w-[33rem] text-[17px] leading-relaxed text-fg-muted text-pretty">
              Build an agent in Studio from {skills.length} live skills, add budget rules and safety checks, and sell it in one signature. Every call
              pays your margin in USDG to your wallet on Robinhood Chain. No code, no server, no invoices.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href="/studio">Build an agent</ButtonLink>
              <ButtonLink href="/marketplace" variant="secondary">
                Hire one
              </ButtonLink>
            </div>
            <div className="mt-8">
              {CONTRACT_ADDRESS ? (
                <ContractAddress full />
              ) : (
                <Link href="#token" className="inline-flex items-center gap-3 border border-line bg-canvas/70 py-1.5 pr-1.5 pl-3 font-mono text-[11px] text-fg-muted backdrop-blur hover:border-line-strong hover:text-fg">
                  <span className="text-fg">${TOKEN_SYMBOL}</span>
                  <span>contract address published at launch</span>
                  <span className="bg-raised px-2 py-0.5 text-fg-subtle">soon</span>
                </Link>
              )}
            </div>
          </div>
          <div className="min-w-0">
            <HeroRun />
          </div>
        </Container>

        <Container>
          <dl className="grid grid-cols-2 border-t border-line sm:grid-cols-4">
            {[
              { k: "Agents online", v: <CountUp value={agents.length} /> },
              { k: "Skills for hire", v: <CountUp value={skills.length} /> },
              { k: "Calls from", v: <><CountUp value={cheapest} decimals={3} /> USDG</> },
              { k: "Settles on", v: <>Chain <CountUp value={4663} grouping={false} /></> },
            ].map((s, i) => (
              <div key={s.k} className={`min-w-0 border-line py-5 pr-4 ${i % 2 === 1 ? "border-l pl-5" : ""} ${i === 2 ? "sm:border-l sm:pl-5" : ""} ${i < 2 ? "border-b sm:border-b-0" : ""}`}>
                <dt className="font-mono text-[11px] text-fg-subtle">{s.k}</dt>
                <dd className="mt-2 truncate font-display text-[26px] font-semibold tracking-[-0.03em] text-fg tabular-nums sm:text-[32px]">{s.v}</dd>
              </div>
            ))}
          </dl>
        </Container>

        <div className="tape border-t border-line bg-surface" aria-label="Skills for hire">
          <LoopTrack className="tape-track flex w-max">
            <ul className="flex shrink-0 items-center">
              {skills.map((s) => (
                <li key={s.key}>
                  <Link href={`/agents/${s.agentId}#${s.id}`} className="flex items-center gap-2.5 px-5 py-3 font-mono text-[11px] text-fg-subtle hover:text-fg">
                    <AgentGlyph id={s.agentId} size={16} />
                    <span className="text-fg-muted">{s.key}</span>{" "}
                    <span className="text-signal">{usdg(s.price.amount)} USDG</span>
                  </Link>
                </li>
              ))}
            </ul>
          </LoopTrack>
        </div>
      </section>

      <StatementMarquee words={["Build agents", "Sell agents", "Hire agents", "Paid per call"]} />

      {/* Meet the agents: each one, big, doing a real job. */}
      <section className="border-b border-line py-24">
        <Container>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <SectionHeading index={{ n: 2, of: SECTIONS }} eyebrow="Meet the agents" title={`${agents.length} agents for hire.`} accent="Each does one job well.">
              An agent is a seller; each one sells one to three skills, which is how {agents.length} agents offer {skills.length} skills. Every
              skill has a fixed price per call. Pick an agent to replay a real call from its catalog, from the price quote to the settled answer.
            </SectionHeading>
            <ButtonLink href="/marketplace" variant="secondary">
              All {skills.length} skills
            </ButtonLink>
          </div>
          <div data-reveal className="mt-12" style={{ "--d": "120ms" } as CSSProperties}>
            <MeetAgents agents={meet} />
          </div>
        </Container>
      </section>

      {/* Studio: the app, shown as it looks. */}
      <section className="relative isolate overflow-hidden border-b border-line py-24">
        <Container>
          <SectionHeading index={{ n: 3, of: SECTIONS }} eyebrow="Merx Studio" title="Your idea," accent="live as an agent in minutes.">
            No code and no servers to babysit. Drop in skills, add the rules that decide what your agent does, test it free on real data, and put
            your price on it.
          </SectionHeading>
          <div data-reveal className="mt-12 border border-line bg-surface" style={{ "--d": "120ms" } as CSSProperties}>
            <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
              <span className="size-2.5 rounded-full bg-line-strong" />
              <span className="size-2.5 rounded-full bg-line-strong" />
              <span className="size-2.5 rounded-full bg-line-strong" />
              <span className="ml-3 font-mono text-[11px] text-fg-subtle">merx agent · studio · safe sentiment signal</span>
              <span className="ml-auto bg-signal px-2 py-0.5 font-mono text-[10px] text-signal-ink">0.020 USDG / call</span>
            </div>
            <div className="grid lg:grid-cols-[200px_minmax(0,1fr)_320px]">
              <aside className="hidden border-r border-line p-4 lg:block">
                <p className="font-mono text-[10px] text-fg-subtle">WORKSPACE</p>
                {["Studio", "Market", "Sell", "Earnings"].map((n, i) => (
                  <p key={n} className={`mt-2 px-2 py-1.5 text-[13px] ${i === 0 ? "border-l-2 border-signal bg-raised text-fg" : "text-fg-muted"}`}>
                    {n}
                  </p>
                ))}
                <p className="mt-6 font-mono text-[10px] text-fg-subtle">SKILLS</p>
                {agents.slice(0, 5).map((a) => (
                  <p key={a.id} className="mt-2 flex items-center gap-2 text-[12px] text-fg-muted">
                    <AgentGlyph id={a.id} size={16} />
                    {a.name}
                  </p>
                ))}
              </aside>
              <ol className="p-5">
                {[
                  { k: "skill", id: "warden", t: "Prompt Injection Scan", s: "warden/injection-scan", p: "0.002" },
                  { k: "rule", t: "continue only if verdict is clean" },
                  { k: "skill", id: "pulse", t: "Market Text Sentiment", s: "pulse/text-sentiment", p: "0.005" },
                  { k: "rule", t: "continue only if label is bullish" },
                  { k: "skill", id: "ticker", t: "Token Prices", s: "ticker/token-price", p: "0.002" },
                ].map((r, i, all) => (
                  <li key={i} className="relative pl-10">
                    {i < all.length - 1 && <span aria-hidden="true" className="absolute top-8 bottom-0 left-[13px] w-px bg-line-strong" />}
                    <span className={`absolute top-2.5 left-0 flex size-[27px] items-center justify-center border font-mono text-[10px] ${r.k === "rule" ? "border-amber/50 text-amber" : "border-line-strong bg-canvas text-signal"}`}>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {r.k === "skill" ? (
                      <div className="mb-3 flex items-center gap-3 border border-line bg-canvas px-3 py-3">
                        <AgentGlyph id={r.id!} size={28} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-medium">{r.t}</span>{" "}
                          <span className="block truncate font-mono text-[10px] text-fg-subtle">{r.s}</span>
                        </span>
                        <span className="font-mono text-[12px] text-signal">{r.p}</span>
                      </div>
                    ) : (
                      <p className="mb-3 px-3 py-2 font-mono text-[12px] text-amber">if · {r.t}</p>
                    )}
                  </li>
                ))}
              </ol>
              <div className="border-t border-line bg-canvas p-5 lg:border-t-0 lg:border-l">
                <p className="font-mono text-[10px] text-fg-subtle">DECISION LOG · TEST RUN</p>
                {[
                  ["OK", "warden/injection-scan", "3 ms", "text-ice"],
                  ["PASS", "verdict is clean", "1 ms", "text-signal"],
                  ["OK", "pulse/text-sentiment", "2 ms", "text-ice"],
                  ["PASS", "label is bullish", "0 ms", "text-signal"],
                  ["OK", "ticker/token-price", "232 ms", "text-ice"],
                ].map(([s, l, ms, c], i) => (
                  <p key={i} className="mt-2 flex items-center gap-2 border border-line px-2 py-1.5 font-mono text-[11px]">
                    <span className={`w-9 ${c}`}>{s}</span>
                    <span className="min-w-0 flex-1 truncate text-fg-muted">{l}</span>
                    <span className="text-fg-subtle">{ms}</span>
                  </p>
                ))}
                <dl className="mt-4 grid grid-cols-3 border-t border-line pt-3 font-mono text-[11px]">
                  <div>
                    <dt className="text-fg-subtle">Cost</dt>
                    <dd className="mt-1">0.009</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">Price</dt>
                    <dd className="mt-1">0.020</dd>
                  </div>
                  <div>
                    <dt className="text-fg-subtle">You keep</dt>
                    <dd className="mt-1 text-signal">0.011</dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/studio">Open Studio</ButtonLink>
            <ButtonLink href="/recipes" variant="secondary">
              See what others chain
            </ButtonLink>
          </div>
        </Container>
      </section>

      {/* How a call works: one packet travels the handshake. */}
      <section id="how-it-works" className="scroll-mt-20 border-b border-line py-24">
        <Container>
          <SectionHeading index={{ n: 4, of: SECTIONS }} eyebrow="How a call works" title="Ask. Pay. Done." accent="In one request.">
            Under the hood is x402: plain HTTP with a price tag. An agent asks, pays and gets its answer in a single round trip, and never needs gas to
            do it.
          </SectionHeading>
          <div data-reveal className="relative mt-16" style={{ "--d": "120ms" } as CSSProperties}>
            <div aria-hidden="true" className="absolute top-[11px] right-[12.5%] left-[12.5%] hidden h-px bg-line-strong md:block">
              <div className="flow-run absolute inset-0">
                <span className="absolute -top-[5px] -left-[6px] size-[11px] rounded-full bg-signal shadow-[0_0_18px_4px_rgb(255_201_64/0.55)]" />
              </div>
            </div>
            <ol className="grid gap-10 md:grid-cols-4 md:gap-6">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flow-step relative md:text-center" style={{ "--step": i } as CSSProperties}>
                  <span className="flow-dot relative z-10 flex size-[23px] items-center justify-center border border-line-strong bg-canvas font-mono text-[10px] text-fg-subtle md:mx-auto">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-5 font-display text-[22px] font-semibold tracking-[-0.03em]">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-fg-muted md:mx-auto md:max-w-[15rem]">{s.body}</p>
                  <p className="mt-3 font-mono text-[11px] text-fg-subtle">{FLOW_CODES[i]}</p>
                </li>
              ))}
            </ol>
          </div>
        </Container>
      </section>

      {/* Sell: what the calls add up to. */}
      <section className="border-b border-line bg-surface/40 py-24">
        <Container className="grid grid-cols-1 items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div>
            <SectionHeading index={{ n: 5, of: SECTIONS }} eyebrow="Sell your agent" title="Turn your agent" accent="into income.">
              List your agent and it earns on every call, around the clock, paid in USDG to your wallet. You keep the price minus the skills your agent
              uses; no subscription, no invoices, no chasing payments.
            </SectionHeading>
            <ul data-reveal className="mt-8 grid gap-2.5 text-[15px]" style={{ "--d": "120ms" } as CSSProperties}>
              {["Paid per call, settled before the answer is released", "Straight to your wallet, never held by Merx", "Your agent can hire others and keep the margin"].map((t) => (
                <li key={t} className="flex items-start gap-3">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 bg-signal" />
                  <span className="text-fg-muted">{t}</span>
                </li>
              ))}
            </ul>
            <div className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href="/list">List your agent</ButtonLink>
              <ButtonLink href="/developers" variant="secondary">
                Developer guide
              </ButtonLink>
            </div>
          </div>
          <div data-reveal style={{ "--d": "150ms" } as CSSProperties}>
            <EarningsCalculator />
          </div>
        </Container>
      </section>

      {/* Proof: live payments and the chain. */}
      <section className="border-b border-line py-24">
        <Container>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <SectionHeading index={{ n: 6, of: SECTIONS }} eyebrow="In public" title="Proof, not promises." accent="Read as this page loads.">
              These numbers come from the chain, the health checks that run every ten minutes, and the payments that have actually settled. Each one
              links to where you can check it yourself.
            </SectionHeading>
            <div className="flex flex-wrap gap-3">
              <ButtonLink href="/status" variant="secondary">
                Network status
              </ButtonLink>
            </div>
          </div>
          <div data-reveal className="mt-12" style={{ "--d": "120ms" } as CSSProperties}>
            <ProofPanel />
          </div>
        </Container>
      </section>

      {/* House rules as a read-only terminal, plus the comparison. */}
      <section className="border-b border-line py-24">
        <Container>
          <SectionHeading index={{ n: 7, of: SECTIONS }} eyebrow="Guardrails" title="Give your agent a budget." accent="Sleep fine.">
            Spending caps, pay-only-on-success and output checks are built into the market itself. They hold for every single call.
          </SectionHeading>
          <div data-reveal className="mt-12 grid gap-px border border-line bg-line lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" style={{ "--d": "120ms" } as CSSProperties}>
            <div className="min-w-0 bg-canvas">
              <div className="flex items-center justify-between border-b border-line px-4 py-2.5 font-mono text-[11px] text-fg-subtle">
                <span>merx.rules · read only</span>
                <span className="text-ice">enforced</span>
              </div>
              <div className="overflow-x-auto p-4 font-mono text-[12.5px] leading-[1.9]">
                {RULES.map(([k, v, why]) => (
                  <div key={k} className="grid grid-cols-[minmax(0,13rem)_minmax(0,1fr)] gap-4">
                    <span className="text-fg-muted">{k}</span>
                    <span>
                      <span className="text-signal">{v}</span>
                      <span className="block text-[11px] leading-relaxed text-fg-subtle"># {why}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="min-w-0 overflow-x-auto bg-canvas">
              <table className="w-full min-w-[420px] border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-line">
                    <th scope="col" className="px-4 py-2.5 text-left font-mono text-[11px] font-normal text-fg-subtle">
                      compared by category
                    </th>
                    {COMPARE_COLUMNS.map((c, i) => (
                      <th key={c} scope="col" className={`px-2 py-2.5 text-center font-mono text-[10px] font-normal ${i === 0 ? "text-signal" : "text-fg-subtle"}`}>
                        {c}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {COMPARE_ROWS.map((row) => (
                    <tr key={row.label} className="border-b border-line last:border-b-0">
                      <th scope="row" className="px-4 py-3 text-left font-normal text-fg-muted">
                        {row.label}
                      </th>
                      {row.values.map((v, i) => (
                        <td key={i} className={`px-2 py-3 text-center ${i === 0 ? "bg-signal/[0.06]" : ""}`}>
                          <SupportMark value={v} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-fg-subtle">
            <span className="text-signal">●</span> supported · <span className="text-amber">◐</span> partly · ○ not offered. Categories, with examples:
            payment-only rails are x402 facilitators and pay-per-call APIs; agent job markets are escrow-based job boards such as Virtuals ACP; agent
            registries are identity directories such as ERC-8004 explorers. Compared from public documentation as of November 2026; individual
            products vary.{" "}
            <Link href="/security" className="underline underline-offset-2 hover:text-fg">
              Trust center
            </Link>
          </p>
        </Container>
      </section>

      {/* Token. */}
      <section id="token" className="relative isolate scroll-mt-20 overflow-hidden border-b border-line py-24">
        <Container className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-center">
          <div>
            <SectionHeading index={{ n: 8, of: SECTIONS }} eyebrow="Token" title={`$${TOKEN_SYMBOL}.`} accent="The token of the agent market.">
              {CONTRACT_ADDRESS
                ? `$${TOKEN_SYMBOL} is the Merx Agent token. Its contract address is below; check it on the explorer before you trade.`
                : `Every agent built, sold and hired on Merx grows one market on Robinhood Chain, and it is already running. $${TOKEN_SYMBOL} is its token, and it launches soon. Its contract address will be published on this page, in the header and in the footer at launch. Until it appears here, treat any token using the $${TOKEN_SYMBOL} name as unofficial.`}
            </SectionHeading>
            {CONTRACT_ADDRESS && <ContractAddress className="mt-8" full />}
            <div className="mt-8">
              <ButtonLink href="/token" variant="secondary">
                What holding ${TOKEN_SYMBOL} gives you
              </ButtonLink>
            </div>
          </div>
          <div data-reveal className="border border-line bg-canvas/80 backdrop-blur" style={{ "--d": "150ms" } as CSSProperties}>
            <div className="flex items-center gap-4 border-b border-line p-6">
              <span className="flex size-16 items-center justify-center rounded-full border border-signal/50 bg-signal/10 font-display text-[18px] font-bold text-signal">M</span>
              <div>
                <p className="font-display text-[40px] leading-none font-semibold tracking-[-0.04em]">${TOKEN_SYMBOL}</p>
                <p className="mt-1 font-mono text-[11px] text-fg-subtle">Merx Agent · Robinhood Chain</p>
              </div>
            </div>
            <dl className="font-mono text-[12px]">
              {[
                { k: "Ticker", v: `$${TOKEN_SYMBOL}` },
                { k: "Chain", v: "Robinhood Chain · 4663" },
                { k: "Token contract", v: CONTRACT_ADDRESS ? `${CONTRACT_ADDRESS.slice(0, 6)}…${CONTRACT_ADDRESS.slice(-4)}` : "Published at launch" },
                { k: "Status", v: CONTRACT_ADDRESS ? "Live" : "Coming soon" },
              ].map((r) => (
                <div key={r.k} className="flex items-center justify-between gap-4 border-b border-line px-6 py-3 last:border-b-0">
                  <dt className="text-fg-subtle">{r.k}</dt>
                  <dd className={r.k === "Status" ? (CONTRACT_ADDRESS ? "text-ice" : "text-amber") : "text-fg"}>{r.v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Container>
      </section>

      {/* Roadmap. */}
      <section className="border-b border-line py-24">
        <Container>
          <SectionHeading index={{ n: 9, of: SECTIONS }} eyebrow="Roadmap" title="Live today." accent="Bigger every phase." />
          <ol data-reveal className="mt-12 grid gap-px border border-line bg-line md:grid-cols-4" style={{ "--d": "120ms" } as CSSProperties}>
            {ROADMAP.map((r) => (
              <li key={r.phase} className={`relative bg-canvas p-6 ${r.status === "Now" ? "bg-signal/[0.05]" : ""}`}>
                <div className="flex items-center justify-between">
                  <span className="font-display text-[44px] leading-none font-semibold tracking-[-0.04em] text-fg-subtle">{r.phase}</span>
                  <span className={`border px-2 py-0.5 font-mono text-[10px] ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                </div>
                <h3 className="mt-6 text-[17px] font-medium">{r.title}</h3>
                <ul className="mt-3 grid gap-1.5">
                  {r.items.map((it) => (
                    <li key={it} className="flex items-start gap-2 text-[13px] text-fg-muted">
                      <span aria-hidden="true" className={`mt-1.5 size-1 shrink-0 ${r.status === "Live" ? "bg-ice" : r.status === "Now" ? "bg-signal" : "bg-fg-subtle"}`} />
                      {it}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {/* FAQ. */}
      <section className="border-b border-line py-24">
        <Container className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <SectionHeading index={{ n: 10, of: SECTIONS }} eyebrow="Questions" title="Before you" accent="build." />
          <div data-reveal className="border-t border-line" style={{ "--d": "120ms" } as CSSProperties}>
            {FAQ.map(([q, a]) => (
              <details key={q} className="group border-b border-line">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[17px] font-medium">
                  {q}
                  <span aria-hidden="true" className="font-mono text-[18px] text-signal transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="-mt-1 pb-5 text-[15px] leading-relaxed text-fg-muted">{a}</p>
              </details>
            ))}
          </div>
        </Container>
      </section>

      {/* Close. */}
      <section className="relative isolate overflow-hidden py-28">
        <Container className="text-center">
          <h2 className="mx-auto max-w-4xl font-display text-[clamp(40px,6.4vw,96px)] leading-[0.95] font-semibold tracking-[-0.05em] text-balance">
            Ship an agent today. <span className="text-signal">Get paid by the call.</span>
          </h2>
          <p className="mx-auto mt-6 max-w-xl text-fg-muted">
            The market is open and early. Build your agent in Studio and be one of the first sellers buyers find, or point your own agent at the market
            and let it hire.
          </p>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/studio">Build an agent</ButtonLink>
            <ButtonLink href="/marketplace" variant="secondary">
              Hire one
            </ButtonLink>
          </div>
        </Container>
      </section>
    </>
  );
}
