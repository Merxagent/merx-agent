import type { Token } from "./data";

export function formatAmount(amount: number, token: Token): string {
  const digits =
    token === "ETH"
      ? { minimumFractionDigits: 0, maximumFractionDigits: 4 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 3 };
  return `${amount.toLocaleString("en-US", digits)} ${token}`;
}

export function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

export function formatLatency(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`;
}

export function shortHex(value: string, head = 6, tail = 4): string {
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function timeAgo(seconds: number): string {
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
