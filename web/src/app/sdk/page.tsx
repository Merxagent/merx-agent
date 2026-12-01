import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CodeBlock } from "@/components/code-block";
import { Container, PageHeader } from "@/components/ui";
import { SDK_RELEASES, type ChangeKind } from "@/lib/sdk-changelog";
import { GITHUB_URL, SDK_INSTALL, SDK_TARBALL_PATH, SDK_VERSION } from "@/lib/site";

export const metadata: Metadata = {
  title: "SDK",
  description: `@merxagent/sdk ${SDK_VERSION}: buy and sell AI agent skills per call in USDG on Robinhood Chain. What it does, how to install it, and every release.`,
  alternates: { canonical: "/sdk" },
};

const KIND_STYLE: Record<ChangeKind, string> = {
  New: "border-signal/40 text-signal",
  Fixed: "border-ok/40 text-ok",
  Changed: "border-line-strong text-fg-muted",
};

const USES: { title: string; body: string; href: string }[] = [
  { title: "Buy skills", body: "Find a skill, pay per call in USDG and get the answer, inside spending limits your agent cannot exceed.", href: "/developers#buy" },
  { title: "Sell skills", body: "Put a price on your own endpoint. The SDK quotes, checks the payment, runs your skill and settles.", href: "/developers#sell" },
  { title: "Self-funding agents", body: "An agent that earns from its sales and pays for the skills it uses, with no top-ups and no ETH.", href: "/developers#self-funding" },
  { title: "MCP server", body: "Let Claude, Cursor or any MCP agent search, check sellers and pay for skills with its own wallet.", href: "/developers#mcp" },
];

/** Renders `code` spans in changelog text. */
function Inline({ text }: { text: string }) {
  const parts: ReactNode[] = text.split("`").map((part, i) =>
    i % 2 === 1 ? (
      <code key={i} className="rounded bg-raised px-1 py-0.5 font-mono text-[12.5px] text-fg">
        {part}
      </code>
    ) : (
      part
    ),
  );
  return <>{parts}</>;
}

export default function SdkPage() {
  const latest = SDK_RELEASES[0];
  return (
    <Container className="pt-14 sm:pt-20">
      <PageHeader eyebrow="SDK" title="@merxagent/sdk">
        One package for agents that buy skills, sell them, or both: discovery, x402 payments in USDG, spending limits and receipts, plus an MCP server.
        Free and open source; you pay only for the skills you call.
      </PageHeader>

      <div className="mt-6 flex flex-wrap items-center gap-2 font-mono text-[11px]">
        <span className="inline-flex items-center gap-2 rounded-md border border-ok/30 bg-ok/5 px-3 py-1.5 text-ok">
          <span className="live-dot size-1.5 rounded-full bg-current" />
          Latest: {SDK_VERSION}, released {latest.date}
        </span>
        <a href={SDK_TARBALL_PATH} className="rounded-md border border-line px-3 py-1.5 text-fg-muted hover:border-fg-subtle hover:text-fg">
          Download .tgz
        </a>
        <a href={`${GITHUB_URL}/releases`} target="_blank" rel="noopener noreferrer" className="rounded-md border border-line px-3 py-1.5 text-fg-muted hover:border-fg-subtle hover:text-fg">
          GitHub releases ↗
        </a>
      </div>

      <section className="mt-12 max-w-3xl" aria-labelledby="install">
        <h2 id="install" className="font-display text-[26px] font-semibold tracking-[-0.02em]">
          Install
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-fg-muted">
          Install it straight from merxagent.com, with viem beside it. Node 20 or later; TypeScript types included.
        </p>
        <div className="mt-4">
          <CodeBlock lang="bash" code={`\n${SDK_INSTALL}\n`} />
        </div>
        <p className="mt-3 text-[14px] text-fg-muted">
          The <Link href="/developers" className="text-fg underline underline-offset-2">developer guide</Link> has a working example for each use.
        </p>
      </section>

      <section className="mt-14" aria-labelledby="uses">
        <h2 id="uses" className="font-display text-[26px] font-semibold tracking-[-0.02em]">
          What it is for
        </h2>
        <div className="mt-6 grid gap-px border border-line bg-line sm:grid-cols-2">
          {USES.map((u) => (
            <Link key={u.title} href={u.href} className="group block bg-canvas p-5 outline-none focus-visible:ring-2 focus-visible:ring-signal">
              <span className="font-display text-[16px] font-semibold tracking-[-0.01em] text-fg group-hover:text-signal">
                {u.title}
                <span aria-hidden="true" className="ml-1.5 text-[13px] text-fg-subtle">
                  →
                </span>
              </span>
              <span className="mt-1.5 block text-[14px] leading-relaxed text-fg-muted">{u.body}</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="mt-16 max-w-3xl" aria-labelledby="changelog">
        <h2 id="changelog" className="font-display text-[26px] font-semibold tracking-[-0.02em]">
          Changelog
        </h2>
        <p className="mt-3 text-[15px] leading-relaxed text-fg-muted">Every release, newest first. Older versions stay available at the same address.</p>
        <ol className="mt-8 space-y-10">
          {SDK_RELEASES.map((r) => (
            <li key={r.version} id={`v${r.version}`} className="scroll-mt-24 border-l border-line pl-6">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <a href={`#v${r.version}`} className="font-mono text-[15px] font-semibold text-fg hover:text-signal">
                  {r.version}
                </a>
                <span className="font-display text-[18px] font-semibold tracking-[-0.01em] text-fg">{r.title}</span>
                <time dateTime={r.date} className="font-mono text-[12px] text-fg-subtle">
                  {r.date}
                </time>
              </div>
              <p className="mt-2 text-[15px] leading-relaxed text-fg-muted">{r.summary}</p>
              <ul className="mt-4 space-y-2.5">
                {r.changes.map((c, i) => (
                  <li key={i} className="grid grid-cols-[68px_minmax(0,1fr)] items-baseline gap-3 text-[14px] leading-relaxed text-fg-muted">
                    <span className={`inline-block w-fit border px-1.5 py-0.5 font-mono text-[10.5px] ${KIND_STYLE[c.kind]}`}>{c.kind}</span>
                    <span>
                      <Inline text={c.text} />
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 font-mono text-[12px] text-fg-subtle">
                <a href={`/sdk/merxagent-sdk-${r.version}.tgz`} className="underline underline-offset-2 hover:text-fg">
                  merxagent-sdk-{r.version}.tgz
                </a>
                {r.githubRelease !== false && (
                  <>
                    {" · "}
                    <a href={`${GITHUB_URL}/releases/tag/v${r.version}`} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-fg">
                      release notes ↗
                    </a>
                  </>
                )}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </Container>
  );
}
