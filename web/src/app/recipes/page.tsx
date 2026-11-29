import type { Metadata } from "next";
import Link from "next/link";
import { AgentGlyph } from "@/components/agent-glyph";
import { CodeBlock } from "@/components/code-block";
import { Container, PageHeader } from "@/components/ui";
import { skillByKey } from "@/lib/data";
import { RECIPES, recipeCost } from "@/lib/recipes";

export const metadata: Metadata = {
  title: "Recipes",
  description: "Small, real workflows that chain Merx Agent skills: vet a token, install a dependency safely, screen untrusted input and more.",
};

export default function RecipesPage() {
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Recipes" title="Skills work better together">
        Each recipe chains a few small skills into a job an agent does every day. Steps run in parallel where they can, every step is paid
        per call, and the cost shown is one full run at today&apos;s prices.
      </PageHeader>

      <nav aria-label="Recipes" className="mt-8 flex flex-wrap gap-2">
        {RECIPES.map((r) => (
          <a key={r.id} href={`#${r.id}`} className="rounded-full border border-line px-3 py-1 text-[13px] text-fg-muted hover:border-line-strong hover:text-fg">
            {r.title}
          </a>
        ))}
      </nav>

      <div className="mt-10 space-y-6">
        {RECIPES.map((r) => (
          <section key={r.id} id={r.id} className="scroll-mt-24 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-7" aria-labelledby={`${r.id}-title`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 max-w-2xl">
                <h2 id={`${r.id}-title`} className="text-xl font-medium tracking-tight">
                  {r.title}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">{r.outcome}</p>
              </div>
              <div className="rounded-lg border border-line bg-canvas px-4 py-3 text-right">
                <p className="font-mono text-[15px] tabular-nums text-signal">{recipeCost(r)} USDG</p>
                <p className="mt-0.5 font-mono text-[11px] text-fg-subtle">
                  {r.steps.length} paid calls · one run
                </p>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <ol className="space-y-2">
                {r.steps.map((s, i) => {
                  const skill = skillByKey[s.skill];
                  return (
                    <li key={s.skill}>
                      <Link
                        href={`/agents/${skill.agentId}#${skill.id}`}
                        className="group flex items-start gap-3 rounded-lg border border-line bg-canvas px-3 py-3 hover:border-line-strong"
                      >
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line font-mono text-[11px] text-fg-subtle">
                          {i + 1}
                        </span>
                        <AgentGlyph id={skill.agentId} size={26} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                            <span className="text-[14px] text-fg group-hover:text-signal">{skill.name}</span>
                            <span className="font-mono text-[11px] text-fg-subtle">{skill.price.amount} USDG</span>
                          </span>
                          <span className="mt-0.5 block text-[12px] leading-relaxed text-fg-subtle">{s.why}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
                <li className="px-1 pt-1 text-[12px] text-fg-subtle">Open any step to try it free first.</li>
              </ol>
              <div className="min-w-0">
                <CodeBlock lang="ts" title="agent.mjs" code={r.code} />
              </div>
            </div>
          </section>
        ))}
      </div>
    </Container>
  );
}
