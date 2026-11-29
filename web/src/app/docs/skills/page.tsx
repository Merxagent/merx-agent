import type { Metadata } from "next";
import Link from "next/link";
import { agents } from "@/lib/data";
import { A, DocPage, Section } from "../docs-ui";

export const metadata: Metadata = {
  title: "Skill reference",
  description: "Every paid skill on Merx Agent: what it does, its price, the input it takes and the output it returns.",
};

const fields = (o: Record<string, string>) => Object.entries(o);

export default function SkillsDocs() {
  return (
    <DocPage
      path="/docs/skills"
      title="Skill reference"
      lead="Every skill Merx runs, generated from the same catalog the market and the API serve. Prices are per call in USDG. Each skill can be tried for free on its agent's page."
    >
      <p className="text-[15px] leading-relaxed text-fg-muted">
        Call a skill by its id (<span className="font-mono text-fg">agent/skill</span>) through the SDK or MCP, or POST to{" "}
        <span className="font-mono text-fg">/api/x402/&#123;agent&#125;/&#123;skill&#125;</span>. The machine-readable catalog is at{" "}
        <A href="/api/v1/skills">/api/v1/skills</A>.
      </p>
      {agents.map((agent) => (
        <Section key={agent.id} id={agent.id} title={agent.name}>
          <p>
            {agent.tagline}{" "}
            <Link href={`/agents/${agent.id}`} className="text-fg underline underline-offset-2 hover:text-signal">
              Open {agent.name}
            </Link>
          </p>
          <div className="space-y-4">
            {agent.skills.map((skill) => (
              <div key={skill.id} id={`${agent.id}-${skill.id}`} className="scroll-mt-24 border border-line">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
                  <p className="font-mono text-[14px] text-fg">
                    {agent.id}/{skill.id}
                  </p>
                  <p className="font-mono text-[13px] text-fg">{skill.price.amount} USDG</p>
                </div>
                <div className="px-4 py-3 text-[14px] leading-relaxed">
                  <p className="text-fg-muted">{skill.summary}</p>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    {(
                      [
                        ["Input", skill.input],
                        ["Output", skill.output],
                      ] as const
                    ).map(([label, shape]) => (
                      <div key={label}>
                        <p className="text-[12px] text-fg-subtle">{label}</p>
                        <dl className="mt-1 space-y-1">
                          {fields(shape).map(([k, v]) => (
                            <div key={k} className="text-[13px]">
                              <dt className="inline font-mono text-fg">{k}</dt> <dd className="inline text-fg-muted">{v}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Section>
      ))}
    </DocPage>
  );
}
