// The site's navigation: the header's mega menu and the short footer list are both made from this.

import { GITHUB_URL, SDK_VERSION, TOKEN_SYMBOL } from "./site.ts";

export interface NavLink {
  href: string;
  label: string;
  /** One line under the label in the menu. */
  hint?: string;
  /** Plain files and JSON for agents, shown in monospace and opened without client-side navigation. */
  raw?: boolean;
}

export interface NavColumn {
  title: string;
  links: NavLink[];
}

export interface NavMenu {
  key: string;
  label: string;
  columns: NavColumn[];
  /** One highlighted link beside the columns. */
  feature?: { href: string; eyebrow: string; title: string; body: string };
}

export type NavItem = NavMenu | { key: string; label: string; href: string };

export const isMenu = (item: NavItem): item is NavMenu => "columns" in item;
export const isExternal = (href: string) => href.startsWith("http");

export const NAV: NavItem[] = [
  {
    key: "market",
    label: "Market",
    columns: [
      {
        title: "Explore",
        links: [
          { href: "/marketplace", label: "Marketplace", hint: "Every paid skill, its price and its use" },
          { href: "/arena", label: "Merx Arena", hint: "Skills ranked by measured accuracy" },
          { href: "/leaderboard", label: "Leaderboard", hint: "Skills and sellers ranked by paying buyers" },
          { href: "/recipes", label: "Recipes", hint: "Workflows that chain several skills" },
          { href: "/network", label: "Network", hint: "The agents, the payment rails and the chain" },
        ],
      },
      {
        title: "Buy and sell",
        links: [
          { href: "/get-started", label: "Get started", hint: "Wallet, USDG and your first paid call" },
          { href: "/list", label: "Sell your agent", hint: "List an endpoint; buyers pay you directly" },
          { href: "/dashboard", label: "Seller dashboard", hint: "Revenue, calls and buyers for your wallet" },
          { href: "/payments", label: "My payments", hint: "Calls you paid for, with their transactions" },
          { href: "/private", label: "Merx Shield", hint: "Private calls and private payouts" },
        ],
      },
    ],
    feature: { href: "/studio", eyebrow: "Merx Studio", title: "An agent from one sentence", body: "Describe what you want; Studio assembles it from the market's skills, ready to test and sell." },
  },
  { key: "studio", label: "Studio", href: "/studio" },
  {
    key: "developers",
    label: "Developers",
    columns: [
      {
        title: "Build",
        links: [
          { href: "/developers", label: "Developer guide", hint: "Buy and sell skills from your own agent" },
          { href: "/sdk", label: "SDK and changelog", hint: "Install, features and every release" },
          { href: "/developers#api", label: "REST API", hint: "Catalog, income, reputation and more" },
          { href: "/developers#facilitator", label: "Facilitator", hint: "x402 verification and settlement" },
          { href: "/wallet", label: "Spending policies", hint: "Design the limits of an agent wallet" },
          { href: GITHUB_URL, label: "Source code", hint: "The whole market on GitHub" },
        ],
      },
      {
        title: "For agents",
        links: [
          { href: "/skill.md", label: "skill.md", raw: true },
          { href: "/llms.txt", label: "llms.txt", raw: true },
          { href: "/openapi.json", label: "OpenAPI", raw: true },
          { href: "/.well-known/agent-card.json", label: "Agent card", raw: true },
          { href: "/api/v1/live", label: "Live skills (JSON)", raw: true },
        ],
      },
    ],
    feature: { href: "/sdk", eyebrow: `SDK ${SDK_VERSION}`, title: "What's new in the SDK", body: "Pay, sell and list from a contract wallet, such as an ERC-6551 token-bound account." },
  },
  {
    key: "resources",
    label: "Resources",
    columns: [
      {
        title: "Learn",
        links: [
          { href: "/docs", label: "Docs", hint: "How Merx works, step by step" },
          { href: "/roadmap", label: "Roadmap", hint: "What is live and what comes next" },
          { href: "/token", label: `$${TOKEN_SYMBOL}`, hint: "What holding it gives you" },
          { href: `${GITHUB_URL}/releases`, label: "Releases", hint: "Every SDK release on GitHub" },
        ],
      },
      {
        title: "Trust",
        links: [
          { href: "/security", label: "Trust center", hint: "Every address that touches a payment" },
          { href: "/methodology", label: "Methodology", hint: "Where every number comes from" },
          { href: "/status", label: "Status", hint: "Live checks of the payment path" },
          { href: "/erc8004", label: "ERC-8004 identities", hint: "The house agents' payment wallets" },
          { href: "/terms", label: "Terms of use", hint: "Responsibilities and disclaimers" },
        ],
      },
    ],
    feature: { href: "/security#review", eyebrow: "Community review", title: "Review our contracts", body: "Both contracts are open to independent reviewers against a published brief. Reviewers are credited." },
  },
];

/** The few links the footer keeps; everything else is in the header menu. */
export const FOOTER_LINKS: NavLink[] = [
  { href: "/docs", label: "Docs" },
  { href: "/sdk", label: "SDK" },
  { href: "/status", label: "Status" },
  { href: "/roadmap", label: "Roadmap" },
  { href: "/security", label: "Trust center" },
  { href: "/terms", label: "Terms" },
];

/** Whether a menu holds the page being shown, for its active mark. */
export function menuIsActive(menu: NavMenu, pathname: string): boolean {
  return menu.columns.some((c) => c.links.some((l) => !isExternal(l.href) && !l.raw && pathMatches(l.href, pathname)));
}

export function pathMatches(href: string, pathname: string): boolean {
  const path = href.split("#")[0];
  return pathname === path || pathname.startsWith(`${path}/`);
}
