import { describe, expect, it, vi } from "vitest";
import { buildEvent, createReportLimiter, envelope, parseDsn, parseStack, sendToSentry, type ErrorReport } from "./sentry";

// P8-T08: Sentry events without the SDK — DSN, stack frames, the masked event, the envelope, limits.

const DSN = "https://abc123@o42.ingest.sentry.io/4501";
const V8_STACK = "TypeError: x is undefined\n    at load (/app/.next/server/chunks/a.js:10:5)\n    at async run (/app/node_modules/next/dist/x.js:3:7)\n    at node:internal/process:1:1\n    at /app/.next/server/b.js?v=1:4:2";

describe("parseDsn", () => {
  it("reads a DSN or refuses it", () => {
    expect(parseDsn(DSN)).toEqual({ url: "https://o42.ingest.sentry.io/api/4501/envelope/", publicKey: "abc123", projectId: "4501", raw: DSN });
    expect(parseDsn(" https://k@sentry.example.com/prefix/7 ")?.url).toBe("https://sentry.example.com/prefix/api/7/envelope/");
    for (const bad of [undefined, null, "", "not a url", "http://k@x.io/1", "https://x.io/1", "https://k@x.io/", "https://k@x.io/abc"]) expect(parseDsn(bad), String(bad)).toBeNull();
  });
});

describe("parseStack", () => {
  it("V8 and Firefox frames, oldest first, app code marked", () => {
    expect(parseStack(V8_STACK)).toEqual([
      { filename: "/app/.next/server/b.js", function: "?", lineno: 4, colno: 2, in_app: true },
      { filename: "node:internal/process", function: "?", lineno: 1, colno: 1, in_app: false },
      { filename: "/app/node_modules/next/dist/x.js", function: "async run", lineno: 3, colno: 7, in_app: false },
      { filename: "/app/.next/server/chunks/a.js", function: "load", lineno: 10, colno: 5, in_app: true },
    ]);
    expect(parseStack("onClick@https://x.in/_next/static/c.js:1:200\n@https://x.in/a.js:2:3")).toEqual([
      { filename: "https://x.in/a.js", function: "?", lineno: 2, colno: 3, in_app: true },
      { filename: "https://x.in/_next/static/c.js", function: "onClick", lineno: 1, colno: 200, in_app: true },
    ]);
    expect(parseStack(undefined)).toEqual([]);
    expect(parseStack(Array.from({ length: 60 }, (_, i) => `    at f${i} (/a.js:${i + 1}:1)`).join("\n"))).toHaveLength(40);
  });
});

describe("buildEvent / envelope", () => {
  const report: ErrorReport = { source: "server", type: "TypeError", message: "no profile for 9876543210", stack: V8_STACK, path: "/en/app?phone=9876543210", method: "POST", tags: { routePath: "/[locale]/app", digest: undefined }, extra: { phone: "9876543210", n: 1 } };

  it("a masked node event", () => {
    const event = buildEvent(report, { now: new Date(1_700_000_000_000), environment: "staging", release: "abc" });
    expect(event.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(event).toMatchObject({
      timestamp: 1_700_000_000,
      platform: "node",
      level: "error",
      environment: "staging",
      release: "abc",
      request: { url: "/en/app", method: "POST" },
      tags: { source: "server", routePath: "/[locale]/app" },
      extra: { phone: "[private]", n: 1 },
    });
    expect((event.exception as { values: { value: string }[] }).values[0]!.value).toBe("no profile for [phone]");
    expect(event.tags).not.toHaveProperty("digest");
  });

  it("a bare browser event", () => {
    const event = buildEvent({ source: "browser", type: "", message: "x" });
    expect(event).toMatchObject({ platform: "javascript", environment: "production", exception: { values: [{ type: "Error", stacktrace: { frames: [] } }] } });
    expect(event).not.toHaveProperty("request");
    expect(event).not.toHaveProperty("release");
    expect(event).not.toHaveProperty("extra");
    expect(buildEvent({ source: "browser", type: "E", message: "x", path: "/a" }).request).toEqual({ url: "/a" });
  });

  it("the envelope has three lines", () => {
    const event = buildEvent(report);
    const lines = envelope(event, parseDsn(DSN)!, new Date("2026-12-20T00:00:00Z")).split("\n");
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[0]!)).toEqual({ event_id: event.event_id, sent_at: "2026-12-20T00:00:00.000Z", dsn: DSN });
    expect(JSON.parse(lines[1]!)).toEqual({ type: "event" });
    expect(JSON.parse(lines[2]!).event_id).toBe(event.event_id);
  });
});

describe("limits", () => {
  it("the same error once per window; at most N a minute", () => {
    const allow = createReportLimiter({ perMinute: 2, repeatMs: 1_000 });
    const a: ErrorReport = { source: "server", type: "E", message: "a" };
    expect(allow(a, 0)).toBe(true);
    expect(allow(a, 500)).toBe(false);
    expect(allow({ ...a, message: "b" }, 600)).toBe(true);
    expect(allow({ ...a, message: "c" }, 700)).toBe(false); // 2 a minute
    expect(allow(a, 60_000)).toBe(true); // new minute, window passed
  });

  it("forgets old errors when it has seen many", () => {
    const allow = createReportLimiter({ perMinute: 1000, repeatMs: 10 });
    for (let i = 0; i < 501; i++) allow({ source: "server", type: "E", message: `m${i}` }, 0);
    expect(allow({ source: "server", type: "E", message: "m0" }, 20)).toBe(true);
  });
});

describe("sendToSentry", () => {
  const ok = vi.fn(async () => new Response(null, { status: 200 }));

  it("posts the envelope with the auth header", async () => {
    expect(await sendToSentry({ source: "server", type: "E", message: "send-1" }, { fetch: ok, dsn: DSN, environment: "test", release: "r1", now: new Date(0) })).toBe("sent");
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://o42.ingest.sentry.io/api/4501/envelope/");
    expect((init.headers as Record<string, string>)["X-Sentry-Auth"]).toContain("sentry_key=abc123");
    expect(JSON.parse(String(init.body).split("\n")[2]!)).toMatchObject({ environment: "test", release: "r1" });
  });

  it("skips without a DSN or over the limit; a failure is logged, never thrown", async () => {
    expect(await sendToSentry({ source: "server", type: "E", message: "send-2" }, { fetch: ok, dsn: null })).toBe("skipped");
    vi.stubEnv("SENTRY_DSN", "");
    expect(await sendToSentry({ source: "server", type: "E", message: "send-2" }, { fetch: ok })).toBe("skipped");
    vi.unstubAllEnvs();
    expect(await sendToSentry({ source: "server", type: "E", message: "send-1" }, { fetch: ok, dsn: DSN, now: new Date(1) })).toBe("skipped"); // repeat
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendToSentry({ source: "server", type: "E", message: "send-3" }, { fetch: async () => new Response(null, { status: 429 }), dsn: DSN })).toBe("failed");
    expect(error).toHaveBeenCalledWith("[monitoring] Sentry report failed", "HTTP 429");
    expect(await sendToSentry({ source: "server", type: "E", message: "send-4" }, { fetch: () => Promise.reject("down"), dsn: DSN })).toBe("failed");
    expect(error).toHaveBeenCalledWith("[monitoring] Sentry report failed", "down");
  });

  it("reads the environment and release from env, and uses the global fetch", async () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    vi.stubEnv("SENTRY_ENVIRONMENT", "staging");
    vi.stubEnv("APP_VERSION", "v9");
    const global = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 200 }));
    expect(await sendToSentry({ source: "server", type: "E", message: "send-5" })).toBe("sent");
    expect(JSON.parse(String((global.mock.calls[0]![1] as RequestInit).body).split("\n")[2]!)).toMatchObject({ environment: "staging", release: "v9" });
    vi.unstubAllEnvs();
    vi.stubEnv("SENTRY_DSN", DSN);
    vi.stubEnv("SENTRY_ENVIRONMENT", undefined as unknown as string);
    expect(await sendToSentry({ source: "server", type: "E", message: "send-6" })).toBe("sent");
    global.mockRestore();
    vi.unstubAllEnvs();
  });
});
