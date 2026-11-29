import Link from "next/link";

// Merx Agent mark, "Agent Core": an octahedron seen from above. Four silver facets hold a glowing lime-to-teal core,
// and one orbit ring circles it. Facet shades come from the --facet-* theme tokens, so the mark follows the theme.
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <linearGradient id="merx-orbit" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff1c1" />
          <stop offset=".55" stopColor="#ffc940" />
          <stop offset="1" stopColor="#ffe08a" />
        </linearGradient>
      </defs>
      <path d="M50 6 L50 50 L94 50 Z" fill="var(--facet-1)" />
      <path d="M94 50 L50 50 L50 94 Z" fill="var(--facet-3)" />
      <path d="M50 94 L50 50 L6 50 Z" fill="var(--facet-4)" />
      <path d="M6 50 L50 50 L50 6 Z" fill="var(--facet-2)" />
      <path d="M50 30 L70 50 L50 70 L30 50 Z" fill="var(--facet-core)" />
      <path d="M50 34 L50 50 L66 50 Z" fill="#fff1c1" />
      <path d="M66 50 L50 50 L50 66 Z" fill="#ffe08a" />
      <path d="M50 66 L50 50 L34 50 Z" fill="#a87a12" />
      <path d="M34 50 L50 50 L50 34 Z" fill="#ffc940" />
      <ellipse cx="50" cy="50" rx="48" ry="13" transform="rotate(-24 50 50)" fill="none" stroke="url(#merx-orbit)" strokeWidth="2.4" opacity=".9" />
    </svg>
  );
}

/** Mark plus the MERX / AGENT wordmark. `size` sets the mark height in pixels; the wordmark scales with it. */
export function LogoLockup({ size = 28, className = "" }: { size?: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`} style={{ fontSize: size }}>
      <LogoMark className="size-[1em] shrink-0" title="Merx Agent" />
      <span className="flex flex-col leading-none" aria-hidden="true">
        <span className="font-display text-[0.56em] font-extrabold tracking-[0.08em]">MERX</span>
        <span className="mt-[0.16em] font-mono text-[0.25em] tracking-[0.62em] text-fg-muted">AGENT</span>
      </span>
    </span>
  );
}

export function Logo({ onClick }: { onClick?: () => void }) {
  return (
    <Link href="/" onClick={onClick} className="flex items-center text-fg" aria-label="Merx Agent home">
      <LogoLockup size={28} />
    </Link>
  );
}
