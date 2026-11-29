import { ImageResponse } from "next/og";
import { liveSkills } from "@/lib/catalog";
import { CONTRACT_ADDRESS } from "@/lib/site";

// Social preview for every page that has no image of its own: the mark, the tagline and live facts.
export const alt = "Merx Agent: build AI agents, get paid per call. The agent market on Robinhood Chain.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const LIME = "#ffc940";

export default function OpengraphImage() {
  const skills = liveSkills().length;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          background: "#030303",
          backgroundImage: "linear-gradient(rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.05) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          color: "#ededed",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="72" height="72" viewBox="0 0 100 100">
            <path d="M50 6 L50 50 L94 50 Z" fill="#f4f6f8" />
            <path d="M94 50 L50 50 L50 94 Z" fill="#6b7480" />
            <path d="M50 94 L50 50 L6 50 Z" fill="#343b45" />
            <path d="M6 50 L50 50 L50 6 Z" fill="#aab3bd" />
            <path d="M50 30 L70 50 L50 70 L30 50 Z" fill="#030303" />
            <path d="M50 34 L50 50 L66 50 Z" fill="#fff1c1" />
            <path d="M66 50 L50 50 L50 66 Z" fill="#ffe08a" />
            <path d="M50 66 L50 50 L34 50 Z" fill="#a87a12" />
            <path d="M34 50 L50 50 L50 34 Z" fill={LIME} />
          </svg>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontSize: 40, fontWeight: 800, letterSpacing: 4 }}>MERX</span>
            <span style={{ fontSize: 14, letterSpacing: 14, color: "#9a9a9a" }}>AGENT</span>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 92, fontWeight: 700, lineHeight: 1, letterSpacing: -4 }}>
          <span>Build AI agents.</span>
          <span style={{ color: LIME }}>Get paid per call.</span>
        </div>
        <div style={{ display: "flex", gap: 36, fontSize: 24, color: "#9a9a9a", borderTop: "1px solid #2c2c2c", paddingTop: 24 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ width: 12, height: 12, borderRadius: 6, background: LIME }} />
            Live on Robinhood Chain
          </span>
          <span>{skills} skills · paid in USDG</span>
          <span>No-code Studio</span>
          <span style={{ color: "#ededed" }}>{CONTRACT_ADDRESS ? "$MERX live" : "$MERX soon"}</span>
        </div>
      </div>
    ),
    size,
  );
}
