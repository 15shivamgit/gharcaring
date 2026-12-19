/*
 * Browser errors (P8-T08): an uncaught error, an unhandled promise rejection or an error boundary
 * sends a small report to our own /api/client-errors (so the page needs no Sentry script and the
 * CSP stays as it is); the server masks it and forwards it to Sentry. At most 5 per page load,
 * each different error once. Noise from browser extensions and cross-origin scripts is ignored.
 */

export const CLIENT_ERROR_URL = "/api/client-errors";
export const MAX_PER_PAGE = 5;

export type ClientErrorKind = "error" | "rejection" | "boundary";
export type ClientErrorPayload = { kind: ClientErrorKind; type: string; message: string; stack?: string; path: string };

const NOISE = [/^Script error\.?$/, /ResizeObserver loop/, /^AbortError/, /chrome-extension:|moz-extension:|safari-extension:/, /Failed to fetch|NetworkError|Load failed/];

export function clientErrorPayload(error: unknown, kind: ClientErrorKind, path: string): ClientErrorPayload | null {
  const e = error instanceof Error ? error : null;
  const message = e ? e.message : typeof error === "string" ? error : "";
  const type = e?.name ?? "Error";
  const stack = e?.stack?.slice(0, 4000);
  if (!message && !stack) return null;
  if (NOISE.some((re) => re.test(message) || re.test(`${type}: ${message}`) || (stack !== undefined && re.test(stack)))) return null;
  return { kind, type: type.slice(0, 100), message: message.slice(0, 500), ...(stack ? { stack } : {}), path: path.slice(0, 300) };
}

let sent = 0;
const seen = new Set<string>();

/** Tests: start a new "page". */
export function resetClientReporter(): void {
  sent = 0;
  seen.clear();
}

export function reportClientError(error: unknown, kind: ClientErrorKind): boolean {
  const payload = clientErrorPayload(error, kind, window.location.pathname);
  if (!payload) return false;
  const key = `${payload.type}|${payload.message}`;
  if (sent >= MAX_PER_PAGE || seen.has(key)) return false;
  sent++;
  seen.add(key);
  const body = JSON.stringify(payload);
  try {
    if (navigator.sendBeacon?.(CLIENT_ERROR_URL, new Blob([body], { type: "application/json" }))) return true;
  } catch {
    // fall through to fetch
  }
  void fetch(CLIENT_ERROR_URL, { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } }).catch(() => {});
  return true;
}
