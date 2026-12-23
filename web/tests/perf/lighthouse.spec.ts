import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import path from "node:path";
import { chromium, expect, test, type BrowserContext } from "@playwright/test";
import { approvedPartner, bookAc, customerWithAddress, queryDb } from "../e2e/helpers";
import { BUDGETS, FRAMEWORK_JS_KB, type BudgetKind } from "./budgets";

/*
 * P8-T06: Lighthouse (mobile, simulated Slow 4G + 4× CPU) on every key route, checked against
 * the budgets in guides/04 §1. Runs alone after the other e2e projects (`pnpm perf:audit` runs
 * only this). The table goes to test-results/perf/report.md (and the CI job summary).
 *
 * PERF_RUNS (default 3): runs per route; each number reported is the median of that number over the runs.
 */

const RUNS = Math.max(1, Number(process.env.PERF_RUNS ?? 3));
const OUT_DIR = path.join("test-results", "perf");
const DEBUG_PORT = 9333;

type Route = { name: string; path: string; kind: BudgetKind; as?: "customer" | "partner" };

type Result = {
  route: Route;
  performance: number;
  accessibility: number;
  lcpMs: number;
  /** LCP as it happened in the unthrottled browser, for reading the simulated number (ADR-037). */
  observedLcpMs: number;
  cls: number;
  tbtMs: number;
  /** Script transfer requested up to the load event: the page's own first-load JS. */
  scriptKb: number;
  /** Script fetched after the load event: link prefetches of the next pages (shown, not budgeted). */
  prefetchKb: number;
  pageKb: number;
  fonts: number;
};

const kb = (bytes: number) => Math.round(bytes / 1024);

/** Each metric's own median over the runs (one slow run moves no number on its own). */
function medianOf(route: Route, runs: Result[]): Result {
  const median = (key: Exclude<keyof Result, "route">) => {
    const values = runs.map((r) => r[key]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)]!;
  };
  return {
    route,
    performance: median("performance"),
    accessibility: median("accessibility"),
    lcpMs: median("lcpMs"),
    observedLcpMs: median("observedLcpMs"),
    cls: median("cls"),
    tbtMs: median("tbtMs"),
    scriptKb: median("scriptKb"),
    prefetchKb: median("prefetchKb"),
    pageKb: median("pageKb"),
    fonts: median("fonts"),
  };
}

function cookieHeader(cookies: Awaited<ReturnType<BrowserContext["cookies"]>>): string {
  return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

test("key routes are within the performance budget (guides/04)", async ({ browser, baseURL }) => {
  test.setTimeout(30 * 60_000);

  // A customer with a booking, and a partner with that booking assigned (fresh numbers each run).
  // The long test timeout is for Lighthouse; a stuck setup step fails after 30 s instead.
  const customer = await browser.newContext();
  const customerPage = await customer.newPage();
  customerPage.setDefaultTimeout(30_000);
  await customerWithAddress(customerPage);
  const bookingId = await bookAc(customerPage);
  const partner = await browser.newContext();
  const partnerPage = await partner.newPage();
  partnerPage.setDefaultTimeout(30_000);
  const mechanicId = await approvedPartner(partnerPage);
  await queryDb(
    "UPDATE bookings SET mechanic_id = ?, status = 'assigned', assigned_at = UTC_TIMESTAMP(3) WHERE id = ?",
    [mechanicId, bookingId],
  );
  await partnerPage.goto("/en/partner");
  await expect(partnerPage).toHaveURL(/\/en\/partner$/);
  // The session cookie cache lasts 5 minutes (lib/auth/config.ts) and a real browser keeps the
  // cookies the server refreshes, so each signed-in route takes the user's current cookies.
  const users = { customer: { context: customer, page: customerPage }, partner: { context: partner, page: partnerPage } };
  async function cookiesFor(as: Route["as"], at: string): Promise<Record<string, string> | undefined> {
    if (!as) return undefined;
    const { context, page } = users[as];
    await page.goto(at);
    await expect(page).toHaveURL(new RegExp(`${at}$`));
    return { Cookie: cookieHeader(await context.cookies()) };
  }

  const only = process.env.PERF_ROUTES?.split(",").map((s) => s.trim().toLowerCase());
  const allRoutes: Route[] = [
    { name: "Home", path: "/en", kind: "public" },
    { name: "Service page", path: "/en/services/ac-repair", kind: "public" },
    { name: "City page", path: "/en/begusarai/ac-repair", kind: "public" },
    { name: "Login", path: "/en/login", kind: "app" },
    { name: "App home", path: "/en/app", kind: "app", as: "customer" },
    { name: "Booking step 1", path: "/en/app/book/ac-repair", kind: "app", as: "customer" },
    { name: "Booking detail", path: `/en/app/bookings/${bookingId}`, kind: "app", as: "customer" },
    { name: "Partner home", path: "/en/partner", kind: "app", as: "partner" },
    { name: "Job detail", path: `/en/partner/jobs/${bookingId}`, kind: "app", as: "partner" },
  ];
  // PERF_ROUTES="home,job detail" audits only those (local debugging).
  const routes = only ? allRoutes.filter((r) => only.includes(r.name.toLowerCase())) : allRoutes;

  const { default: lighthouse } = await import("lighthouse");
  // A fresh browser per run: nothing (cookies the server set, cache, service worker) carries over.
  const launch = () =>
    chromium.launch({ channel: process.env.GITHUB_ACTIONS ? "chromium" : "chrome", args: [`--remote-debugging-port=${DEBUG_PORT}`] });
  const results: Result[] = [];
  try {
    for (const route of routes) {
      const runs: Result[] = [];
      for (let i = 0; i < RUNS; i += 1) {
        console.log(`Lighthouse: ${route.name} (run ${i + 1} of ${RUNS})`);
        const extraHeaders = await cookiesFor(route.as, route.path);
        const chrome = await launch();
        const runner = await lighthouse(`${baseURL}${route.path}`, {
          port: DEBUG_PORT,
          output: "json",
          logLevel: "error",
          onlyCategories: ["performance", "accessibility"],
          extraHeaders,
        }).finally(() => chrome.close());
        const lhr = runner!.lhr;
        // The full report of every run, for digging into a miss (test-results is not committed).
        mkdirSync(OUT_DIR, { recursive: true });
        writeFileSync(path.join(OUT_DIR, `${route.name.toLowerCase().replace(/\W+/g, "-")}-${i + 1}.json`), JSON.stringify(lhr));
        expect(lhr.runtimeError, `${route.name}: ${lhr.runtimeError?.message}`).toBeUndefined();
        // A signed-in page that sent us to /login would measure the wrong page.
        const requests = (
          lhr.audits["network-requests"]?.details as unknown as {
            items: { url: string; statusCode: number; resourceType?: string; transferSize?: number; networkRequestTime?: number }[];
          }
        ).items;
        const documents = requests
          .filter((r) => r.resourceType === "Document")
          .map((r) => `${r.statusCode} ${r.url}`);
        expect(new URL(lhr.finalDisplayedUrl).pathname, `${route.name}: ${documents.join(" → ")}`).toBe(route.path);
        const summary = (lhr.audits["resource-summary"]?.details as unknown as { items: { resourceType: string; transferSize: number; requestCount: number }[] }).items;
        const of = (type: string) => summary.find((s) => s.resourceType === type);
        const metrics = (lhr.audits.metrics?.details as unknown as { items: { observedLargestContentfulPaint?: number; observedLoad?: number }[] } | undefined)
          ?.items[0];
        // First-load JS = scripts requested by the load event. Next.js prefetches the routes that
        // visible links point to (home, /services…) once the page is idle; those come later and
        // depend on timing, so they are reported but not held to the page's budget.
        const loadAt = metrics?.observedLoad ?? Number.POSITIVE_INFINITY;
        const scripts = requests.filter((r) => r.resourceType === "Script");
        const bytes = (list: typeof scripts) => list.reduce((n, r) => n + (r.transferSize ?? 0), 0);
        const prefetched = scripts.filter((r) => (r.networkRequestTime ?? 0) > loadAt);
        runs.push({
          route,
          performance: Math.round((lhr.categories.performance?.score ?? 0) * 100),
          accessibility: Math.round((lhr.categories.accessibility?.score ?? 0) * 100),
          lcpMs: Math.round(lhr.audits["largest-contentful-paint"]?.numericValue ?? 0),
          observedLcpMs: Math.round(metrics?.observedLargestContentfulPaint ?? 0),
          cls: Number((lhr.audits["cumulative-layout-shift"]?.numericValue ?? 0).toFixed(3)),
          tbtMs: Math.round(lhr.audits["total-blocking-time"]?.numericValue ?? 0),
          scriptKb: kb(bytes(scripts) - bytes(prefetched)),
          prefetchKb: kb(bytes(prefetched)),
          pageKb: kb(of("total")?.transferSize ?? 0),
          fonts: of("font")?.requestCount ?? 0,
        });
      }
      results.push(medianOf(route, runs));
    }
  } finally {
    await customer.close();
    await partner.close();
  }

  const report = table(results);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(path.join(OUT_DIR, "report.md"), report);
  writeFileSync(path.join(OUT_DIR, "results.json"), JSON.stringify(results, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  console.log(`\n${report}`);

  for (const r of results) {
    const b = BUDGETS[r.route.kind];
    const at = `${r.route.name} (${r.route.kind})`;
    expect.soft(r.performance, `${at}: performance score`).toBeGreaterThanOrEqual(b.performance);
    expect.soft(r.accessibility, `${at}: accessibility score`).toBeGreaterThanOrEqual(b.accessibility);
    expect.soft(r.lcpMs, `${at}: LCP (ms)`).toBeLessThanOrEqual(b.lcpMs);
    expect.soft(r.observedLcpMs, `${at}: observed LCP (ms)`).toBeLessThanOrEqual(b.observedLcpMs);
    expect.soft(r.cls, `${at}: CLS`).toBeLessThanOrEqual(b.cls);
    expect.soft(r.scriptKb - FRAMEWORK_JS_KB, `${at}: JS over the framework (KB)`).toBeLessThanOrEqual(b.extraJsKb);
    expect.soft(r.pageKb, `${at}: page weight (KB)`).toBeLessThanOrEqual(b.pageKb);
    expect.soft(r.fonts, `${at}: font files`).toBeLessThanOrEqual(b.fonts);
  }
});

function table(results: Result[]): string {
  const rows = results.map((r) => {
    const b = BUDGETS[r.route.kind];
    const mark = (ok: boolean, text: string | number) => (ok ? String(text) : `**${text}** ✗`);
    const extra = r.scriptKb - FRAMEWORK_JS_KB;
    return [
      `${r.route.name} \`${r.route.path.replace(/[0-9a-f-]{36}/, "[id]")}\``,
      r.route.kind,
      mark(r.performance >= b.performance, r.performance),
      mark(r.accessibility >= b.accessibility, r.accessibility),
      mark(r.lcpMs <= b.lcpMs, (r.lcpMs / 1000).toFixed(2)),
      mark(r.observedLcpMs <= b.observedLcpMs, (r.observedLcpMs / 1000).toFixed(2)),
      mark(r.cls <= b.cls, r.cls),
      r.tbtMs,
      mark(extra <= b.extraJsKb, `${r.scriptKb} (${extra >= 0 ? "+" : ""}${extra})`) + (r.prefetchKb ? ` · ${r.prefetchKb} prefetched` : ""),
      mark(r.pageKb <= b.pageKb, r.pageKb),
      mark(r.fonts <= b.fonts, r.fonts),
    ].join(" | ");
  });
  return [
    `### Lighthouse mobile (median of ${RUNS})`,
    "",
    "| Route | Budget | Perf | A11y | LCP s | Observed LCP s | CLS | TBT ms | JS KB (vs framework) | Page KB | Fonts |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map((r) => `| ${r} |`),
    "",
  ].join("\n");
}
