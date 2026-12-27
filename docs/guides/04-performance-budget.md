# 04 — Performance Budget ("lightweight & fast")

Our users are on ₹8,000–15,000 Android phones with patchy 4G. **Performance is a feature.** These budgets are enforced in CI. A PR that breaks them must either fix the regression or record a justification in DECISIONS.md.

---

## 1. Budgets

| Metric | Public pages (`/`, `/services/*`, city pages) | App pages (`/app`, `/partner`) | Admin |
|---|---|---|---|
| Lighthouse mobile performance | **≥ 90** | ≥ 80 | — |
| LCP (p75, field) | ≤ 2.0 s | ≤ 2.5 s | — |
| INP (p75, field) | ≤ 200 ms | ≤ 200 ms | ≤ 300 ms |
| CLS | ≤ 0.05 | ≤ 0.1 | ≤ 0.1 |
| Our client JS on top of the framework baseline (gzip) — ADR-026 | **≤ +25 KB** | **≤ +60 KB** (excluding lazy map chunk) | ≤ +150 KB |
| Total first-load JS (gzip), for trend tracking | ~190 KB measured at P0 (framework ≈ 186 KB) | — | — |
| Total page weight (first visit) | ≤ 500 KB | ≤ 800 KB | — |
| Web fonts | ≤ 2 files on first paint (Instrument Sans Latin, + Mulish on website pages; Devanagari only when Hindi text is shown) | same | same |
| Hero image / illustration | Inline SVG ≤ 8 KB, or AVIF/WebP ≤ 60 KB on a phone (`sizes` must give the image's real width, margins taken off, or the browser picks a bigger file) | — | — |

Lab test profile: Lighthouse **mobile** (Moto G Power class emulation, Slow 4G throttling). The lab check (`pnpm perf:audit`, §3) holds public pages to **lab LCP ≤ 2.5 s** and signed-in app pages to **lab LCP ≤ 4.5 s** (ADR-037: their content streams in after the shell, and Lighthouse's simulation counts all page JS before it; the 2.5 s field p75 target above is unchanged), every page to an **observed (unthrottled) LCP ≤ 1.5 s**, and, on top of the table above, **accessibility ≥ 95**. The budgets it uses live in `web/tests/perf/budgets.ts` — change them here first, then there. Field data will come from a tiny `web-vitals` beacon (~2 KB, loaded after page load) posting to `/api/vitals`, stored in the first-party events table (ADR-018) — **not built yet** (P0-T10).

Reference thresholds (Google, unchanged for 2026): LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1, measured at the 75th percentile.

## 2. Rules

### Rendering
1. **Server Components by default.** A `"use client"` file must be a leaf component, not a whole page. Ask: "Does this need state, effects or browser APIs?"
2. Marketing pages are **statically generated** (`generateStaticParams`) so the Node.js server only serves cached HTML (Hostinger's CDN in front, if enabled).
3. Stream slow sections with `<Suspense>` + skeletons. Never block the whole page on one query.
4. Avoid request waterfalls: fetch in parallel (`Promise.all`) in server components.

### JavaScript
5. **Lazy-load heavy features** with `next/dynamic` (`ssr: false` where browser-only):
   - MapLibre (~200 KB gzip) — only on address picker, tracking and admin live map.
   - Image compression / cropper — only on upload screens.
   - PDF invoice generation — on demand (better: server-side).
   - Charts — admin only.
6. **Forbidden on customer/partner pages** without an ADR: moment.js, full lodash, chart libraries, animation libraries (framer-motion is OK only in admin), Google Maps JS SDK on non-map pages, jQuery, CSS-in-JS runtimes.
7. Prefer native platform features: `<dialog>`, CSS `scroll-snap`, `Intl.NumberFormat` (₹ formatting), `Intl.DateTimeFormat`, CSS animations.
8. Use `optimizePackageImports` for icon libraries. Import icons individually.
8a. **No zod in the browser** (~34 KB gzip). A `"use client"` file imports limits and patterns from a zod-free module (`lib/validation/booking-limits.ts`, `mechanic-limits.ts`, `lib/complaints/limits.ts`, `lib/cms/announcement-view.ts`); the schema module re-exports them for the server. A module with a top-level `z.object(…)` is never tree-shaken (P8-T06).
8b. **No `Buffer` in a file the browser imports.** Webpack, which builds the deployed app (guides/07 §2), then adds an 8 KB stand-in to every page that loads it; Turbopack drops the unused code, so `pnpm build` doesn't show it. Put such helpers in a `server-only` file (`lib/brand/svg-data-uri.ts`).
9. Use third-party scripts (analytics, chat widgets) only via `next/script` with `strategy="lazyOnload"`, and none on the critical path.

### Images & fonts
10. Use `next/image` for raster images (AVIF/WebP, correct `sizes`). Use `priority` **only** on the LCP image.
11. Compress user uploads in the browser before upload: WebP, max 1600 px, ≤ 400 KB.
12. Fonts via `next/font` (self-hosted, `display: swap`, subsetted). No external font CSS requests.
13. Always reserve space for images, maps and embeds (`width`/`height` or `aspect-ratio`) to prevent CLS.
13a. The **₹ sign** comes from the phone's own font (`"Rupee Local"` in `globals.css`, `local()` sources): one rule for every web font, so a missing glyph never pulls an extra file (Inter, used before 2026-12-20, had it only in latin-ext (~86 KB)) and Noto Sans Devanagari only in its whole file. Noto Sans Devanagari is **not preloaded** (`preload: false`); its unicode-range loads it only on pages with Hindi text.
13b. Don't hide a page's main content until hydration (no "render only in the browser" skeleton for a form): render it on the server and fill in browser-only state (sessionStorage drafts) right after hydration. A card that only the browser can decide on (the push card) goes **last** on the page, so nothing moves when it appears (P8-T06).

### Data
14. Select only the columns you need (`db.select({ id: bookings.id, code: bookings.code, status: bookings.status })`), never all columns in list queries.
15. Paginate lists (20 per page, cursor-based on `created_at`).
16. Add database indexes for every filter and sort used in lists (see `03-data-model.md`). Check slow queries with `EXPLAIN` (and the MySQL slow-query log if hPanel exposes it).
17. Polling (live tracking, ADR-030): poll only on screens that need it (~10 s), pause while the tab is hidden, and stop on unmount.
18. Use TanStack Query `staleTime` sensibly (catalog 1 h, bookings 30 s, polled screens: `refetchInterval` ~10 s).

### Interaction (INP)
19. Keep event handlers light. Defer heavy work with `startTransition` or `requestIdleCallback`.
20. Debounce search inputs (300 ms), especially address autocomplete, which also saves API calls.
21. Use optimistic UI for toggles (online/offline, mark read).

### Caching & PWA
22. The service worker precaches the app shell. Repeat visits must render the shell from cache in < 1 s.
23. Use immutable caching for hashed static assets (Next.js default). Use `stale-while-revalidate` for marketing pages.

## 3. How we measure

| Tool | When | What |
|---|---|---|
| `pnpm build` output | Every PR (CI prints it) | Which routes are static / partial prerender / dynamic |
| `pnpm next analyze` (built into Next.js 16, Turbopack; `--output` writes `.next/diagnostics/analyze`, `next analyze export --route …` streams JSON Lines) | When a route grows | Which module is big, and who imports it |
| **Lighthouse audit** — `pnpm perf:audit` (Playwright project `perf`, `web/tests/perf/lighthouse.spec.ts`) | Every push: the last project of the CI `e2e` job, against `pnpm build:hostinger && pnpm start`, the build that is deployed (no preview URLs on Hostinger). Locally after `pnpm build:hostinger` | Mobile Lighthouse on the key routes (home, service page, city page, login, app home, booking step 1, booking detail, partner home, job detail) with a fresh customer + booking and a partner with that job; median of `PERF_RUNS` (default 3) runs per route. Fails if any route is over budget. Table in `web/test-results/perf/report.md` and the CI job summary; full reports per run next to it. `PERF_ROUTES="home,job detail"` audits only those |
| `web-vitals` beacon → events table | Continuous (not built yet, P0-T10) | Real-user LCP/INP/CLS per route (admin report) |
| Real low-end phone test | End of each phase | Manual run of the key flows on a ~₹8–10K Android phone over mobile data |

### What the audit checks (per route, `web/tests/perf/budgets.ts`)
Performance score, accessibility score (≥ 95), lab LCP (public ≤ 2.5 s, app ≤ 4.5 s — ADR-037), observed LCP in the unthrottled browser (≤ 1.5 s), CLS, script transfer up to the load event minus the framework baseline (186 KB; Next.js link prefetches of the next pages arrive after load and are shown as "prefetched", not budgeted — they depend on timing, which is why CI once saw +27 KB on the service page), total page weight and font files — each against the public or app column of §1. Lighthouse CI (`lhci`, `budgets.json`) was the first plan; the audit runs Lighthouse from Playwright instead, because the signed-in routes need a real session (customer and partner made through the UI, cookies passed to Lighthouse) and the e2e job already has the built server, the database and the fake services (P8-T06).

**Lab numbers depend on the machine.** Lighthouse's simulated throttling multiplies the host's own CPU time by 4, so a busy laptop scores lower than the CI runner. The CI number is the one that counts; locally, close other heavy programs or use `PERF_RUNS=3`.

## 4. Performance review checklist (per PR touching UI)

- [ ] No new `"use client"` at page or layout level without a reason
- [ ] New dependency? Size checked on bundlephobia / pkg-size, and justified in the PR
- [ ] Heavy components lazy-loaded
- [ ] Images sized, optimized, and space reserved
- [ ] Lists paginated, queries select specific columns, indexes exist
- [ ] `pnpm perf:audit` green (the CI e2e job runs it)
