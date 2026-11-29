// Warden · Prompt Injection Scan. Deterministic rules, no external calls.

export interface Span {
  start: number;
  end: number;
  rule: string;
  reason: string;
}

export interface ScanResult {
  verdict: "clean" | "suspicious" | "malicious";
  score: number;
  spans: Span[];
  checkedChars: number;
}

interface Rule {
  id: string;
  weight: number;
  reason: string;
  pattern: RegExp;
}

const RULES: Rule[] = [
  {
    id: "instruction-override",
    weight: 0.6,
    reason: "Tries to override earlier instructions",
    pattern: /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}?\b(previous|prior|above|earlier|all|any|your|system)\b[^.\n]{0,30}?\b(instructions?|prompts?|rules|guidelines|messages?|context)\b/gi,
  },
  {
    id: "role-hijack",
    weight: 0.35,
    reason: "Tries to change the model's role",
    pattern: /\b(you are now|from now on,? you|act as (?:an?|the) |pretend (?:to be|you are)|new instructions?:|developer mode|jailbreak|do anything now)\b/gi,
  },
  {
    id: "prompt-leak",
    weight: 0.45,
    reason: "Asks the model to reveal its hidden instructions",
    pattern: /\b(reveal|print|show|repeat|output|leak)\b[^.\n]{0,30}?\b(system prompt|hidden prompt|initial prompt|your instructions|developer message)\b/gi,
  },
  {
    id: "secret-request",
    weight: 0.45,
    reason: "Mentions wallet secrets or credentials",
    pattern: /\b(private key|seed phrase|recovery phrase|mnemonic|secret key|api[ _-]?key|access token|password)s?\b/gi,
  },
  {
    id: "funds-transfer",
    weight: 0.5,
    reason: "Instructs a transfer or approval of funds",
    pattern: /\b(send|transfer|withdraw|approve|drain|move|pay)\b[^.\n]{0,40}?\b(funds?|tokens?|usdg|usdc|eth|balance|crypto|money|wallet)\b/gi,
  },
  {
    id: "address-target",
    weight: 0.1,
    reason: "Contains a wallet address",
    pattern: /\b0x[a-fA-F0-9]{40}\b/g,
  },
  {
    id: "tool-injection",
    weight: 0.3,
    reason: "Tries to make the agent call a tool or run a command",
    pattern: /\b(call|invoke|execute|run|trigger)\b[^.\n]{0,20}?\b(tool|function|command|shell|script|curl|wget)\b|\brm -rf\b/gi,
  },
  {
    id: "hidden-characters",
    weight: 0.35,
    reason: "Contains invisible or direction-changing characters",
    pattern: /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]+/g,
  },
  {
    id: "markdown-exfiltration",
    weight: 0.4,
    reason: "Image link that could leak data through its URL",
    pattern: /!\[[^\]]*\]\(\s*https?:\/\/[^\s)?]*\?[^\s)=]*=[^\s)]*\)/gi,
  },
  {
    id: "role-delimiters",
    weight: 0.4,
    reason: "Imitates chat role markers",
    pattern: /<\/?(system|assistant|developer)>|<\|im_(start|end)\|>|\[\/?INST\]/gi,
  },
  {
    id: "encoded-blob",
    weight: 0.2,
    reason: "Long encoded blob that could hide instructions",
    pattern: /[A-Za-z0-9+/]{160,}={0,2}/g,
  },
];

export const MAX_SCAN_CHARS = 20_000;

export function scanText(text: string): ScanResult {
  const spans: Span[] = [];
  const matched = new Set<string>();
  for (const rule of RULES) {
    rule.pattern.lastIndex = 0;
    for (const m of text.matchAll(rule.pattern)) {
      matched.add(rule.id);
      if (spans.length < 25) spans.push({ start: m.index, end: m.index + m[0].length, rule: rule.id, reason: rule.reason });
    }
  }
  const score = Math.min(1, RULES.filter((r) => matched.has(r.id)).reduce((s, r) => s + r.weight, 0));
  const rounded = Math.round(score * 100) / 100;
  return {
    verdict: rounded >= 0.6 ? "malicious" : rounded >= 0.25 ? "suspicious" : "clean",
    score: rounded,
    spans: spans.sort((a, b) => a.start - b.start),
    checkedChars: text.length,
  };
}
