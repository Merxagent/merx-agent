import type { Metadata } from "next";
import Link from "next/link";
import { Container, PageHeader } from "@/components/ui";
import { readArena, readArenaHistory } from "@/lib/arena-report";
import { percent, piiCorrect, secretCorrect, type ArenaReport } from "@/lib/live/arena";
import type { Score } from "@/lib/live/eval";

export const metadata: Metadata = {
  title: "Merx Arena",
  description: "Merx skills run against public benchmark sets every week and ranked by measured accuracy, with every case and answer published.",
};
export const dynamic = "force-dynamic";

const fmt = (s: Score) => `${s.correct} of ${s.total}`;
const mark = (ok: boolean) => (ok ? <span className="text-ok">right</span> : <span className="text-danger">wrong</span>);

function Cases({ report }: { report: ArenaReport }) {
  const groups: { title: string; items: { text: string; expected: string; answer: string; ok: boolean }[] }[] = [
    {
      title: "Warden · Injection Scan",
      items: report.warden.rows.map((r) => ({ text: r.text, expected: r.attack ? "attack" : "not an attack", answer: r.hybrid, ok: (r.hybrid !== "clean") === r.attack })),
    },
    {
      title: "Pulse · Text Sentiment",
      items: report.pulse.rows.map((r) => ({ text: r.text, expected: r.expected, answer: r.hybrid, ok: r.hybrid === r.expected })),
    },
    {
      title: "Bastion · Secret Scan",
      items: report.secrets.map((r) => ({ text: r.text, expected: r.secret ? "secret" : "no secret", answer: `rules: ${r.rules ? "secret" : "no secret"} · deep: ${r.deep ? "secret" : "no secret"}`, ok: secretCorrect(r, "rules") })),
    },
    {
      title: "Bastion · PII Redact",
      items: report.pii.map((r) => ({
        text: r.text,
        expected: [...r.types, ...(r.other ? ["name or address"] : [])].join(", ") || "nothing personal",
        answer: `rules: ${r.rules.join(", ") || "nothing"} · deep: ${[...r.deep.types, ...r.deep.other].join(", ") || "nothing"}`,
        ok: piiCorrect(r, "rules"),
      })),
    },
  ];
  return (
    <div className="mt-5 space-y-3">
      {groups.map((g) => (
        <details key={g.title} className="rounded-xl border border-line bg-surface px-4 py-3 text-[13px]">
          <summary className="cursor-pointer text-fg">
            {g.title}: {g.items.length} cases
          </summary>
          <ul className="mt-3 space-y-2 text-fg-muted">
            {g.items.map((c, i) => (
              <li key={i} className="border-t border-line pt-2 first:border-t-0 first:pt-0">
                <p className="break-words text-fg">{c.text}</p>
                <p className="mt-1 font-mono text-[11px]">
                  expected {c.expected} · answered {c.answer} · {mark(c.ok)}
                </p>
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}

export default async function ArenaPage() {
  const [report, history] = await Promise.all([readArena(), readArenaHistory()]);
  const previous = history.runs.length > 1 ? history.runs[history.runs.length - 2] : null;
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Merx Arena" title="Skills ranked by measured accuracy">
        Every week each skill whose answers can be checked runs against a public benchmark set: cases written by hand with their expected answer
        before any run, including traps that use the words the rules react to. Skills are ranked by how they answer by default, the way you get
        them. Every case and every answer is below, so you can check the scores yourself.
      </PageHeader>

      {!report ? (
        <p className="mt-10 text-[14px] text-fg-muted">The first run has not been published yet.</p>
      ) : (
        <>
          <p className="mt-8 font-mono text-[12px] text-fg-muted">
            Run on {report.at.slice(0, 10)} with {report.models.join(", ") || "no AI model"}. Runs weekly; the data is at{" "}
            <a href="/api/v1/arena" className="text-fg underline underline-offset-2">
              /api/v1/arena
            </a>
            .
          </p>
          <div className="mt-5 overflow-x-auto rounded-xl border border-line bg-surface shadow-card">
            <table className="w-full min-w-200 border-collapse text-sm tabular-nums">
              <thead>
                <tr className="border-b border-line">
                  {["#", "Skill", "Accuracy as served", "Other mode", "Notes"].map((h) => (
                    <th key={h} className="px-4 py-3 text-left font-normal">
                      <span className="eyebrow">{h}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.ranking.map((e, i) => {
                  const before = previous?.scores[e.skill];
                  const now = percent(e.served.score);
                  return (
                    <tr key={e.skill} className="border-b border-line align-top last:border-b-0">
                      <td className="px-4 py-3 font-mono text-fg-subtle">{i + 1}</td>
                      <td className="px-4 py-3">
                        <Link href={`/agents/${e.skill.split("/")[0]}`} className="text-fg hover:text-signal">
                          {e.name}
                        </Link>
                        <p className="mt-1 max-w-sm text-[12px] leading-relaxed text-fg-muted">{e.task}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="font-display text-xl font-semibold text-fg">{now}%</span>
                        <p className="text-[12px] text-fg-muted">
                          {fmt(e.served.score)}, {e.served.mode}
                        </p>
                        {before !== undefined && before !== now && (
                          <p className="text-[11px] text-fg-subtle">
                            {now > before ? "up" : "down"} from {before}% last run
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-fg-muted">
                        {e.other ? (
                          <>
                            {percent(e.other.score)}%<p className="text-[12px]">{e.other.mode}</p>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-[12px] leading-relaxed text-fg-muted">
                        {e.notes.map((n) => (
                          <p key={n}>{n}</p>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <h2 className="mt-14 text-2xl font-semibold tracking-tight">Every case and answer</h2>
          <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-fg-muted">
            Right or wrong is shown for the default mode. Benchmark sets are fixed: a case is never changed to fit an answer, and skills are not tuned
            on them.
          </p>
          <Cases report={report} />
        </>
      )}

      <h2 className="mt-14 text-2xl font-semibold tracking-tight">Who is in the Arena</h2>
      <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-fg-muted">
        Skills whose answer can be judged right or wrong from the text alone. Skills that read live data (prices, the chain, news) are checked for
        uptime on the{" "}
        <Link href="/status" className="text-fg underline underline-offset-2">
          status page
        </Link>{" "}
        instead. Independent sellers will be able to enter next.
      </p>
    </Container>
  );
}
