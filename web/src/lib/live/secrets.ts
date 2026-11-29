// Secret leak scan: finds credentials in text before an agent forwards, logs or stores it, and returns a redacted copy.
// Seed phrases are checked against the BIP-39 word list and checksum, so ordinary English rarely trips it.

import { sha256 } from "viem";
import { english } from "viem/accounts";

export const MAX_SECRET_CHARS = 20_000;

export interface SecretFinding {
  type: string;
  label: string;
  start: number;
  end: number;
  confidence: "high" | "medium";
  masked: string;
}

export interface SecretScan {
  verdict: "clean" | "secrets_found";
  findings: SecretFinding[];
  redacted: string;
  checkedChars: number;
}

type Rule = { type: string; label: string; re: RegExp; confidence: "high" | "medium"; group?: number };

const RULES: Rule[] = [
  { type: "pem_private_key", label: "PEM private key block", re: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?-----END (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/g, confidence: "high" },
  { type: "anthropic_api_key", label: "Anthropic API key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/g, confidence: "high" },
  { type: "openai_api_key", label: "OpenAI API key", re: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/g, confidence: "high" },
  { type: "aws_access_key", label: "AWS access key ID", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, confidence: "high" },
  { type: "github_token", label: "GitHub token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{60,})\b/g, confidence: "high" },
  { type: "slack_token", label: "Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, confidence: "high" },
  { type: "stripe_key", label: "Stripe live key", re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/g, confidence: "high" },
  { type: "google_api_key", label: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g, confidence: "high" },
  { type: "telegram_bot_token", label: "Telegram bot token", re: /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/g, confidence: "high" },
  { type: "jwt", label: "JSON Web Token", re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, confidence: "medium" },
  {
    type: "credential_assignment",
    label: "Password or secret in an assignment",
    re: /\b(?:pass(?:word|wd)?|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b["']?\s*[:=]\s*["']?([^\s"',;]{6,})/gi,
    confidence: "medium",
    group: 1,
  },
];

const KEY_CONTEXT = /(priv(?:ate)?[\s_-]*key|secret|\bpk\b|wallet\s*key|signing\s*key|key\s*[:=])/i;
const HEX64 = /(?<![0-9a-fA-Fx])(0x)?([0-9a-fA-F]{64})(?![0-9a-fA-F])/g;

const WORD_INDEX = new Map(english.map((w, i) => [w, i]));
const SEED_LENGTHS = [24, 21, 18, 15, 12];

/** True when the words form a valid BIP-39 mnemonic (checksum included). */
export function validMnemonic(words: string[]): boolean {
  if (!SEED_LENGTHS.includes(words.length)) return false;
  const indices = words.map((w) => WORD_INDEX.get(w));
  if (indices.some((i) => i === undefined)) return false;
  const bits = indices.map((i) => i!.toString(2).padStart(11, "0")).join("");
  const entBits = (words.length * 11 * 32) / 33;
  const entropy = new Uint8Array(entBits / 8);
  for (let i = 0; i < entropy.length; i++) entropy[i] = Number.parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  const hash = sha256(entropy).slice(2);
  const hashBits = BigInt(`0x${hash.slice(0, 2)}`).toString(2).padStart(8, "0");
  return bits.slice(entBits) === hashBits.slice(0, entBits / 32);
}

function seedPhrases(text: string): SecretFinding[] {
  const tokens = [...text.matchAll(/[A-Za-z]+/g)].map((m) => ({ word: m[0].toLowerCase(), start: m.index!, end: m.index! + m[0].length }));
  const out: SecretFinding[] = [];
  let i = 0;
  while (i < tokens.length) {
    // A run of word-list words separated only by spaces, line breaks or list numbering.
    let j = i;
    while (j < tokens.length && WORD_INDEX.has(tokens[j].word) && (j === i || /^[\s\d.,)\-]*$/.test(text.slice(tokens[j - 1].end, tokens[j].start)))) j++;
    const run = tokens.slice(i, j);
    if (run.length >= 12) {
      let found: { from: number; len: number } | null = null;
      for (const len of SEED_LENGTHS) {
        for (let k = 0; k + len <= run.length && !found; k++) {
          if (validMnemonic(run.slice(k, k + len).map((t) => t.word))) found = { from: k, len };
        }
        if (found) break;
      }
      const span = found ? run.slice(found.from, found.from + found.len) : run;
      out.push({
        type: "seed_phrase",
        label: found ? "Wallet seed phrase (valid BIP-39 checksum)" : "Possible wallet seed phrase (word-list words, checksum not valid)",
        start: span[0].start,
        end: span[span.length - 1].end,
        confidence: found ? "high" : "medium",
        masked: `${span.length} words`,
      });
    }
    i = Math.max(j, i + 1);
  }
  return out;
}

const mask = (s: string) => (s.length <= 8 ? `${"•".repeat(s.length)}` : `${s.slice(0, 4)}…(${s.length} chars)`);

export function scanSecrets(text: string): SecretScan {
  const found: SecretFinding[] = [];
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.re)) {
      const value = rule.group ? m[rule.group] : m[0];
      const start = m.index! + (rule.group ? m[0].indexOf(value) : 0);
      found.push({ type: rule.type, label: rule.label, start, end: start + value.length, confidence: rule.confidence, masked: mask(value) });
    }
  }
  for (const m of text.matchAll(HEX64)) {
    const before = text.slice(Math.max(0, m.index! - 40), m.index!);
    const labelled = KEY_CONTEXT.test(before);
    // A bare 0x-prefixed 32-byte value without key context is almost always a transaction hash or storage value.
    if (!labelled && m[1]) continue;
    found.push({
      type: "private_key_hex",
      label: labelled ? "Private key (64 hex characters)" : "64 hex characters that may be a private key",
      start: m.index!,
      end: m.index! + m[0].length,
      confidence: labelled ? "high" : "medium",
      masked: mask(m[0]),
    });
  }
  found.push(...seedPhrases(text));

  // Keep the first, then strongest, finding where spans overlap.
  found.sort((a, b) => a.start - b.start || (a.confidence === b.confidence ? b.end - a.end : a.confidence === "high" ? -1 : 1));
  const findings: SecretFinding[] = [];
  for (const f of found) {
    const last = findings[findings.length - 1];
    if (last && f.start < last.end) {
      if (f.confidence === "high" && last.confidence === "medium") findings[findings.length - 1] = f;
      continue;
    }
    findings.push(f);
  }

  let redacted = "";
  let cursor = 0;
  for (const f of findings) {
    redacted += text.slice(cursor, f.start) + `[REDACTED:${f.type}]`;
    cursor = f.end;
  }
  redacted += text.slice(cursor);

  return { verdict: findings.length ? "secrets_found" : "clean", findings, redacted, checkedChars: text.length };
}
