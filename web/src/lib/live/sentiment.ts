// Pulse · Market Text Sentiment. A finance-tuned lexicon with negation and intensifiers.

const LEXICON: Record<string, number> = {
  // positive
  beat: 1.5, beats: 1.5, surge: 2, surged: 2, surges: 2, soar: 2, soared: 2, soars: 2, rally: 1.5, rallied: 1.5, rallies: 1.5,
  record: 1, upgrade: 1.5, upgraded: 1.5, outperform: 1.5, outperformed: 1.5, bullish: 2, growth: 1, grew: 1, grows: 1,
  profit: 1, profitable: 1.5, profits: 1, gain: 1, gains: 1, gained: 1, strong: 1, stronger: 1, robust: 1, exceeded: 1.5,
  exceeds: 1.5, raised: 1, raises: 1, buyback: 1, dividend: 0.5, expansion: 1, momentum: 1, breakout: 1.5, accumulate: 1,
  optimistic: 1.5, recovery: 1, rebound: 1, rebounded: 1, approval: 1, approved: 1, partnership: 0.5, launch: 0.5, launched: 0.5,
  // negative
  miss: -1.5, missed: -1.5, misses: -1.5, plunge: -2, plunged: -2, plunges: -2, slump: -1.5, slumped: -1.5, drop: -1, dropped: -1,
  drops: -1, fall: -1, fell: -1, falls: -1, decline: -1, declined: -1, declines: -1, downgrade: -1.5, downgraded: -1.5,
  underperform: -1.5, bearish: -2, loss: -1, losses: -1, weak: -1, weaker: -1, lawsuit: -1.5, fraud: -2.5, investigation: -1.5,
  probe: -1, recall: -1, layoffs: -1.5, bankruptcy: -3, default: -2, cut: -1, cuts: -1, lowered: -1, warning: -1, warns: -1, warned: -1,
  selloff: -1.5, crash: -2.5, crashed: -2.5, volatile: -0.5, delisting: -2, delisted: -2, hack: -2.5, hacked: -2.5,
  exploit: -2.5, exploited: -2.5, depeg: -2.5, outage: -1.5, halted: -1.5, fined: -1.5, penalty: -1.5,
};

const NEGATORS = new Set(["not", "no", "never", "without", "hardly", "neither", "nor", "isnt", "wasnt", "arent", "dont", "doesnt", "didnt", "cant", "wont"]);
const INTENSIFIERS: Record<string, number> = { very: 1.5, sharply: 1.6, strongly: 1.5, significantly: 1.4, massive: 1.6, huge: 1.5, slightly: 0.5, modestly: 0.6 };

export interface SentimentResult {
  score: number;
  label: "bullish" | "neutral" | "bearish";
  confidence: number;
  terms: { term: string; weight: number }[];
}

export const MAX_SENTIMENT_CHARS = 10_000;

export function analyzeSentiment(text: string): SentimentResult {
  const tokens = text.toLowerCase().replace(/[’']/g, "").match(/[a-z]+/g) ?? [];
  let raw = 0;
  const terms: { term: string; weight: number }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const base = LEXICON[tokens[i]];
    if (base === undefined) continue;
    let weight = base;
    for (let j = Math.max(0, i - 3); j < i; j++) {
      if (NEGATORS.has(tokens[j])) weight = -weight * 0.8;
      if (INTENSIFIERS[tokens[j]] !== undefined) weight *= INTENSIFIERS[tokens[j]];
    }
    raw += weight;
    if (terms.length < 30) terms.push({ term: tokens[i], weight: Math.round(weight * 100) / 100 });
  }
  const score = Math.round(Math.tanh(raw / 4) * 100) / 100;
  const coverage = terms.length / Math.max(1, Math.sqrt(tokens.length));
  return {
    score,
    label: score > 0.15 ? "bullish" : score < -0.15 ? "bearish" : "neutral",
    confidence: terms.length === 0 ? 0.2 : Math.round(Math.min(0.95, 0.4 + coverage * 0.3 + Math.abs(score) * 0.25) * 100) / 100,
    terms,
  };
}
