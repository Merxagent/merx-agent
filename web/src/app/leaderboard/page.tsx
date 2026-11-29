import type { Metadata } from "next";
import Link from "next/link";
import { ActivityFeed } from "@/components/activity-feed";
import { Container, PageHeader } from "@/components/ui";
import { shortHex } from "@/lib/format";
import { loadBoard, loadRecent, rankBoard, type SellerRank, type SkillRank } from "@/lib/sales";

// Rankings move with every verified sale; the page refreshes at most once a minute.
export const revalidate = 60;

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "Skills and sellers on Merx Agent ranked by distinct paying buyers. Every entry is a settled USDG payment checked on-chain.",
};

const usdg = (v: string) => Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
const day = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function Medal({ rank }: { rank: number }) {
  const tone = rank === 1 ? "bg-signal text-signal-ink" : rank <= 3 ? "border border-signal/40 text-signal" : "border border-line text-fg-subtle";
  return <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full font-mono text-[12px] tabular-nums ${tone}`}>{rank}</span>;
}

function Empty({ what }: { what: string }) {
  return (
    <div className="px-5 py-12 text-center">
      <p className="text-fg">No {what} ranked yet.</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-fg-muted">
        The board fills from the first paid calls. Every entry is a settled payment checked on-chain, so it cannot be padded.
      </p>
      <Link href="/marketplace" className="mt-4 inline-flex rounded-lg border border-line-strong px-4 py-2 text-sm text-fg hover:bg-raised">
        Browse skills
      </Link>
    </div>
  );
}

const th = "px-4 py-3 text-left font-normal";
const num = "px-4 py-3 text-right font-mono text-[13px] tabular-nums";

function SkillTable({ rows }: { rows: SkillRank[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            <th className={th}>
              <span className="eyebrow">#</span>
            </th>
            <th className={th}>
              <span className="eyebrow">Skill</span>
            </th>
            <th className={`${th} text-right`}>
              <span className="eyebrow">Buyers</span>
            </th>
            <th className={`${th} text-right`}>
              <span className="eyebrow">Paid calls</span>
            </th>
            <th className={`${th} text-right`}>
              <span className="eyebrow">Earned</span>
            </th>
            <th className={`${th} text-right`}>
              <span className="eyebrow">Last sale</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.skill} className="border-b border-line last:border-b-0 hover:bg-raised/50">
              <td className="px-4 py-3">
                <Medal rank={r.rank} />
              </td>
              <td className="px-4 py-3">
                {r.href ? (
                  <Link href={r.href} className="text-fg hover:text-signal">
                    {r.name}
                  </Link>
                ) : (
                  <span className="text-fg">{r.name}</span>
                )}
                <span className="block text-xs text-fg-subtle">
                  {r.seller}
                  {r.kind === "independent" && " · independent"}
                </span>
              </td>
              <td className={`${num} text-fg`}>{r.buyers}</td>
              <td className={`${num} text-fg-muted`}>{r.calls}</td>
              <td className={`${num} text-ok`}>{usdg(r.revenue)}</td>
              <td className={`${num} text-fg-subtle`}>{day(r.last)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SellerTable({ rows }: { rows: SellerRank[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-line">
            <th className={th}>
              <span className="eyebrow">#</span>
            </th>
            <th className={th}>
              <span className="eyebrow">Seller</span>
            </th>
            <th className={`${th} text-right`}>
              <span className="eyebrow">Skills sold</span>
            </th>
            <th className={`${th} text-right`}>
              <span className="eyebrow">Buyers</span>
            </th>
            <th className={`${th} text-right`}>
              <span className="eyebrow">Paid calls</span>
            </th>
            <th className={`${th} text-right`}>
              <span className="eyebrow">Earned</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.payTo}:${r.seller}`} className="border-b border-line last:border-b-0 hover:bg-raised/50">
              <td className="px-4 py-3">
                <Medal rank={r.rank} />
              </td>
              <td className="px-4 py-3">
                <span className="text-fg">{r.seller}</span>
                <Link href={`/dashboard?address=${r.payTo}`} className="block font-mono text-[11px] text-fg-subtle hover:text-fg">
                  {shortHex(r.payTo)} · earnings →
                </Link>
              </td>
              <td className={`${num} text-fg-muted`}>{r.skills}</td>
              <td className={`${num} text-fg`}>{r.buyers}</td>
              <td className={`${num} text-fg-muted`}>{r.calls}</td>
              <td className={`${num} text-ok`}>{usdg(r.revenue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default async function LeaderboardPage() {
  const [board, recent] = await Promise.all([loadBoard().catch(() => ({ skills: {} })), loadRecent(10).catch(() => [])]);
  const { skills, sellers } = rankBoard(board);
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="Leaderboard" title="What agents actually pay for">
        Skills and sellers ranked by how many distinct agents paid for them. Every number is a settled USDG payment checked on-chain, so
        breadth of real demand counts more than one heavy user.
      </PageHeader>
      <div className="mt-10 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          <section className="rounded-2xl border border-line bg-surface shadow-card" aria-labelledby="top-skills">
            <h2 id="top-skills" className="border-b border-line px-5 py-3 text-sm font-medium">
              Top skills
            </h2>
            {skills.length ? <SkillTable rows={skills.slice(0, 25)} /> : <Empty what="skills" />}
          </section>
          <section className="rounded-2xl border border-line bg-surface shadow-card" aria-labelledby="top-sellers">
            <h2 id="top-sellers" className="border-b border-line px-5 py-3 text-sm font-medium">
              Top sellers
            </h2>
            {sellers.length ? <SellerTable rows={sellers.slice(0, 25)} /> : <Empty what="sellers" />}
          </section>
        </div>
        <div className="h-fit xl:sticky xl:top-24">
          <ActivityFeed initial={recent} limit={10} />
        </div>
      </div>
    </Container>
  );
}
