// Merx webhooks (Margin alerts) are signed: X-Merx-Signature is "sha256=" and the hex HMAC-SHA256 of the raw request
// body, keyed with the secret given once when the watch was bought. Web Crypto only, so this runs in Node 20+, Deno,
// Bun, edge runtimes and browsers.

export const HEADER_WEBHOOK_SIGNATURE = "X-Merx-Signature";
export const HEADER_WEBHOOK_EVENT = "X-Merx-Event";

export type MerxWebhookType = "margin.watch_started" | "margin.alert" | "margin.recovered" | "margin.new_market";

/** The fields every event carries; each type adds its own (position, market, status…). */
export interface MerxWebhookEvent {
  type: MerxWebhookType;
  watchId: string;
  address: string;
  /** ISO time the event was made. */
  at: string;
  /** ISO time the watch ends. */
  expiresAt: string;
  /** The event in one sentence, also sent as `content` so Slack and Discord webhooks show it as is. */
  text: string;
  content: string;
  [field: string]: unknown;
}

const encoder = new TextEncoder();
const toHex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Compares two strings in time that depends only on their length. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The signature header value Merx sends for this body: "sha256=<hex>". */
export async function signMerxWebhook(secret: string, body: string | Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const data = typeof body === "string" ? encoder.encode(body) : body;
  return `sha256=${toHex(await crypto.subtle.sign("HMAC", key, data as BufferSource))}`;
}

/**
 * True only when `signature` is the one Merx made for exactly this body with this secret. Pass the raw body as it
 * arrived: JSON parsed and serialized again can differ by a single space and fail.
 */
export async function verifyMerxWebhook(options: { secret: string; body: string | Uint8Array; signature: string | null | undefined }): Promise<boolean> {
  const { secret, body, signature } = options;
  if (typeof secret !== "string" || secret.length === 0) throw new Error("verifyMerxWebhook needs the watch's secret");
  if (typeof signature !== "string" || !/^sha256=[0-9a-f]{64}$/i.test(signature.trim())) return false;
  return sameText(await signMerxWebhook(secret, body), signature.trim().toLowerCase());
}

/**
 * Reads a webhook request: checks its signature against the raw body, then parses it. Throws when the signature is
 * missing or wrong, or the body is not an event, so a handler never acts on a forged alert.
 */
export async function readMerxWebhook(request: Request, secret: string): Promise<MerxWebhookEvent> {
  const body = await request.text();
  if (!(await verifyMerxWebhook({ secret, body, signature: request.headers.get(HEADER_WEBHOOK_SIGNATURE) }))) {
    throw new Error("Merx webhook signature is missing or does not match this body");
  }
  let event: unknown;
  try {
    event = JSON.parse(body);
  } catch {
    throw new Error("Merx webhook body is not JSON");
  }
  const e = event as Partial<MerxWebhookEvent> | null;
  if (!e || typeof e !== "object" || typeof e.type !== "string" || typeof e.watchId !== "string") throw new Error("Merx webhook body is not an event");
  return e as MerxWebhookEvent;
}
