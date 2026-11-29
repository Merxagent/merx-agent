// Outbound requests for skills that read public data sources. Every request has a timeout and a size limit, and any
// failure throws, so the paid call fails uncharged rather than answering from partial data.

export const USER_AGENT = "MerxAgent/1.0 (+https://merxagent.com)";

export interface FetchOptions {
  method?: "GET" | "POST";
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxBytes?: number;
}

export class SourceError extends Error {
  readonly source: string;
  readonly status: number | null;
  constructor(source: string, status: number | null, message: string) {
    super(message);
    this.name = "SourceError";
    this.source = source;
    this.status = status;
  }
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<{ status: number; text: string; headers: Headers }> {
  const host = new URL(url).host;
  let res: Response;
  try {
    res = await fetch(url, {
      method: opts.method ?? (opts.body === undefined ? "GET" : "POST"),
      headers: { "user-agent": USER_AGENT, accept: "application/json", ...(opts.body !== undefined ? { "content-type": "application/json" } : {}), ...opts.headers },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
      redirect: "follow",
      cache: "no-store",
    });
  } catch (e) {
    throw new SourceError(host, null, `${host} did not respond: ${(e as Error).message}`);
  }
  const max = opts.maxBytes ?? 2_000_000;
  const reader = res.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new SourceError(host, res.status, `${host} returned more than ${max} bytes`);
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return { status: res.status, text: new TextDecoder().decode(bytes), headers: res.headers };
}

/** JSON from a source. `allow404` returns null for a missing resource instead of throwing. */
export async function fetchJson<T>(url: string, opts: FetchOptions & { allow404?: boolean } = {}): Promise<T | null> {
  const { status, text } = await fetchText(url, opts);
  const host = new URL(url).host;
  if (status === 404 && opts.allow404) return null;
  if (status < 200 || status >= 300) throw new SourceError(host, status, `${host} answered HTTP ${status}`);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new SourceError(host, status, `${host} returned invalid JSON`);
  }
}

const cache = new Map<string, { at: number; value: Promise<unknown> }>();

/** Keeps a loaded value for `ttlMs` per server instance; concurrent callers share one request, and failures are not kept. */
export function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = load();
  cache.set(key, { at: Date.now(), value });
  value.catch(() => {
    if (cache.get(key)?.value === value) cache.delete(key);
  });
  return value;
}

/** Runs `fn` over items with at most `limit` in flight. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

export function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Empties the per-instance cache (tests only). */
export function clearCache() {
  cache.clear();
}
