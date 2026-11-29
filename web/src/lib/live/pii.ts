// Personal data redaction. Card numbers must pass the Luhn check and IBANs the mod-97 check, so order numbers and
// other long digit runs are left alone.

export const MAX_PII_CHARS = 20_000;
export const PII_TYPES = ["email", "phone", "card", "iban", "ip", "national_id"] as const;
export type PiiType = (typeof PII_TYPES)[number];

export interface PiiSpan {
  type: PiiType;
  start: number;
  end: number;
}

export interface PiiResult {
  redacted: string;
  counts: Partial<Record<PiiType, number>>;
  spans: PiiSpan[];
  checkedChars: number;
}

const digits = (s: string) => s.replace(/\D/g, "");

export function luhn(num: string): boolean {
  let sum = 0;
  for (let i = 0; i < num.length; i++) {
    let d = Number(num[num.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return num.length >= 13 && sum % 10 === 0;
}

export function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const moved = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of moved) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1;
}

/** Indonesian NIK: 16 digits with a province code and a plausible birth date (women add 40 to the day). */
function plausibleNik(n: string): boolean {
  const province = Number(n.slice(0, 2));
  const day = Number(n.slice(6, 8));
  const month = Number(n.slice(8, 10));
  return province >= 11 && province <= 94 && ((day >= 1 && day <= 31) || (day >= 41 && day <= 71)) && month >= 1 && month <= 12;
}

type Finder = (text: string) => PiiSpan[];

const each = (re: RegExp, type: PiiType, keep: (m: string) => boolean = () => true): Finder => (text) =>
  [...text.matchAll(re)].filter((m) => keep(m[0])).map((m) => ({ type, start: m.index!, end: m.index! + m[0].length }));

const FINDERS: Record<PiiType, Finder> = {
  email: each(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}\b/g, "email"),
  iban: each(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/g, "iban", ibanValid),
  card: each(/\b\d(?:[ -]?\d){12,18}\b/g, "card", (m) => luhn(digits(m))),
  national_id: each(/\b\d{16}\b/g, "national_id", (m) => !luhn(m) && plausibleNik(m)),
  phone: (text) =>
    each(/(?<![\w+])(?:\+|00)?\(?\d{1,4}\)?(?:[ .-]?\(?\d{2,5}\)?){2,5}(?!\w)/g, "phone", (m) => {
      const n = digits(m);
      return n.length >= 9 && n.length <= 15 && /^(?:\+|00|0|\()/.test(m.trim()) && !luhn(n);
    })(text).map((s) => {
      // A closing parenthesis without an opening one belongs to the surrounding sentence.
      const value = text.slice(s.start, s.end);
      return value.endsWith(")") && (value.match(/\(/g) ?? []).length < (value.match(/\)/g) ?? []).length ? { ...s, end: s.end - 1 } : s;
    }),
  ip: each(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, "ip"),
};

// Earlier types win where spans overlap: a card number is not also reported as a phone number.
const PRIORITY: PiiType[] = ["email", "iban", "card", "national_id", "ip", "phone"];

export function redactPii(text: string, types: readonly PiiType[] = PII_TYPES): PiiResult {
  const all = PRIORITY.filter((t) => types.includes(t)).flatMap((t) => FINDERS[t](text).map((s) => ({ ...s, rank: PRIORITY.indexOf(t) })));
  all.sort((a, b) => a.rank - b.rank || a.start - b.start);
  const spans: PiiSpan[] = [];
  for (const s of all) {
    if (spans.some((x) => s.start < x.end && x.start < s.end)) continue;
    spans.push({ type: s.type, start: s.start, end: s.end });
  }
  spans.sort((a, b) => a.start - b.start);

  let redacted = "";
  let cursor = 0;
  const counts: Partial<Record<PiiType, number>> = {};
  for (const s of spans) {
    redacted += text.slice(cursor, s.start) + `[${s.type.toUpperCase()}]`;
    cursor = s.end;
    counts[s.type] = (counts[s.type] ?? 0) + 1;
  }
  redacted += text.slice(cursor);
  return { redacted, counts, spans, checkedChars: text.length };
}
