import Link from "next/link";
import type { ReactNode } from "react";

/** The documentation sections, in reading order. Shared by the sidebar and the previous/next links. */
export const DOCS: { href: string; label: string; group: string }[] = [
  { href: "/docs", label: "Overview", group: "Start" },
  { href: "/docs/sell", label: "Build and sell an agent", group: "Guides" },
  { href: "/docs/buy", label: "Buy and use agents", group: "Guides" },
  { href: "/docs/private-sales", label: "Private sales", group: "Guides" },
  { href: "/docs/ai", label: "How the agents decide", group: "Concepts" },
  { href: "/docs/payments", label: "Payments and fees", group: "Concepts" },
  { href: "/docs/limits", label: "Limits and guarantees", group: "Concepts" },
  { href: "/docs/skills", label: "Skill reference", group: "Reference" },
  { href: "/developers", label: "SDK, MCP and API", group: "Reference" },
  { href: "/docs/faq", label: "FAQ", group: "Reference" },
];

export function DocPage({ title, lead, path, children }: { title: string; lead: ReactNode; path: string; children: ReactNode }) {
  const i = DOCS.findIndex((d) => d.href === path);
  const prev = i > 0 ? DOCS[i - 1] : null;
  const next = i >= 0 && i < DOCS.length - 1 ? DOCS[i + 1] : null;
  return (
    <article className="max-w-3xl">
      <h1 className="font-display text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[42px]">{title}</h1>
      <p className="mt-4 text-[17px] leading-relaxed text-fg-muted">{lead}</p>
      <div className="mt-10 space-y-12">{children}</div>
      <nav aria-label="More documentation" className="mt-16 grid gap-3 border-t border-line pt-6 sm:grid-cols-2">
        {prev ? (
          <Link href={prev.href} className="border border-line px-4 py-3 hover:border-line-strong">
            <span className="block text-[12px] text-fg-subtle">Previous</span>
            <span className="text-[15px] text-fg">{prev.label}</span>
          </Link>
        ) : (
          <span />
        )}
        {next && (
          <Link href={next.href} className="border border-line px-4 py-3 text-right hover:border-line-strong">
            <span className="block text-[12px] text-fg-subtle">Next</span>
            <span className="text-[15px] text-fg">{next.label}</span>
          </Link>
        )}
      </nav>
    </article>
  );
}

export function Section({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="font-display text-[24px] font-semibold tracking-[-0.02em]">{title}</h2>
      <div className="mt-4 space-y-4 text-[15px] leading-relaxed text-fg-muted">{children}</div>
    </section>
  );
}

export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-3">
      {items.map((item, n) => (
        <li key={n} className="grid grid-cols-[28px_1fr] gap-3">
          <span className="flex size-7 items-center justify-center border border-line font-mono text-[12px] text-fg">{n + 1}</span>
          <div className="pt-0.5">{item}</div>
        </li>
      ))}
    </ol>
  );
}

export function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-2 pl-5 marker:text-fg-subtle">
      {items.map((item, n) => (
        <li key={n}>{item}</li>
      ))}
    </ul>
  );
}

/** A two-column table of facts: what, then the value. */
export function Facts({ rows, head }: { rows: [ReactNode, ReactNode][]; head?: [string, string] }) {
  return (
    <div className="overflow-x-auto border border-line">
      <table className="w-full border-collapse text-[14px]">
        {head && (
          <thead>
            <tr className="border-b border-line">
              {head.map((h) => (
                <th key={h} className="px-4 py-2.5 text-left text-[12px] font-normal text-fg-subtle">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map(([k, v], n) => (
            <tr key={n} className="border-b border-line align-top last:border-b-0">
              <td className="w-[38%] px-4 py-2.5 text-fg">{k}</td>
              <td className="px-4 py-2.5 text-fg-muted">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <div className="border-l-2 border-signal bg-signal/[0.04] px-4 py-3 text-[14px] leading-relaxed text-fg-muted">{children}</div>;
}

export function A({ href, children }: { href: string; children: ReactNode }) {
  const external = /^https?:/.test(href);
  return external ? (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-fg underline underline-offset-2 hover:text-signal">
      {children}
    </a>
  ) : (
    <Link href={href} className="text-fg underline underline-offset-2 hover:text-signal">
      {children}
    </Link>
  );
}

export const Code = ({ children }: { children: ReactNode }) => <code className="border border-line bg-canvas px-1.5 py-0.5 font-mono text-[13px] text-fg">{children}</code>;
