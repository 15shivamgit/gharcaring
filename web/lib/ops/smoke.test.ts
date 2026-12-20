import { describe, expect, it } from "vitest";
import { runSmoke, smokePassed } from "./smoke";

// P8-T10 (guides/07 §5): the automated smoke test against a fake site.

const HEADERS = {
  "content-security-policy": "default-src 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=()",
  "x-frame-options": "DENY",
};
type Route = { status?: number; body?: string; headers?: Record<string, string> } | Error;

function site(origin: string, over: Record<string, Route> = {}) {
  const page = (lang: string): Route => ({ body: `<html lang="${lang}"><body>ok</body></html>`, headers: HEADERS });
  const routes: Record<string, Route> = {
    "/en": { ...page("en"), headers: { ...HEADERS, "strict-transport-security": "max-age=1" } } as Route,
    "/hi": page("hi"),
    "/en/login": page("en"),
    "/en/services/ac-repair": page("en"),
    "/": { status: 307, headers: { location: "/en" } },
    "http:/en": { status: 301, headers: { location: `${origin}/en` } },
    "/api/health": { body: "{}" },
    "/api/health/checks": { body: "{}" },
    "/api/cron/ops-watch": { status: 401 },
    "/api/webhooks/razorpay": { status: 400 },
    "/robots.txt": { body: `User-agent: *\nAllow: /\nDisallow: /en/admin\nSitemap: ${origin}/sitemap.xml\n` },
    "/sitemap.xml": { body: `<urlset><url><loc>${origin}/en</loc></url></urlset>` },
    "/.well-known/assetlinks.json": { body: '[{"target":{}}]' },
    "/manifest.webmanifest": { body: "{}" },
    "/serwist/sw.js": { body: "" },
    ...over,
  };
  const calls: string[] = [];
  const fetch = async (input: string) => {
    calls.push(input);
    const u = new URL(input);
    const key = u.protocol === "http:" && !origin.startsWith("http:") ? `http:${u.pathname}` : u.pathname;
    const r = routes[key];
    if (r instanceof Error) throw r;
    if (!r) return new Response("missing", { status: 404 });
    return new Response(r.body ?? "", { status: r.status ?? 200, headers: r.headers });
  };
  return { fetch, calls };
}
const by = (results: Awaited<ReturnType<typeof runSmoke>>) => Object.fromEntries(results.map((r) => [r.name, [r.ok, r.detail]]));

describe("runSmoke", () => {
  it("a healthy production site passes", async () => {
    const { fetch, calls } = site("https://gharcare.in");
    const results = await runSmoke("https://gharcare.in/en", { fetch, healthKey: "k".repeat(24) });
    expect(results.filter((r) => r.ok !== true)).toEqual([]);
    expect(smokePassed(results)).toBe(true);
    expect(calls).toContain(`https://gharcare.in/api/health/checks?key=${"k".repeat(24)}`);
    expect(calls).toContain("http://gharcare.in/en");
  });

  it("names what is wrong", async () => {
    const origin = "https://gharcare.in";
    const { fetch } = site(origin, {
      "/hi": { body: '<html lang="en">' },
      "/en/login": { body: '<html lang="en">[OWNER: phone]' },
      "/en/services/ac-repair": new Error("socket hang up"),
      "/en": { body: '<html lang="en">', headers: { "x-frame-options": "DENY" } },
      "/": { status: 500 },
      "http:/en": { status: 200 },
      "/api/health": { status: 503 },
      "/api/health/checks": { status: 503 },
      "/api/cron/ops-watch": { status: 503 },
      "/api/webhooks/razorpay": { status: 503 },
      "/robots.txt": { body: "User-agent: *\nDisallow: /\n" },
      "/sitemap.xml": { body: "<loc>http://localhost:3000/en</loc>" },
      "/.well-known/assetlinks.json": { body: "[]" },
      "/manifest.webmanifest": { status: 404 },
    });
    const r = by(await runSmoke(origin, { fetch, healthKey: "k".repeat(24) }));
    expect(r["page /hi"]).toEqual([false, 'no lang="hi"']);
    expect(r["page /en/login"]).toEqual([false, "shows an [OWNER: …] placeholder"]);
    expect(r["page /en/services/ac-repair"]).toEqual([false, "socket hang up"]);
    expect(r["security headers"]).toEqual([false, "missing: content-security-policy, x-content-type-options, referrer-policy, permissions-policy"]);
    expect(r.HSTS).toEqual([null, "not sent (optional; hPanel can add it)"]);
    expect(r["root redirect"]).toEqual([false, "HTTP 500"]);
    expect(r["http → https"]).toEqual([false, "HTTP 200"]);
    expect(r.health).toEqual([false, "HTTP 503"]);
    expect(r["health checks"]).toEqual([false, "Integrations health has red lines"]);
    expect(r["cron locked"]).toEqual([false, "CRON_SECRET is not set"]);
    expect(r["payment webhook"]).toEqual([null, "webhooks off (no RAZORPAY_WEBHOOK_SECRET)"]);
    expect(r["robots.txt"]).toEqual([false, "blocks the whole site"]);
    expect(r["sitemap.xml"]).toEqual([false, "lists another address: http://localhost:3000/en"]);
    expect(r["assetlinks.json"]).toEqual([null, "empty (TWA fingerprints not set)"]);
    expect(r["/manifest.webmanifest"]).toEqual([false, "HTTP 404"]);
  });

  it("more failures: wrong sitemap domain, odd answers, errors thrown", async () => {
    const origin = "https://gharcare.in";
    const { fetch } = site(origin, {
      "/robots.txt": { body: "User-agent: *\nAllow: /\nSitemap: https://other.in/sitemap.xml" },
      "/sitemap.xml": { body: "<urlset></urlset>" },
      "/.well-known/assetlinks.json": { body: "{}" },
      "/api/webhooks/razorpay": { status: 200 },
      "/api/health/checks": { status: 401 },
      "/api/cron/ops-watch": new Error("timeout"),
      "/": new Error("reset"),
      "http:/en": new Error("refused"),
      "/serwist/sw.js": new Error("dns"),
    });
    const r = by(await runSmoke(origin, { fetch, healthKey: "k" }));
    expect(r["robots.txt"]).toEqual([false, "sitemap line is not this domain"]);
    expect(r["sitemap.xml"]).toEqual([false, "no URLs"]);
    expect(r["assetlinks.json"]).toEqual([false, ""]);
    expect(r["payment webhook"]).toEqual([false, "HTTP 200"]);
    expect(r["health checks"]).toEqual([false, "HTTP 401"]);
    expect(r["cron locked"]).toEqual([false, "timeout"]);
    expect(r["root redirect"]).toEqual([false, "reset"]);
    expect(r["http → https"]).toEqual([false, "refused"]);
    expect(r["/serwist/sw.js"]).toEqual([false, "dns"]);
    const errs = site(origin, { "/api/health/checks": new Error("boom"), "/api/webhooks/razorpay": new Error("boom2"), "/robots.txt": new Error("r"), "/sitemap.xml": new Error("s"), "/.well-known/assetlinks.json": new Error("a"), "/api/health": new Error("h") });
    const e = by(await runSmoke(origin, { fetch: errs.fetch, healthKey: "k" }));
    expect([e["health checks"], e["payment webhook"], e["robots.txt"], e["sitemap.xml"], e["assetlinks.json"], e.health]).toEqual([
      [false, "boom"],
      [false, "boom2"],
      [false, "r"],
      [false, "s"],
      [false, "a"],
      [false, "h"],
    ]);
  });

  it("a local build: no https checks; no key → Integrations health skipped; a thrown non-Error", async () => {
    const origin = "http://localhost:3201";
    const { fetch } = site(origin, { "/en": { body: '<html lang="en">', headers: HEADERS } });
    const results = await runSmoke(origin, { fetch });
    const r = by(results);
    expect(r["http → https"]).toEqual([null, "skipped on a local address"]);
    expect(r.HSTS).toBeUndefined();
    expect(r["health checks"]).toEqual([null, "skipped: set HEALTH_CHECK_KEY to include Integrations health"]);
    expect(results.filter((x) => x.ok === false)).toEqual([]);
    const odd = await runSmoke("https://x.in", {
      fetch: async () => {
        throw "plain";
      },
    });
    expect(odd[0]).toEqual({ name: "page /en", ok: false, detail: "plain" });
    expect(smokePassed(odd)).toBe(false);
  });
});
