import { CORS_HEADERS } from "@merxagent/sdk/seller";

const BASE = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };

/** A JSON response that is never cached. */
export const jsonResponse = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { ...BASE, ...headers } });

/** The same, readable from any origin, for endpoints that agents call from browsers. */
export const corsJson = (status: number, body: unknown, headers: Record<string, string> = {}) => jsonResponse(status, body, { ...CORS_HEADERS, ...headers });
