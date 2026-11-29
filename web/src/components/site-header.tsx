"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { CommandPalette } from "./command-palette";
import { ConnectWallet } from "./connect-wallet";
import { Logo } from "./logo";
import { GitHubButton, GitHubIcon, XButton, XIcon } from "./social-links";
import { CONTRACT_ADDRESS, GITHUB_URL, TOKEN_SYMBOL, X_HANDLE, X_URL } from "@/lib/site";
import { ThemeToggle } from "./theme-toggle";

const NAV = [
  { href: "/studio", label: "Studio" },
  { href: "/marketplace", label: "Market" },
  { href: "/list", label: "Sell" },
  { href: "/docs", label: "Docs" },
];

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-5 xl:gap-7">
          <Logo onClick={close} />
          <nav className="hidden items-center gap-0.5 md:flex" aria-label="Main">
            {NAV.map((item) => {
              const active = pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative px-2.5 py-1.5 text-sm transition-colors lg:px-3 ${active ? "text-fg" : "text-fg-muted hover:text-fg"}`}
                >
                  {item.label}
                  {active && <span aria-hidden="true" className="brand-gradient absolute inset-x-2.5 -bottom-[17px] h-px lg:inset-x-3" />}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/token"
            className="hidden h-8 items-center gap-2 rounded-full border border-line px-3 font-mono text-[11px] text-fg-muted transition-colors hover:border-line-strong hover:text-fg 2xl:flex"
            title={CONTRACT_ADDRESS ? `$${TOKEN_SYMBOL} on Robinhood Chain: ${CONTRACT_ADDRESS}` : `The $${TOKEN_SYMBOL} token launches on Robinhood Chain; its contract address appears here once it is deployed.`}
          >
            <span className="text-fg">${TOKEN_SYMBOL}</span>
            {CONTRACT_ADDRESS ? (
              <span className="rounded-full bg-signal/15 px-1.5 py-px text-[10px] text-signal">
                {CONTRACT_ADDRESS.slice(0, 6)}…{CONTRACT_ADDRESS.slice(-4)}
              </span>
            ) : (
              <span className="rounded-full bg-raised px-1.5 py-px text-[10px] text-fg-subtle">soon</span>
            )}
          </Link>
          <CommandPalette />
          <XButton className="hidden sm:flex" />
          <GitHubButton className="hidden sm:flex" />
          <ThemeToggle />
          <ConnectWallet className="hidden lg:block" />
          <Link
            href="/list"
            className="hidden h-9 items-center whitespace-nowrap rounded-md bg-signal px-3.5 text-sm font-medium text-signal-ink transition-colors hover:bg-[#ffd76b] xl:flex"
          >
            Sell your agent
          </Link>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            className="-mr-2 flex size-10 items-center justify-center rounded-md text-fg-muted hover:text-fg md:hidden"
          >
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              {open ? <path d="M5 5l10 10M15 5L5 15" /> : <path d="M3 6h14M3 10h14M3 14h14" />}
            </svg>
          </button>
        </div>
      </div>

      {open && (
        <nav id="mobile-nav" aria-label="Main" className="border-t border-line px-4 pb-4 pt-2 md:hidden">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={close}
              className={`block rounded-md px-2 py-2.5 text-[15px] ${pathname.startsWith(item.href) ? "text-fg" : "text-fg-muted"}`}
            >
              {item.label}
            </Link>
          ))}
          <div className="mt-2 flex gap-2">
            <ConnectWallet className="flex-1 [&>button]:w-full [&>button]:justify-center" />
            <Link
              href="/list"
              onClick={close}
              className="flex h-9 flex-1 items-center justify-center rounded-md bg-signal px-3 text-sm font-medium text-signal-ink"
            >
              Sell your agent
            </Link>
          </div>
          {X_URL && (
            <a
              href={X_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 flex items-center gap-2 rounded-md px-2 py-2.5 text-[15px] text-fg-muted hover:text-fg"
            >
              <XIcon className="size-4" />
              Follow {X_HANDLE} on X
            </a>
          )}
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 rounded-md px-2 py-2.5 text-[15px] text-fg-muted hover:text-fg">
            <GitHubIcon className="size-4" />
            Source code on GitHub
          </a>
        </nav>
      )}
    </header>
  );
}
