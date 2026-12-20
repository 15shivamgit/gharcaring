/*
 * Automated smoke test of a deployed site (P8-T10, guides/07 §5): read-only requests only — pages,
 * health, security headers, the locked cron and webhook routes, robots / sitemap, the Play apps'
 * asset links and the PWA files. Nothing is written. Run by `pnpm smoke <url>` (scripts/smoke.ts).
 * Signing in, booking, push and the map stay manual (the §5 checklist).
 */

export type SmokeResult = { name: string; ok: boolean | null; detail: string };
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const SECURITY_HEADERS = ["content-security-policy", "x-content-type-options", "referrer-policy", "permissions-policy", "x-frame-options"] as const;
const PLACEHOLDER = "[OWNER:";

export async function runSmoke(base: string, { fetch, healthKey = "" }: { fetch: Fetch; healthKey?: string }): Promise<SmokeResult[]> {
  const origin = new URL(base).origin;
  const local = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
  const results: SmokeResult[] = [];
  const add = (name: string, ok: boolean | null, detail = "") => results.push({ name, ok, detail });
  const get = async (path: string, init?: RequestInit) => {
    try {
      return await fetch(`${origin}${path}`, { redirect: "manual", ...init });
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  };
  const failed = (name: string, r: Response | Error) => add(name, false, r instanceof Error ? r.message : `HTTP ${r.status}`);

  // Pages.
  for (const path of ["/en", "/hi", "/en/login", "/en/services/ac-repair"]) {
    const r = await get(path);
    if (r instanceof Error || r.status !== 200) {
      failed(`page ${path}`, r);
      continue;
    }
    const html = await r.text();
    const lang = path.startsWith("/hi") ? "hi" : "en";
    if (!html.includes(`lang="${lang}"`)) add(`page ${path}`, false, `no lang="${lang}"`);
    else if (html.includes(PLACEHOLDER)) add(`page ${path}`, false, `shows an ${PLACEHOLDER} …] placeholder`);
    else add(`page ${path}`, true);
    if (path === "/en") {
      const missing = SECURITY_HEADERS.filter((h) => !r.headers.get(h));
      add("security headers", missing.length === 0, missing.length ? `missing: ${missing.join(", ")}` : "");
      if (!local) {
        const hsts = r.headers.get("strict-transport-security");
        add("HSTS", hsts ? true : null, hsts ? "" : "not sent (optional; hPanel can add it)");
      }
    }
  }

  // The bare domain opens the default language.
  const root = await get("/");
  if (root instanceof Error) failed("root redirect", root);
  else add("root redirect", [301, 302, 307, 308].includes(root.status) || root.status === 200, `HTTP ${root.status}`);

  // HTTPS: plain http goes to https.
  if (local) add("http → https", null, "skipped on a local address");
  else {
    const plain = await fetch(`${origin.replace(/^https:/, "http:")}/en`, { redirect: "manual" }).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
    if (plain instanceof Error) failed("http → https", plain);
    else {
      const to = plain.headers.get("location") ?? "";
      add("http → https", [301, 302, 307, 308].includes(plain.status) && to.startsWith("https://"), `HTTP ${plain.status}`);
    }
  }

  // Health.
  const health = await get("/api/health");
  if (health instanceof Error || health.status !== 200) failed("health", health);
  else add("health", true);
  if (!healthKey) add("health checks", null, "skipped: set HEALTH_CHECK_KEY to include Integrations health");
  else {
    const checks = await get(`/api/health/checks?key=${encodeURIComponent(healthKey)}`);
    if (checks instanceof Error) failed("health checks", checks);
    else add("health checks", checks.status === 200, checks.status === 503 ? "Integrations health has red lines" : `HTTP ${checks.status}`);
  }

  // Locked routes: 401 / 400 means the secret is set; 503 means it is missing.
  const cron = await get("/api/cron/ops-watch");
  if (cron instanceof Error) failed("cron locked", cron);
  else add("cron locked", cron.status === 401, cron.status === 503 ? "CRON_SECRET is not set" : `HTTP ${cron.status}`);
  const hook = await get("/api/webhooks/razorpay", { method: "POST", body: "{}", headers: { "content-type": "application/json", "x-razorpay-signature": "smoke" } });
  if (hook instanceof Error) failed("payment webhook", hook);
  else add("payment webhook", hook.status === 400 ? true : hook.status === 503 ? null : false, hook.status === 503 ? "webhooks off (no RAZORPAY_WEBHOOK_SECRET)" : `HTTP ${hook.status}`);

  // Search engines and apps.
  const robots = await get("/robots.txt");
  if (robots instanceof Error || robots.status !== 200) failed("robots.txt", robots);
  else {
    const text = await robots.text();
    const blocksAll = /^Disallow:\s*\/\s*$/m.test(text);
    add("robots.txt", !blocksAll && text.includes(`${origin}/sitemap.xml`), blocksAll ? "blocks the whole site" : text.includes(`${origin}/sitemap.xml`) ? "" : "sitemap line is not this domain");
  }
  const sitemap = await get("/sitemap.xml");
  if (sitemap instanceof Error || sitemap.status !== 200) failed("sitemap.xml", sitemap);
  else {
    const locs = [...(await sitemap.text()).matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1]!);
    const foreign = locs.filter((l) => !l.startsWith(`${origin}/`));
    add("sitemap.xml", locs.length > 0 && foreign.length === 0, locs.length === 0 ? "no URLs" : foreign.length ? `lists another address: ${foreign[0]}` : "");
  }
  const links = await get("/.well-known/assetlinks.json");
  if (links instanceof Error || links.status !== 200) failed("assetlinks.json", links);
  else {
    const body = (await links.json()) as unknown;
    add("assetlinks.json", Array.isArray(body) ? (body.length > 0 ? true : null) : false, Array.isArray(body) && body.length === 0 ? "empty (TWA fingerprints not set)" : "");
  }
  for (const path of ["/manifest.webmanifest", "/serwist/sw.js"]) {
    const r = await get(path);
    if (r instanceof Error || r.status !== 200) failed(path, r);
    else add(path, true);
  }
  return results;
}

/** Exit status: failures fail; skipped ones don't. */
export const smokePassed = (results: readonly SmokeResult[]) => results.every((r) => r.ok !== false);
