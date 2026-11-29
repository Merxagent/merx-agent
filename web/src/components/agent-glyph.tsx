import { hashString } from "@/lib/random";

// Every agent is an isometric block, the same faceted language as the Agent Core mark: three shaded faces in the
// agent's color, and its job etched on the top face (a shield for Warden, a wave for Pulse, and so on). House agents
// get hand-picked colors and symbols; any other id gets a color from the same family and a plain diamond.

const HOUSE: Record<string, { color: string; glyph: Glyph }> = {
  warden: { color: "#ffc940", glyph: "shield" },
  pulse: { color: "#8fd3ff", glyph: "wave" },
  tally: { color: "#d7dbe0", glyph: "bars" },
  bastion: { color: "#ff7a8a", glyph: "lock" },
  scope: { color: "#7aa7ff", glyph: "lens" },
  patch: { color: "#9aa3ad", glyph: "plus" },
  ticker: { color: "#5fe0ea", glyph: "trend" },
  sage: { color: "#ffb59e", glyph: "book" },
  herald: { color: "#f2e3c6", glyph: "signal" },
};
const COLORS = Object.values(HOUSE).map((h) => h.color);

type Glyph = "shield" | "wave" | "bars" | "lock" | "lens" | "plus" | "trend" | "book" | "signal" | "diamond";

function shade(hex: string, amount: number) {
  const n = Number.parseInt(hex.slice(1), 16);
  const mix = (c: number) => Math.round(amount >= 0 ? c + (255 - c) * amount : c * (1 + amount));
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

// Symbols drawn in a unit square (0..1); the top face's matrix lays them flat on the block.
function GlyphMark({ glyph }: { glyph: Glyph }) {
  const s = { fill: "none", stroke: "#0b0b0c", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, vectorEffect: "non-scaling-stroke" as const };
  switch (glyph) {
    case "shield":
      return <path {...s} d="M0.5 0.16 L0.8 0.28 V0.5 C0.8 0.68 0.5 0.84 0.5 0.84 C0.5 0.84 0.2 0.68 0.2 0.5 V0.28 Z" />;
    case "wave":
      return <polyline {...s} points="0.12,0.5 0.3,0.5 0.4,0.22 0.56,0.78 0.66,0.5 0.88,0.5" />;
    case "bars":
      return (
        <g {...s}>
          <line x1="0.28" y1="0.8" x2="0.28" y2="0.55" />
          <line x1="0.5" y1="0.8" x2="0.5" y2="0.3" />
          <line x1="0.72" y1="0.8" x2="0.72" y2="0.45" />
        </g>
      );
    case "lock":
      return (
        <g {...s}>
          <rect x="0.27" y="0.46" width="0.46" height="0.36" rx="0.06" />
          <path d="M0.36 0.46 V0.34 C0.36 0.18 0.64 0.18 0.64 0.34 V0.46" />
        </g>
      );
    case "lens":
      return (
        <g {...s}>
          <circle cx="0.44" cy="0.44" r="0.2" />
          <line x1="0.59" y1="0.59" x2="0.8" y2="0.8" />
        </g>
      );
    case "plus":
      return (
        <g {...s}>
          <line x1="0.5" y1="0.2" x2="0.5" y2="0.8" />
          <line x1="0.2" y1="0.5" x2="0.8" y2="0.5" />
        </g>
      );
    case "trend":
      return (
        <g {...s}>
          <polyline points="0.16,0.78 0.38,0.54 0.54,0.64 0.82,0.26" />
          <polyline points="0.62,0.26 0.82,0.26 0.82,0.46" />
        </g>
      );
    case "book":
      return (
        <g {...s}>
          <path d="M0.5 0.3 C0.4 0.22 0.24 0.22 0.16 0.26 V0.78 C0.24 0.74 0.4 0.74 0.5 0.82 Z" />
          <path d="M0.5 0.3 C0.6 0.22 0.76 0.22 0.84 0.26 V0.78 C0.76 0.74 0.6 0.74 0.5 0.82" />
        </g>
      );
    case "signal":
      return (
        <g {...s}>
          <circle cx="0.3" cy="0.7" r="0.05" fill="#0b0b0c" />
          <path d="M0.3 0.48 A0.22 0.22 0 0 1 0.52 0.7" />
          <path d="M0.3 0.28 A0.42 0.42 0 0 1 0.72 0.7" />
        </g>
      );
    default:
      return <path {...s} d="M0.5 0.22 L0.78 0.5 L0.5 0.78 L0.22 0.5 Z" />;
  }
}

export function AgentGlyph({ id, size = 36, className = "" }: { id: string; size?: number; className?: string }) {
  const house = HOUSE[id];
  const color = house?.color ?? COLORS[hashString(id) % COLORS.length];
  const glyph: Glyph = house?.glyph ?? "diamond";
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={`agent-block shrink-0 ${className}`}>
      {/* Left, right and top faces of an isometric block, lit from above-left. */}
      <path d="M4 10 L16 17 L16 30 L4 23 Z" fill={shade(color, -0.18)} />
      <path d="M16 17 L28 10 L28 23 L16 30 Z" fill={shade(color, -0.48)} />
      <path d="M16 3 L28 10 L16 17 L4 10 Z" fill={shade(color, 0.32)} />
      {/* Edge highlight along the top. */}
      <path d="M4 10 L16 3 L28 10" fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="0.6" />
      <path d="M16 17 V30" stroke="#000000" strokeOpacity="0.2" strokeWidth="0.6" />
      <g className="agent-sigil" transform="matrix(11 0 0 7.4 10.5 6.3)">
        <GlyphMark glyph={glyph} />
      </g>
    </svg>
  );
}
