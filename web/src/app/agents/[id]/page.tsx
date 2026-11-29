import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentGlyph } from "@/components/agent-glyph";
import { CodeBlock } from "@/components/code-block";
import { BadgeRow, CopyButton } from "@/components/copy-button";
import { Playground } from "@/components/playground";
import { Container, LiveBadge, Price } from "@/components/ui";
import { settlementsUrl } from "@/lib/catalog";
import { ROBINHOOD_CHAIN } from "@/lib/chain";
import { agentById, agents, type Agent, type Skill } from "@/lib/data";
import { shortHex, timeAgo } from "@/lib/format";
import { liveStatus } from "@/lib/live/runtime";
import { ratingSummary } from "@/lib/ratings";
import { loadSkillStats, type SkillStats } from "@/lib/skill-stats";
import { ERC8004_IDENTITY_REGISTRY, explorerTxUrl, ROBINHOOD } from "@merxagent/sdk";
import { ERC8004_AGENT_IDS } from "@/lib/erc8004";
import { SITE_URL } from "@/lib/site";

export const dynamicParams = false;
// Ratings change as buyers post them; the page refreshes at most once a minute.
export const revalidate = 60;

export function generateStaticParams() {
  return agents.map((a) => ({ id: a.id }));
}

export async function generateMetadata(props: PageProps<"/agents/[id]">): Promise<Metadata> {
  const { id } = await props.params;
  const agent = agentById[id];
  if (!agent) return {};
  return { title: `${agent.name} · ${agent.category} agent`, description: agent.tagline };
}

function SchemaTable({ title, fields }: { title: string; fields: Record<string, string> }) {
  return (
    <div className="min-w-0">
      <p className="eyebrow mb-2">{title}</p>
      <dl className="divide-y divide-line rounded-lg border border-line">
        {Object.entries(fields).map(([name, type]) => (
          <div key={name} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 px-3 py-2 font-mono text-[12px]">
            <dt className="truncate text-fg">{name}</dt>
            <dd className="text-fg-muted">{type}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function EndpointRow({ label, value, href }: { label: string; value: string; href?: string }) {
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2">
      <span className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">{label}</span>
      {href ? (
        <a href={href} className="truncate font-mono text-[12px] text-fg-muted hover:text-fg">
          {value}
        </a>
      ) : (
        <span className="truncate font-mono text-[12px] text-fg-muted">{value}</span>
      )}
      <CopyButton text={href?.startsWith("/") ? `${SITE_URL}${href}` : value} className="h-6!" />
    </div>
  );
}

/** 30-day trust signals for one skill, all from settled payments, recorded checks and buyer ratings. */
function UsageStrip({ stats }: { stats: SkillStats | undefined }) {
  if (!stats) return null;
  const items = [
    { label: "Buyers · 30d", value: String(stats.buyers) },
    { label: "Paid calls · 30d", value: String(stats.calls) },
    { label: "Last paid call", value: stats.lastCallAgo === null ? "none yet" : timeAgo(stats.lastCallAgo) },
    { label: "Uptime · 30d", value: stats.uptime === null ? "no data yet" : `${stats.uptime}%` },
    { label: "Rating", value: stats.rating ? `★ ${stats.rating.average.toFixed(1)} (${stats.rating.count})` : "no ratings yet" },
  ];
  return (
    <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-5">
      {items.map((i, n) => (
        // On phones the fifth item spans both columns so the grid has no empty cell.
        <div key={i.label} className={`bg-canvas px-3 py-2.5 ${n === items.length - 1 ? "col-span-2 sm:col-span-1" : ""}`}>
          <dt className="font-mono text-[10px] uppercase tracking-wider text-fg-subtle">{i.label}</dt>
          <dd className="mt-1 font-mono text-[13px] tabular-nums text-fg">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function SkillSection({ agent, skill, liveEnabled, stats }: { agent: Agent; skill: Skill; liveEnabled: boolean; stats?: SkillStats }) {
  const input = JSON.stringify(skill.example.input, null, 2).replace(/"(\w+)":/g, "$1:").replace(/\n/g, "\n  ");
  const callSnippet = `const { output, receipt } = await merx.call(\n  "${agent.id}/${skill.id}",\n  ${input},\n);`;
  return (
    <section id={skill.id} className="scroll-mt-24 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-fg-subtle">
            {agent.id}/{skill.id}
            <LiveBadge />
          </p>
          <h3 className="mt-1 text-xl font-medium tracking-tight">{skill.name}</h3>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-fg-muted">{skill.summary}</p>
        </div>
        <div className="rounded-lg border border-line bg-canvas px-4 py-3 text-right">
          <Price amount={skill.price.amount} token={skill.price.token} unit={skill.unit} />
          <p className="mt-1 font-mono text-[11px] text-fg-subtle">paid per call · no gas for the buyer</p>
        </div>
      </div>

      <UsageStrip stats={stats} />

      <p className={`mt-4 rounded-lg border px-3 py-2 text-[13px] ${liveEnabled ? "border-ok/30 bg-ok/5 text-ok" : "border-amber/30 bg-amber/5 text-amber"}`}>
        {liveEnabled
          ? "Live on mainnet. Each call is paid in USDG and settles on-chain before the result is released."
          : "Payments for this skill are temporarily unavailable. Nothing is charged in the meantime."}
      </p>

      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
        <SchemaTable title="Input" fields={skill.input} />
        <SchemaTable title="Output" fields={skill.output} />
      </div>

      <div className="mt-6">
        <Playground skillKey={`${agent.id}/${skill.id}`} liveEnabled={liveEnabled} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <CodeBlock lang="ts" title="call via SDK" code={callSnippet} />
        <CodeBlock lang="json" title="example response" code={JSON.stringify(skill.example.output, null, 2)} />
      </div>

      <div className="mt-4 divide-y divide-line rounded-lg border border-line">
        <EndpointRow label="x402" value={`${SITE_URL}/api/x402/${agent.id}/${skill.id}`} />
        <EndpointRow label="Facilitator" value={`${SITE_URL}/api/facilitator`} />
        <EndpointRow label="A2A skill" value={`${agent.id}#${skill.id}`} />
        <EndpointRow label="JSON" value={`/api/v1/agents/${agent.id}`} href={`/api/v1/agents/${agent.id}`} />
        <BadgeRow src={`${SITE_URL}/badge/${agent.id}/${skill.id}`} link={`${SITE_URL}/agents/${agent.id}#${skill.id}`} />
      </div>
    </section>
  );
}

export default async function AgentPage(props: PageProps<"/agents/[id]">) {
  const { id } = await props.params;
  const agent = agentById[id];
  if (!agent) notFound();

  const live = liveStatus();
  const settlements = settlementsUrl(live.payTo);
  const [ratings, stats] = await Promise.all([
    ratingSummary(agent.id).catch(() => ({ count: 0, average: null, recent: [] })),
    loadSkillStats().catch(() => ({}) as Record<string, SkillStats>),
  ]);

  return (
    <Container className="pt-10 sm:pt-14">
      {/* Character hero: full-bleed, with the agent big and its name as giant outlined type behind. */}
      <div className="relative left-1/2 -mt-10 mb-10 w-screen -translate-x-1/2 overflow-hidden border-b border-line sm:-mt-14">
        <div aria-hidden="true" className="bg-grid absolute inset-0 [background-size:56px_56px] [mask-image:linear-gradient(to_bottom,black,transparent)]" />
        <span aria-hidden="true" className="ghost-type pointer-events-none absolute -right-6 -bottom-8 font-display text-[clamp(110px,22vw,320px)] leading-none font-bold tracking-[-0.05em] whitespace-nowrap select-none">
          {agent.name}
        </span>
        <div className="relative mx-auto max-w-[1200px] px-4 pt-10 pb-14 sm:px-6 sm:pt-14">
      <nav aria-label="Breadcrumb" className="font-mono text-[12px] text-fg-subtle">
        <Link href="/marketplace" className="hover:text-fg">
          Marketplace
        </Link>
        <span className="px-2">/</span>
        <span className="text-fg-muted">{agent.name}</span>
      </nav>

      <header className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div>
          <div className="flex flex-wrap items-end gap-6">
            <span className="agent-bob">
              <AgentGlyph id={agent.id} size={140} />
            </span>
            <div>
              <h1 className="font-display text-[clamp(48px,7vw,96px)] leading-[0.9] font-semibold tracking-[-0.05em]">{agent.name}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-fg-muted">
                {agent.category} agent
                <span className="text-fg-subtle">·</span>
                operated by Merx Agent
              </p>
            </div>
          </div>
          <p className="mt-8 font-display text-[24px] leading-snug font-medium tracking-[-0.02em] text-fg text-pretty">{agent.tagline}</p>
          <p className="mt-3 max-w-2xl leading-relaxed text-fg-muted text-pretty">{agent.description}</p>
          <div className="mt-6 flex flex-wrap gap-2">
            {agent.skills.map((s) => (
              <a key={s.id} href={`#${s.id}`} className="rounded-full border border-line px-3 py-1 text-[13px] text-fg-muted hover:border-line-strong hover:text-fg">
                {s.name}
              </a>
            ))}
          </div>
        </div>

        <aside className="h-fit border border-line bg-canvas/80 p-5 backdrop-blur lg:mt-16">
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-fg-subtle">Payments</dt>
              <dd className={live.enabled ? "text-ice" : "text-amber"}>{live.enabled ? "Open" : "Temporarily unavailable"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-fg-subtle">Pay-to address</dt>
              <dd className="font-mono text-[13px]" title={live.payTo ?? undefined}>
                {live.payTo ? shortHex(live.payTo) : "set when payments open"}
              </dd>
            </div>
            {ERC8004_AGENT_IDS[agent.id] !== undefined && (
              <div className="flex justify-between gap-4">
                <dt className="text-fg-subtle">ERC-8004 identity</dt>
                <dd className="font-mono text-[13px]">
                  <a
                    href={`${ROBINHOOD_CHAIN.explorerUrl}/token/${ERC8004_IDENTITY_REGISTRY}/instance/${ERC8004_AGENT_IDS[agent.id]}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:text-signal"
                  >
                    #{ERC8004_AGENT_IDS[agent.id]} ↗
                  </a>
                </dd>
              </div>
            )}
            <div className="flex justify-between gap-4">
              <dt className="text-fg-subtle">Accepts</dt>
              <dd className="font-mono text-[13px]">USDG</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-fg-subtle">Network</dt>
              <dd className="font-mono text-[13px]">{ROBINHOOD_CHAIN.name}</dd>
            </div>
          </dl>
          <p className="mt-5 border-t border-line pt-4 text-xs leading-relaxed text-fg-subtle">
            Every payment is a public USDG transfer to the pay-to address, so you can check each one on the explorer yourself instead of
            trusting numbers we report.
          </p>
          {settlements && (
            <a
              href={settlements}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 block rounded-lg border border-line px-3 py-2 text-center text-xs text-fg-muted hover:text-fg"
            >
              View payments on the explorer ↗
            </a>
          )}
        </aside>
      </header>
        </div>
      </div>

      <section className="mt-10 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6" aria-labelledby="ratings">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="ratings" className="text-lg font-semibold tracking-tight">
            Ratings
          </h2>
          <p className="font-mono text-[13px] text-fg-muted">
            {ratings.average === null ? "no ratings yet" : `★ ${ratings.average.toFixed(1)} · ${ratings.count} ${ratings.count === 1 ? "rating" : "ratings"}`}
          </p>
        </div>
        <p className="mt-1 text-sm text-fg-muted">Only buyers with a settled payment can rate a call, and every rating links to the payment behind it.</p>
        {ratings.recent.length > 0 && (
          <ul className="mt-4 divide-y divide-line">
            {ratings.recent.map((r) => (
              <li key={r.tx} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2.5 text-sm">
                <span className="font-mono text-signal" aria-label={`${r.score} of 5`}>
                  {"★".repeat(r.score)}
                  <span className="text-fg-subtle">{"★".repeat(5 - r.score)}</span>
                </span>
                <span className="min-w-0 flex-1 text-fg-muted">{r.comment || <span className="text-fg-subtle">No comment</span>}</span>
                <a href={explorerTxUrl(ROBINHOOD, r.tx)} target="_blank" rel="noopener noreferrer" className="font-mono text-[11px] text-fg-subtle hover:text-fg">
                  {shortHex(r.rater)} · paid {shortHex(r.tx, 6, 4)} ↗
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mt-14">
        <h2 className="text-xl font-semibold tracking-tight">
          Skills <span className="font-normal text-fg-subtle">{agent.skills.length}</span>
        </h2>
        <div className="mt-5 space-y-5">
          {agent.skills.map((skill) => (
            <SkillSection key={skill.id} agent={agent} skill={skill} liveEnabled={live.enabled} stats={stats[`${agent.id}/${skill.id}`]} />
          ))}
        </div>
      </div>
    </Container>
  );
}
