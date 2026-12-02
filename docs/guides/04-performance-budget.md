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
| Web fonts | ≤ 2 files on first paint (Inter Latin + Devanagari only when needed) | same | same |
| Hero image / illustration | Inline SVG ≤ 8 KB, or AVIF/WebP ≤ 60 KB | — | — |

Lab test profile: Lighthouse **mobile** (Moto G Power class emulation, Slow 4G throttling). Field data comes from a tiny `web-vitals` beacon (~2 KB, loaded after page load) posting to `/api/vitals`, stored in the first-party events table (ADR-018).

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
9. Use third-party scripts (analytics, chat widgets) only via `next/script` with `strategy="lazyOnload"`, and none on the critical path.

### Images & fonts
10. Use `next/image` for raster images (AVIF/WebP, correct `sizes`). Use `priority` **only** on the LCP image.
11. Compress user uploads in the browser before upload: WebP, max 1600 px, ≤ 400 KB.
12. Fonts via `next/font` (self-hosted, `display: swap`, subsetted). No external font CSS requests.
13. Always reserve space for images, maps and embeds (`width`/`height` or `aspect-ratio`) to prevent CLS.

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
| `pnpm build` output | Every PR (CI prints it) | First-load JS per route — compare with the budget |
| `@next/bundle-analyzer` (`ANALYZE=true pnpm build`) | When a route grows | Which module is big |
| **Lighthouse CI** (`.github/workflows/lighthouse.yml`) | Every PR, against `pnpm build && pnpm start` in CI (no preview URLs on Hostinger) | Scores + assertions (`budgets.json`) — fails the check if below budget |
| `web-vitals` beacon → events table | Continuous | Real-user LCP/INP/CLS per route (admin report) |
| Real low-end phone test | End of each phase | Manual run of the key flows on a ~₹8–10K Android phone over mobile data |

### `lighthouserc` assertions (starting point)
```json
{
  "ci": {
    "assert": {
      "assertions": {
        "categories:performance": ["error", { "minScore": 0.9 }],
        "categories:accessibility": ["error", { "minScore": 0.95 }],
        "largest-contentful-paint": ["error", { "maxNumericValue": 2500 }],
        "cumulative-layout-shift": ["error", { "maxNumericValue": 0.1 }],
        "total-byte-weight": ["warn", { "maxNumericValue": 512000 }]
      }
    }
  }
}
```

## 4. Performance review checklist (per PR touching UI)

- [ ] No new `"use client"` at page or layout level without a reason
- [ ] New dependency? Size checked on bundlephobia / pkg-size, and justified in the PR
- [ ] Heavy components lazy-loaded
- [ ] Images sized, optimized, and space reserved
- [ ] Lists paginated, queries select specific columns, indexes exist
- [ ] Lighthouse CI green
