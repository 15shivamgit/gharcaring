import { describe, expect, it, vi } from "vitest";
import { clientErrorIntake, parseClientReport, sameOrigin } from "./intake";

// P8-T08: /api/client-errors takes small reports from our own pages only.

const req = (headers: Record<string, string>, url = "https://gharcare.in/api/client-errors") => new Request(url, { method: "POST", headers });
const good = JSON.stringify({ kind: "error", type: "TypeError", message: "x is undefined", stack: "at a (/a.js:1:1)", path: "/en/app" });

describe("sameOrigin", () => {
  it("Sec-Fetch-Site first, else Origin against the host", () => {
    expect(sameOrigin(req({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(sameOrigin(req({ "sec-fetch-site": "cross-site", origin: "https://gharcare.in" }))).toBe(false);
    expect(sameOrigin(req({ origin: "https://gharcare.in" }))).toBe(true);
    expect(sameOrigin(req({ origin: "https://evil.example" }))).toBe(false);
    expect(sameOrigin(req({ origin: "null" }))).toBe(false);
    expect(sameOrigin(req({}))).toBe(false);
  });
});

describe("parseClientReport", () => {
  it("known fields with limits", () => {
    expect(parseClientReport(good)).toEqual({ source: "browser", type: "TypeError", message: "x is undefined", stack: "at a (/a.js:1:1)", path: "/en/app", tags: { kind: "error" } });
    expect(parseClientReport(JSON.stringify({ kind: "boundary", type: "E", message: "", path: "/" }))).toEqual({ source: "browser", type: "E", message: "", path: "/", tags: { kind: "boundary" } });
    for (const bad of ["nope", "[]", "null", "3", JSON.stringify({ kind: "other", type: "E", message: "m", path: "/" }), JSON.stringify({ kind: "error", type: 1, message: "m", path: "/" }), JSON.stringify({ kind: "error", type: "E", message: "m".repeat(501), path: "/" }), JSON.stringify({ kind: "error", type: "E", message: "m", path: "https://x" }), JSON.stringify({ kind: "error", type: "E", message: "m" }), JSON.stringify({ kind: "error", type: "E", message: "m", path: "/", stack: 5 })]) {
      expect(parseClientReport(bad), bad).toBeNull();
    }
  });
});

describe("clientErrorIntake", () => {
  const same = { "sec-fetch-site": "same-origin", "user-agent": "Mozilla/5.0 Test" };
  it("forwards a good report with the browser", async () => {
    const send = vi.fn(async () => "sent" as const);
    expect(await clientErrorIntake(req(same), { readText: async () => good, allow: () => true, send })).toBe(204);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ message: "x is undefined", tags: { kind: "error", browser: "Mozilla/5.0 Test" } }));
    await clientErrorIntake(req({ "sec-fetch-site": "same-origin" }), { readText: async () => good, allow: () => true, send });
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ tags: { kind: "error", browser: undefined } }));
  });

  it("refuses other sites, big or bad bodies, and too many", async () => {
    const send = vi.fn();
    expect(await clientErrorIntake(req({}), { readText: async () => good, allow: () => true, send })).toBe(403);
    expect(await clientErrorIntake(req(same), { readText: async () => null, allow: () => true, send })).toBe(413);
    expect(await clientErrorIntake(req(same), { readText: async () => "{", allow: () => true, send })).toBe(400);
    expect(await clientErrorIntake(req(same), { readText: async () => good, allow: () => false, send })).toBe(429);
    expect(send).not.toHaveBeenCalled();
  });

  it("uses the real sender by default", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    expect(await clientErrorIntake(req(same), { readText: async () => good, allow: () => true })).toBe(204);
    vi.unstubAllEnvs();
  });
});
