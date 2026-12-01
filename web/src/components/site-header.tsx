"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CommandPalette } from "./command-palette";
import { ConnectWallet } from "./connect-wallet";
import { Logo } from "./logo";
import { GitHubButton, GitHubIcon, XButton, XIcon } from "./social-links";
import { isExternal, isMenu, menuIsActive, NAV, pathMatches, type NavLink, type NavMenu } from "@/lib/nav";
import { CONTRACT_ADDRESS, GITHUB_URL, TOKEN_SYMBOL, X_HANDLE, X_URL } from "@/lib/site";
import { ThemeToggle } from "./theme-toggle";

/** A link in the menu: client-side for pages, a plain anchor for files and other sites. */
function MenuLink({ link, onClick, className, children }: { link: NavLink; onClick: () => void; className: string; children: React.ReactNode }) {
  if (isExternal(link.href)) {
    return (
      <a href={link.href} target="_blank" rel="noopener noreferrer" onClick={onClick} className={className}>
        {children}
      </a>
    );
  }
  if (link.raw) {
    return (
      <a href={link.href} onClick={onClick} className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link href={link.href} onClick={onClick} className={className}>
      {children}
    </Link>
  );
}

function MegaPanel({ menu, onNavigate }: { menu: NavMenu; onNavigate: () => void }) {
  return (
    <div
      id={`menu-${menu.key}`}
      role="region"
      aria-label={menu.label}
      className="absolute inset-x-0 top-full hidden border-b border-line bg-canvas shadow-[0_24px_48px_-24px_rgba(0,0,0,0.6)] md:block"
    >
      <div className="mx-auto grid max-w-[1200px] gap-8 px-4 py-7 sm:px-6 md:grid-cols-[repeat(2,minmax(0,1fr))_minmax(0,0.9fr)] lg:gap-12">
        {menu.columns.map((col) => (
          <div key={col.title}>
            <p className="eyebrow">{col.title}</p>
            <ul className="mt-3 space-y-0.5">
              {col.links.map((link) => (
                <li key={link.href}>
                  <MenuLink
                    link={link}
                    onClick={onNavigate}
                    className="group -mx-2.5 block rounded-md px-2.5 py-2 outline-none transition-colors hover:bg-raised focus-visible:bg-raised focus-visible:ring-1 focus-visible:ring-signal"
                  >
                    <span className={`block ${link.raw ? "font-mono text-[13px]" : "text-sm font-medium"} text-fg group-hover:text-signal`}>
                      {link.label}
                      {isExternal(link.href) && (
                        <span aria-hidden="true" className="ml-1 text-[11px] text-fg-subtle">
                          ↗
                        </span>
                      )}
                    </span>
                    {link.hint && <span className="mt-0.5 block text-[12.5px] leading-snug text-fg-subtle">{link.hint}</span>}
                  </MenuLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {menu.feature && (
          <Link
            href={menu.feature.href}
            onClick={onNavigate}
            className="group self-start rounded-lg border border-signal/30 bg-signal/5 p-5 outline-none transition-colors hover:border-signal/60 focus-visible:ring-1 focus-visible:ring-signal"
          >
            <span className="font-mono text-[11px] text-signal">{menu.feature.eyebrow}</span>
            <span className="mt-2 block font-display text-[17px] font-semibold tracking-[-0.01em] text-fg">
              {menu.feature.title}
              <span aria-hidden="true" className="ml-1.5 text-[13px] text-fg-subtle group-hover:text-signal">
                →
              </span>
            </span>
            <span className="mt-1.5 block text-[13px] leading-relaxed text-fg-muted">{menu.feature.body}</span>
          </Link>
        )}
      </div>
    </div>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const close = () => setOpen(false);
  const closeMenu = () => setMenu(null);

  const cancelLeave = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = null;
  };
  // Moving the pointer from a trigger down into its panel crosses a gap; wait a moment before closing.
  const leaveSoon = () => {
    cancelLeave();
    leaveTimer.current = setTimeout(() => setMenu(null), 160);
  };

  // A new page (a link, or back and forward) closes any open menu.
  const [shownPath, setShownPath] = useState(pathname);
  if (shownPath !== pathname) {
    setShownPath(pathname);
    setMenu(null);
    setOpen(false);
  }

  // Escape closes the menu and returns focus to its button; a click outside the header closes it.
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      document.getElementById(`trigger-${menu}`)?.focus();
      setMenu(null);
    };
    const onDown = (e: PointerEvent) => {
      if (!headerRef.current?.contains(e.target as Node)) setMenu(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [menu]);

  useEffect(() => cancelLeave, []);

  const openMenu = NAV.find((item) => isMenu(item) && item.key === menu) as NavMenu | undefined;

  return (
    <header ref={headerRef} className="sticky top-0 z-40 border-b border-line bg-canvas/80 backdrop-blur-xl" onPointerLeave={(e) => e.pointerType === "mouse" && menu && leaveSoon()} onPointerEnter={cancelLeave}>
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-5 xl:gap-7">
          <Logo onClick={close} />
          <nav className="hidden items-center gap-0.5 md:flex" aria-label="Main">
            {NAV.map((item) => {
              const itemClass = "relative flex items-center gap-1 px-2.5 py-1.5 text-sm transition-colors outline-none focus-visible:ring-1 focus-visible:ring-signal rounded-md lg:px-3";
              const underline = <span aria-hidden="true" className="brand-gradient absolute inset-x-2.5 -bottom-[17px] h-px lg:inset-x-3" />;
              if (!isMenu(item)) {
                const active = pathMatches(item.href, pathname);
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setMenu(null)}
                    className={`${itemClass} ${active ? "text-fg" : "text-fg-muted hover:text-fg"}`}
                  >
                    {item.label}
                    {active && underline}
                  </Link>
                );
              }
              const active = menuIsActive(item, pathname);
              const expanded = menu === item.key;
              return (
                <button
                  key={item.key}
                  id={`trigger-${item.key}`}
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={`menu-${item.key}`}
                  onClick={() => setMenu(expanded ? null : item.key)}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== "mouse") return;
                    cancelLeave();
                    setMenu(item.key);
                  }}
                  className={`${itemClass} ${active || expanded ? "text-fg" : "text-fg-muted hover:text-fg"}`}
                >
                  {item.label}
                  <svg viewBox="0 0 12 12" className={`size-3 transition-transform ${expanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                    <path d="M3 4.5l3 3 3-3" />
                  </svg>
                  {active && underline}
                </button>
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

      {openMenu && <MegaPanel menu={openMenu} onNavigate={closeMenu} />}

      {open && (
        <nav id="mobile-nav" aria-label="Main" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-line px-4 pb-4 pt-2 md:hidden">
          {NAV.map((item) =>
            isMenu(item) ? (
              <details key={item.key} className="group border-b border-line/60" open={menuIsActive(item, pathname)}>
                <summary className="flex cursor-pointer list-none items-center justify-between rounded-md px-2 py-3 text-[15px] text-fg [&::-webkit-details-marker]:hidden">
                  {item.label}
                  <svg viewBox="0 0 12 12" className="size-3 text-fg-subtle transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                    <path d="M3 4.5l3 3 3-3" />
                  </svg>
                </summary>
                <div className="space-y-4 px-2 pb-4">
                  {item.columns.map((col) => (
                    <div key={col.title}>
                      <p className="eyebrow">{col.title}</p>
                      <ul className="mt-1.5">
                        {col.links.map((link) => (
                          <li key={link.href}>
                            <MenuLink
                              link={link}
                              onClick={close}
                              className={`block py-1.5 ${link.raw ? "font-mono text-[13px]" : "text-[14px]"} ${!link.raw && !isExternal(link.href) && pathMatches(link.href, pathname) ? "text-fg" : "text-fg-muted"}`}
                            >
                              {link.label}
                              {isExternal(link.href) && <span aria-hidden="true"> ↗</span>}
                            </MenuLink>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </details>
            ) : (
              <Link
                key={item.key}
                href={item.href}
                onClick={close}
                className="block border-b border-line/60 px-2 py-3 text-[15px] text-fg"
              >
                {item.label}
              </Link>
            ),
          )}
          <div className="mt-3 flex gap-2">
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
