import type { MetadataRoute } from "next";
import { agents } from "@/lib/data";
import { SITE_URL } from "@/lib/site";

const PAGES = ["", "/studio", "/marketplace", "/list", "/get-started", "/developers", "/sdk", "/recipes", "/leaderboard", "/network", "/status", "/security", "/methodology", "/terms", "/wallet", "/private", "/docs", "/docs/sell", "/docs/buy", "/docs/private-sales", "/docs/ai", "/docs/payments", "/docs/limits", "/docs/skills", "/docs/faq", "/token", "/roadmap"];

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...PAGES.map((p) => ({ url: `${SITE_URL}${p}`, changeFrequency: "weekly" as const, priority: p === "" ? 1 : p === "/studio" || p === "/marketplace" ? 0.9 : 0.6 })),
    ...agents.map((a) => ({ url: `${SITE_URL}/agents/${a.id}`, changeFrequency: "weekly" as const, priority: 0.7 })),
  ];
}
