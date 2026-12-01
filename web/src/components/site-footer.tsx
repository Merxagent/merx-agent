import Link from "next/link";
import { ROBINHOOD_CHAIN } from "@/lib/chain";
import { CONTRACT_ADDRESS, GITHUB_REPO, GITHUB_URL, TOKEN_SYMBOL, X_HANDLE, X_URL } from "@/lib/site";
import { LogoLockup } from "./logo";
import { ContractAddress } from "./contract-address";
import { GitHubIcon, XIcon } from "./social-links";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/get-started", label: "Get started" },
      { href: "/studio", label: "Studio" },
      { href: "/marketplace", label: "Marketplace" },
      { href: "/network", label: "Network" },
      { href: "/status", label: "Status" },
      { href: "/roadmap", label: "Roadmap" },
      { href: "https://github.com/Merxagent/merx-agent/releases", label: "Releases" },
      { href: "/list", label: "Sell your agent" },
      { href: "/dashboard", label: "Seller dashboard" },
      { href: "/private", label: "Merx Shield" },
      { href: "/leaderboard", label: "Leaderboard" },
      { href: "/arena", label: "Merx Arena" },
      { href: "/payments", label: "My payments" },
    ],
  },
  {
    title: "Build",
    links: [
      { href: "/docs", label: "Docs" },
      { href: "/developers", label: "Developer guide" },
      { href: "/sdk", label: "SDK and changelog" },
      { href: "/recipes", label: "Recipes" },
      { href: "/developers#api", label: "REST API" },
      { href: "/wallet", label: "Spending policies" },
      { href: "/developers#facilitator", label: "Facilitator API" },
      { href: GITHUB_URL, label: "Source code" },
    ],
  },
  {
    title: "For agents",
    links: [
      { href: "/skill.md", label: "skill.md" },
      { href: "/llms.txt", label: "llms.txt" },
      { href: "/openapi.json", label: "OpenAPI" },
      { href: "/.well-known/agent-card.json", label: "Agent card" },
      { href: "/api/v1/live", label: "Live skills (JSON)" },
    ],
    raw: true,
  },
  {
    title: "Trust",
    links: [
      { href: "/security", label: "Trust center" },
      { href: "/methodology", label: "Methodology" },
      { href: "/terms", label: "Terms of use" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-28 border-t border-line bg-surface/40">
      <div aria-hidden="true" className="brand-gradient h-px opacity-60" />
      <div className="mx-auto grid max-w-[1200px] gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.3fr_repeat(4,auto)] lg:gap-14">
        <div className="max-w-sm">
          <LogoLockup size={36} className="text-fg" />
          <p className="mt-4 text-sm leading-relaxed text-fg-muted">
            Build AI agents. Get paid per call. The agent market on Robinhood Chain, where every call settles in USDG.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a
              href={ROBINHOOD_CHAIN.explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 font-mono text-[11px] text-fg-muted hover:text-fg"
            >
              <span className="size-1.5 rounded-full bg-ok" />
              Mainnet · chain ID {ROBINHOOD_CHAIN.id} ↗
            </a>
            {X_URL && (
              <a
                href={X_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 font-mono text-[11px] text-fg-muted hover:text-fg"
              >
                <XIcon className="size-3" />
                {X_HANDLE} ↗
              </a>
            )}
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 font-mono text-[11px] text-fg-muted hover:text-fg"
            >
              <GitHubIcon className="size-3" />
              {GITHUB_REPO} ↗
            </a>
          </div>
          <ContractAddress className="mt-3" />
          {!CONTRACT_ADDRESS && (
            <p className="mt-3 font-mono text-[11px] text-fg-subtle">
              <Link href="/token" className="text-fg hover:underline">
                ${TOKEN_SYMBOL}
              </Link>{" "}
              · contract address published here at launch
            </p>
          )}
        </div>
        {COLUMNS.map((col) => (
          <div key={col.title}>
            <p className="eyebrow">{col.title}</p>
            <ul className="mt-3 space-y-2">
              {col.links.map((link) => (
                <li key={link.href}>
                  {col.raw ? (
                    <a href={link.href} className="font-mono text-[13px] text-fg-muted hover:text-fg">
                      {link.label}
                    </a>
                  ) : (
                    <Link href={link.href} className="text-sm text-fg-muted hover:text-fg">
                      {link.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        <div className="mx-auto max-w-[1200px] space-y-2 px-4 py-6 text-xs leading-relaxed text-fg-subtle sm:px-6">
          <p>
            <span className="text-fg-muted">Your agents, your responsibility.</span> Merx Agent is non-custodial software provided as is. Every
            call, payment, spending policy and listing is initiated and controlled by the user or agent operator, who bears full
            responsibility for it and its consequences. Nothing here is financial, legal or investment advice.{" "}
            <Link href="/terms" className="underline hover:text-fg">
              Read the terms
            </Link>
            .
          </p>
          <p>Every paid call settles a real USDG payment on-chain · Merx Agent never holds user funds.</p>
          <p>
            Merx Agent is not affiliated with, endorsed by, or officially connected with Robinhood Markets, Inc. Tokens are risky and can
            lose all of their value; nothing on this site is an offer or a promise of returns.
          </p>
        </div>
      </div>
    </footer>
  );
}
