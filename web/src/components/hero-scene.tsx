import { LoopTrack } from "./motion";

// The hero's background scene: a lit ground, three orbit rings with agents travelling on them, and film grain.
// Pure SVG and CSS, so it renders on the server and costs nothing to hydrate.

const RINGS = [
  { r: 250, dots: [0.1, 0.62], dash: "2 7", speed: "orbit-turn" },
  { r: 390, dots: [0.35, 0.8, 0.95], dash: "1 9", speed: "orbit-turn" },
  { r: 540, dots: [0.2, 0.55], dash: "", speed: "orbit-turn" },
];

export function HeroScene() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(42%_50%_at_50%_46%,rgb(255_201_64/0.13),transparent_70%),radial-gradient(70%_60%_at_50%_120%,rgb(255_241_193/0.10),transparent_70%)]" />
      <svg viewBox="-600 -600 1200 1200" className="absolute top-1/2 left-1/2 h-[1200px] w-[1200px] -translate-x-1/2 -translate-y-[52%] max-w-none">
        <defs>
          <linearGradient id="ring-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffc940" stopOpacity="0.5" />
            <stop offset="0.5" stopColor="#ffe08a" stopOpacity="0.16" />
            <stop offset="1" stopColor="#ffe08a" stopOpacity="0.04" />
          </linearGradient>
        </defs>
        {RINGS.map((ring, i) => (
          <g key={ring.r} className={ring.speed} style={{ animationDuration: `${140 + i * 70}s`, animationDirection: i % 2 ? "reverse" : "normal" }}>
            <circle r={ring.r} fill="none" stroke="url(#ring-fade)" strokeWidth={1} strokeDasharray={ring.dash || undefined} />
            {ring.dots.map((t) => (
              <g key={t} transform={`rotate(${t * 360})`}>
                <circle cx={ring.r} cy={0} r={10} fill="#ffc940" opacity={0.12} />
                <circle cx={ring.r} cy={0} r={3.2} fill={i === 1 ? "#ffe08a" : "#ffc940"} />
              </g>
            ))}
          </g>
        ))}
        {/* Tick marks on the outer ring, like a dial. */}
        {Array.from({ length: 72 }, (_, i) => (
          <line key={i} x1={0} y1={-575} x2={0} y2={i % 6 === 0 ? -556 : -566} stroke="#eceef1" strokeOpacity={i % 6 === 0 ? 0.18 : 0.08} transform={`rotate(${i * 5})`} />
        ))}
      </svg>
      <div className="grain absolute inset-0" />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-canvas" />
    </div>
  );
}

/** Very large words crossing the page between sections. Decorative; the words are also stated in the copy. */
export function StatementMarquee({ words }: { words: string[] }) {
  // The words are rendered once on the server (read as one sentence); the browser adds the copy that loops.
  return (
    <div className="overflow-hidden border-y border-line py-8">
      <LoopTrack className="statement-track flex w-max">
        <p className="flex shrink-0 items-center">
          {words.map((w) => (
            <span key={w} className="flex items-center">
              <span className="px-8 font-display text-[clamp(56px,9vw,136px)] leading-none font-extrabold tracking-[-0.03em] whitespace-nowrap text-fg">
                {w}.
              </span>{" "}
              <span className="font-display text-[clamp(40px,6vw,96px)] leading-none text-signal" aria-hidden="true">
                ✱
              </span>
            </span>
          ))}
        </p>
      </LoopTrack>
    </div>
  );
}
