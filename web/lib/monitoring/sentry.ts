import { scrubPath, scrubText, scrubValue } from "./scrub";

/*
 * Error reporting without the Sentry SDK (P8-T08, owner's choice: no new package, no client
 * bundle cost). Server errors (instrumentation.ts) and browser errors (/api/client-errors) are
 * turned into Sentry events here and posted to Sentry's envelope endpoint with plain `fetch`.
 * Pure parts (DSN, stack, event, envelope, the limiter) are exported for the tests.
 */

export type Dsn = { url: string; publicKey: string; projectId: string; raw: string };

/** `https://<key>@o1.ingest.sentry.io/<project>` → where and how to post; null when unusable. */
export function parseDsn(raw: string | undefined | null): Dsn | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    const parts = u.pathname.split("/").filter(Boolean);
    const projectId = parts.pop();
    if (u.protocol !== "https:" || !u.username || !projectId || !/^\d+$/.test(projectId)) return null;
    const prefix = parts.length ? `/${parts.join("/")}` : "";
    return { url: `https://${u.host}${prefix}/api/${projectId}/envelope/`, publicKey: u.username, projectId, raw: raw.trim() };
  } catch {
    return null;
  }
}

export type Frame = { filename: string; function: string; lineno?: number; colno?: number; in_app: boolean };

const V8 = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/;
const GECKO = /^\s*(.*?)@(.+?):(\d+):(\d+)$/;

/** Stack frames, oldest call first (Sentry's order); at most 40. Code paths keep no query string. */
export function parseStack(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split("\n")) {
    const m = V8.exec(line) ?? GECKO.exec(line);
    if (!m) continue;
    const filename = m[2]!.split("?")[0]!;
    frames.push({ filename, function: m[1] || "?", lineno: Number(m[3]), colno: Number(m[4]), in_app: !filename.includes("node_modules") && !filename.startsWith("node:") });
  }
  return frames.slice(0, 40).reverse();
}

export type ErrorReport = {
  source: "server" | "browser";
  type: string;
  message: string;
  stack?: string;
  /** Where it happened: a path, the query string is dropped. */
  path?: string;
  method?: string;
  tags?: Record<string, string | undefined>;
  extra?: Record<string, unknown>;
};

export type SentryEvent = Record<string, unknown> & { event_id: string };

const hex32 = () => crypto.randomUUID().replaceAll("-", "");

/** The scrubbed Sentry event for a report. */
export function buildEvent(report: ErrorReport, { now = new Date(), environment = "production", release }: { now?: Date; environment?: string; release?: string } = {}): SentryEvent {
  const tags: Record<string, string> = { source: report.source };
  for (const [key, value] of Object.entries(report.tags ?? {})) if (value) tags[key] = scrubText(value).slice(0, 200);
  return {
    event_id: hex32(),
    timestamp: now.getTime() / 1000,
    platform: report.source === "server" ? "node" : "javascript",
    level: "error",
    environment,
    ...(release ? { release } : {}),
    exception: {
      values: [{ type: report.type.slice(0, 100) || "Error", value: scrubText(report.message).slice(0, 1000), stacktrace: { frames: parseStack(report.stack) } }],
    },
    ...(report.path ? { request: { url: scrubPath(report.path), ...(report.method ? { method: report.method } : {}) } } : {}),
    tags,
    ...(report.extra ? { extra: scrubValue(report.extra) } : {}),
  };
}

/** Sentry's envelope: a header line, the item header, the event. */
export function envelope(event: SentryEvent, dsn: Dsn, now = new Date()): string {
  return [JSON.stringify({ event_id: event.event_id, sent_at: now.toISOString(), dsn: dsn.raw }), JSON.stringify({ type: "event" }), JSON.stringify(event)].join("\n");
}

/**
 * At most `perMinute` reports a minute, and the same error (type + message + top frame) once per
 * `repeatMs`: a crash loop can't use up Sentry's free quota or slow the server.
 */
export function createReportLimiter({ perMinute = 20, repeatMs = 5 * 60_000 } = {}) {
  let windowStart = 0;
  let used = 0;
  const seen = new Map<string, number>();
  return (report: ErrorReport, now = Date.now()): boolean => {
    const key = `${report.source}|${report.type}|${report.message.slice(0, 200)}|${parseStack(report.stack).at(-1)?.filename ?? ""}`;
    const last = seen.get(key);
    if (last !== undefined && now - last < repeatMs) return false;
    if (now - windowStart >= 60_000) {
      windowStart = now;
      used = 0;
    }
    if (used >= perMinute) return false;
    used++;
    seen.set(key, now);
    if (seen.size > 500) for (const [k, at] of seen) if (now - at >= repeatMs) seen.delete(k);
    return true;
  };
}

type Sender = { fetch?: typeof fetch; dsn?: string | null; environment?: string; release?: string; now?: Date };

const limiter = createReportLimiter();

/**
 * Sends one report to Sentry. Without `SENTRY_DSN` (local, CI) or over the limit it only logs.
 * Never throws: reporting must not break the request it reports on.
 */
export async function sendToSentry(report: ErrorReport, deps: Sender = {}): Promise<"sent" | "skipped" | "failed"> {
  const dsn = parseDsn(deps.dsn === undefined ? process.env.SENTRY_DSN : deps.dsn);
  const now = deps.now ?? new Date();
  if (!dsn || !limiter(report, now.getTime())) return "skipped";
  const event = buildEvent(report, { now, environment: deps.environment ?? process.env.SENTRY_ENVIRONMENT ?? "production", release: deps.release ?? process.env.APP_VERSION });
  try {
    const response = await (deps.fetch ?? fetch)(dsn.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=gharcare/1.0`,
      },
      body: envelope(event, dsn, now),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return "sent";
  } catch (error) {
    console.error("[monitoring] Sentry report failed", error instanceof Error ? error.message : error);
    return "failed";
  }
}
