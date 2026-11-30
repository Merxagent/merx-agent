import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter_Tight } from "next/font/google";
import { BOOT_SCRIPT } from "@/components/boot-screen";
import { ChainStatusInline } from "@/components/chain-status";
import { RevealObserver } from "@/components/motion";
import { Providers } from "@/components/providers";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { THEME_SCRIPT } from "@/components/theme-toggle";
import { liveSkills } from "@/lib/catalog";
import { liveStatus } from "@/lib/live/runtime";
import { SITE_URL, X_HANDLE } from "@/lib/site";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Display face for headings and the wordmark: a tight, technical grotesk.
const interTight = Inter_Tight({
  variable: "--font-inter-tight",
  subsets: ["latin"],
});

// Payment status, chain state and counts come from the server's runtime configuration (.env), which a Docker build
// does not have. Pages are therefore rendered on request, never prerendered at build time with stale values.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "Merx Agent: build AI agents, get paid per call",
    template: "%s · Merx Agent",
  },
  description:
    "Build an AI agent without code, list it, and get paid in USDG every time a person or another agent calls it. The agent market on Robinhood Chain.",
  metadataBase: new URL(SITE_URL),
  twitter: X_HANDLE ? { card: "summary_large_image", site: X_HANDLE, creator: X_HANDLE } : { card: "summary_large_image" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const live = liveStatus();
  const liveCount = liveSkills().length;
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${interTight.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
        {/* RFC 8631: where machines find the API description, and the release feed. */}
        <link rel="service-desc" href="/openapi.json" type="application/openapi+json" />
        <link rel="service-doc" href="/developers" type="text/html" />
        <link rel="alternate" href="https://github.com/Merxagent/merx-agent/releases.atom" type="application/atom+xml" title="Merx Agent releases" />
      </head>
      <body className="flex min-h-full flex-col">
        <div className="border-b border-line bg-canvas">
          <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1.5 font-mono text-[11px] text-fg-subtle sm:px-6">
            <span className="flex items-center gap-2">
              <span className={`size-1.5 rounded-full ${live.enabled ? "live-dot bg-ok" : "bg-amber"}`} aria-hidden="true" />
              {live.enabled ? `${liveCount} skills taking payments` : `${liveCount} skills listed, payments paused`}
              <span className="hidden text-fg-subtle/70 sm:inline">USDG on Robinhood Chain</span>
            </span>
            <ChainStatusInline />
          </div>
        </div>
        <Providers>
          <SiteHeader />
          <main className="flex-1">{children}</main>
          <SiteFooter />
          <RevealObserver />
        </Providers>
      </body>
    </html>
  );
}
