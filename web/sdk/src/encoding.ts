// Base64 JSON helpers for x402 headers. UTF-8 safe and identical in browsers and Node.

export function encodeHeader(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function decodeHeader<T>(value: string): T {
  const binary = atob(value.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

export function tryDecodeHeader<T>(value: string | null | undefined): T | null {
  if (!value) return null;
  try {
    return decodeHeader<T>(value);
  } catch {
    return null;
  }
}
