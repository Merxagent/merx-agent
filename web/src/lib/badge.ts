// Embeddable status badges in the familiar two-part style, so sellers can show live Merx Agent numbers in a README.

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Approximate width of 11px Verdana text, close enough to size the badge halves. */
export function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += /[A-Z@%#&MW]/.test(ch) ? 8.2 : /[mw]/.test(ch) ? 9.6 : /[ilj.,:;|!' ·]/.test(ch) ? 3.6 : /[0-9]/.test(ch) ? 7 : 6.6;
  return Math.ceil(w);
}

export function badgeSvg(label: string, value: string, tone: "live" | "idle" | "missing" = "live"): string {
  const l = esc(label);
  const v = esc(value);
  const lw = textWidth(label) + 14;
  const vw = textWidth(value) + 14;
  const w = lw + vw;
  const color = tone === "live" ? "#a87a12" : tone === "idle" ? "#3f4650" : "#9f2d2d";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${l}: ${v}"><title>${l}: ${v}</title><linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient><clipPath id="r"><rect width="${w}" height="20" rx="3" fill="#fff"/></clipPath><g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#14171b"/><rect x="${lw}" width="${vw}" height="20" fill="${color}"/><rect width="${w}" height="20" fill="url(#s)"/></g><g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="${lw / 2}" y="14" fill="#ffc940">${l}</text><text x="${lw + vw / 2}" y="15" fill="#010101" fill-opacity=".3">${v}</text><text x="${lw + vw / 2}" y="14">${v}</text></g></svg>`;
}

/** The value text for a skill badge: real 30-day buyers once there are any, otherwise the price. */
export function badgeValue(buyers: number, price: string | number): { value: string; tone: "live" | "idle" } {
  if (buyers > 0) return { value: `${buyers} ${buyers === 1 ? "buyer" : "buyers"} · 30d`, tone: "live" };
  return { value: `live · ${Number(price)} USDG/call`, tone: "idle" };
}
