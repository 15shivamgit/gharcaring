/*
 * Small request helpers for route handlers and Server Actions (P8-T05, guides/05 §4).
 */

/**
 * The visitor's IP for rate-limit keys. The proxy in front of the app (Hostinger / local) appends
 * the address it saw to `x-forwarded-for`, so the right-most entry is the one the client can't
 * choose; anything to its left came from the client and is ignored. Falls back to `x-real-ip`,
 * then "local" (no proxy, e.g. `next start` on a laptop).
 */
export function clientIp(headers: Headers): string {
  const hops = (headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return (hops.at(-1) ?? headers.get("x-real-ip")?.trim() ?? "").slice(0, 64) || "local";
}

/**
 * The body as text, or null when it is larger than `maxBytes`. Reads the stream and stops at the
 * limit, so a huge (or chunked, length-less) body is never held in memory whole.
 */
export async function readTextCapped(request: Request, maxBytes: number): Promise<string | null> {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}
