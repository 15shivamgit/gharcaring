# Phase 0 — Foundation & Project Setup

**Goal:** an empty but **deployed** app. It has the design system, Hindi/English and PWA install, and it opens on a real phone over HTTPS.
**Milestone:** M0 — Skeleton live · **Estimate:** 4–6 days
**Specs:** `02-architecture.md`, `DECISIONS.md` (ADR-001, 002, 008, 009, 011, 014, 015, 030), `guides/03`, `guides/04`

Format: `[ ]` status · ID · title · size (S ≤ ½ day, M ≤ 2 days)

---

### [ ] P0-T00 · Discovery interviews in Begusarai (before coding) · `M` (owner + developer)
**Goal:** check our assumptions with real people before building. This is cheap and avoids building the wrong thing.
**Steps:**
- **10 mechanics** (15 min each). Ask:
  - Which appliances do you repair?
  - How do you get work today?
  - What phone do you use? Android version, data plan?
  - Comfortable with apps, UPI, uploading photos?
  - Hindi or English?
  - What commission is fair?
  - When do you work? Do you have a two-wheeler?
  - What would make you leave a platform?
- **20 households** (10 min each). Ask:
  - Last appliance repair — how did you find someone, and what went wrong?
  - Would you book on an app, or call / WhatsApp?
  - Price expectations for common repairs.
  - Cash, UPI or online?
  - Would live tracking and OTP make you trust a technician more?
  - Hindi or English?
- Show the old prototype on a phone; note confusion points.
- Write the findings in `docs/specs/10-discovery-findings.md`: key quotes, numbers, surprises, and the **spec changes they cause** (update the affected specs and PARKING-LOT before Phase 1).

**Done when:**
- [ ] 30 interviews done; findings doc written; specs updated where needed; answers for Q4, Q7 and Q14 proposed from the data

**Depends on:** — · **Refs:** 04-roadmap "Pilot plan"

---

### [~] P0-T01 · Repo cleanup & git init · `S`
> **Status 2026-12-02:** git initialised, `.gitignore`, root README and CLAUDE.md done. The prototype was moved by the owner to `balmukund/` (used instead of `legacy-prototype/`). **Pending:** first commit + private GitHub repo (owner to create/approve).
**Goal:** a clean repository with the old prototype kept for reference.
**Steps:**
- `git init`; create `.gitignore` (node_modules, .env*, .next, coverage, playwright-report).
- Move `index.html`, `app.js`, `styles.css`, `sw.js`, `manifest.webmanifest`, `icons/`, `RUN_GHARCARE.bat` and the old `README.md` into `legacy-prototype/`.
- Write a new root `README.md`: project summary, links to `docs/README.md`, quick start.
- Add `CLAUDE.md`: 15–30 lines — what GharCare is, folder map, main commands, "read docs/README.md and the current task first".
- Push to a private GitHub repository.

**Done when:**
- [ ] The old prototype still runs from `legacy-prototype/` with `python -m http.server`
- [ ] First commit is on GitHub; no secrets are committed

**Depends on:** — · **Refs:** README

---

### [x] P0-T02 · Create the Next.js app · `S`
> **Done 2026-12-02:** Next.js **16.4.6**, React 19.3, Tailwind 4.3, TS strict + noUncheckedIndexedAccess, Prettier. Note: the 110 KB JS target was unrealistic — see ADR-026.
**Goal:** a working Next.js 16 + TypeScript + Tailwind v4 project in `web/`.
**Steps:**
- `pnpm create next-app@latest web` → TypeScript, ESLint, Tailwind, App Router, `src/` = no, import alias `@/*`.
- Enable `strict` and `noUncheckedIndexedAccess` in `tsconfig.json`.
- Add Prettier (+ `prettier-plugin-tailwindcss`) and an `.editorconfig`.
- Scripts: `dev`, `build`, `start`, `lint`, `typecheck`, `format`.
- Remove the starter boilerplate. Add a minimal page that says "GharCare".

**Done when:**
- [ ] `pnpm dev`, `pnpm build`, `pnpm lint` and `pnpm typecheck` all pass
- [ ] `pnpm build` output shows first-load JS for `/` under 110 KB

**Depends on:** P0-T01 · **Refs:** ADR-002

---

### [x] P0-T03 · Design tokens, fonts & base UI components · `M`
> **Done 2026-12-02:** tokens in `app/globals.css`, Inter + Noto Sans Devanagari, Button/Card/Skeleton/StatusChip/EmptyState/PriceRow/ServiceIcon, `/dev/ui` preview, money + date helpers with tests. shadcn CLI not used yet — primitives are hand-written in the same style; Radix-based dialogs/sheets get added when first needed (Phase 1–2).
**Goal:** the brand look is ready to use everywhere.
**Steps:**
- Put the `@theme` tokens from `guides/03-ui-design-system.md §3` into `app/globals.css`.
- Load fonts with `next/font`: Inter (latin, variable) + Noto Sans Devanagari (devanagari, variable), both `display: 'swap'`. Expose them as CSS variables.
- `pnpm dlx shadcn@latest init`. Map shadcn variables to our tokens. Add components: button, card, input, label, textarea, dialog, sheet, sonner, skeleton, tabs, badge, radio-group, switch.
- `Button` variants: `cta`, `primary`, `outline`, `ghost`, `success`, `danger`; 48 px default height.
- Shared components (first version): `StatusChip`, `EmptyState`, `PriceRow`, `formatINR()` in `lib/utils/money.ts` (+ unit test), `formatDateIST()` in `lib/utils/dates.ts`.
- Add a dev-only `/dev/ui` page showing all components (excluded from production build/robots).

**Done when:**
- [ ] `/dev/ui` shows every button variant and status chip, matching the design system
- [ ] Contrast spot-checked with DevTools; all combinations follow the table
- [ ] `formatINR(19900)` → `₹199`, with a unit test

**Depends on:** P0-T02 · **Refs:** guides/03, ADR-008

---

### [x] P0-T04 · Local MySQL + Drizzle · `M`
> **Note:** the original Supabase setup was replaced by MySQL + Drizzle per ADR-030.
**Goal:** a local database running, with app ↔ database wiring.
**Steps:**
- Repo-root `docker-compose.yml`: service `db`, image `mysql:8.4`, host port 3307 → 3306, database `gharcare`, user/password `gharcare`/`gharcare` (local only).
- Install `drizzle-orm`, `mysql2`, `drizzle-kit`. `web/drizzle.config.ts` (schema `lib/db/schema/`, migrations `db/migrations/`).
- `lib/db/env.ts` (validates `DATABASE_URL`), `lib/db/client.ts` (server-only `mysql2` pool + Drizzle, `timezone: '+00:00'`).
- First migration (generated with `pnpm db:generate`).
- Scripts: `db:up`, `db:down`, `db:generate`, `db:migrate`, `db:studio`, `test:db` (Vitest, `tests/db/`).
- `.env.example` with `DATABASE_URL=mysql://gharcare:gharcare@localhost:3307/gharcare` and the other variables (empty). No `NEXT_PUBLIC_` DB keys.
- `/en/dev/ui` system check: a server component runs `SELECT VERSION()`.

**Done when:**
- [x] `pnpm db:up` starts MySQL
- [x] `pnpm db:migrate` applies the first migration (`0000_init`: `analytics_events`)
- [x] `pnpm test:db` passes (4 tests: version, UTC session, utf8mb4 Hindi round-trip, UTC `created_at`)
- [x] `/en/dev/ui` system check shows the MySQL version (8.4.13, utf8mb4)

> Verified 2026-12-02. The first container start (data-dir init) took ~2 min on this machine, so the healthcheck has `start_period: 180s`. `mysql2`/`DATABASE_URL` don't appear in any browser bundle.

**Depends on:** P0-T02 · **Refs:** ADR-030, 02-architecture §4, guides/01

---

### [x] P0-T05 · Internationalisation (hi / en) · `M`
> **Done 2026-12-02** with built-in root params + dictionaries instead of next-intl (ADR-025). Locale redirect in `proxy.ts`; `pnpm i18n:check` + unit test.
**Goal:** every screen can be shown in Hindi or English.
**Steps:**
- Install and configure `next-intl` with the `app/[locale]/` segment. Locales: `en`, `hi`. **Default: English** (ADR-009), with no browser-language override. Locale cookie.
- `messages/hi.json` and `messages/en.json` with a `common` namespace (app name, tagline, nav labels, buttons).
- Add a `LanguageToggle` component.
- Script `pnpm i18n:check`: fails if a key exists in one file but not the other.
- Set `<html lang>` per locale.

**Done when:**
- [ ] `/hi` and `/en` render translated text; the toggle switches and remembers the choice
- [ ] `i18n:check` passes and fails correctly when a key is removed

**Depends on:** P0-T02 · **Refs:** ADR-009, guides/02 §5

---

### [x] P0-T06 · Layout shells for all surfaces · `M`
> **Done 2026-12-02:** marketing, customer (`/app`), partner (`/partner`) and admin (`/admin`) shells, localized error + 404, `requireRole()` stub.
**Goal:** navigation skeletons for marketing, customer, partner and admin.
**Steps:**
- `(marketing)` layout: header (logo, language toggle, "Login"), footer.
- `app/` (customer) layout: top bar + bottom nav (Home · Bookings · Alerts · Profile), with safe-area padding.
- `partner/` layout: top bar + bottom nav (Home · Jobs · Earnings · Profile).
- `admin/` layout: sidebar (desktop) / drawer (mobile), `noindex`.
- `requireRole()` stub in `lib/auth/guards.ts` (real implementation in P1-T05).
- Placeholder pages with `EmptyState`. Each group gets `loading.tsx` and `error.tsx`.

**Done when:**
- [ ] All four shells render at 360 px and 1280 px without layout shift
- [ ] The active nav item is highlighted; keyboard focus is visible

**Depends on:** P0-T03, P0-T05 · **Refs:** 08-screens §1

---

### [~] P0-T07 · PWA: manifest, icons, service worker, offline page · `M`
> **Status 2026-12-02:** manifest + maskable/apple icons (generated), separate partner manifest, Serwist SW prerendered at build (`app/serwist/[path]/route.ts` with `use cache`), locale-aware offline fallback, install prompt (Android + iOS hint), `useOffline` banner. **Pending:** install test on a real Android phone + iPhone over HTTPS (needs P0-T10 staging URL).
**Goal:** the app installs on Android/iOS and opens offline.
**Steps:**
- `app/manifest.ts`: name "GharCare", short_name, theme `#123B69`, background `#F5F7FA`, `display: standalone`, start_url `/`, icons 192 / 512 / **maskable 512**. Add an Apple touch icon (180) and `appleWebApp` metadata.
- Partner manifest `public/partner.webmanifest` ("GharCare Partner", scope `/{locale}/partner`), linked only in the partner layout (ADR-011).
- Serwist via `@serwist/turbopack` (ADR-014): precache the build, runtime caching per `02-architecture §8`, offline fallback to `/[locale]/offline`, disabled in dev.
- `InstallPrompt` component: uses `beforeinstallprompt` on Android; shows an "Add to Home Screen" hint on iOS Safari; dismissible and remembered.
- Offline page (illustration + retry).

**Done when:**
- [ ] Lighthouse PWA/installability checks pass on `pnpm build && pnpm start`
- [ ] On an Android phone (HTTPS staging URL): install works, the icon is correct, and the app opens offline to the offline page or cached shell
- [ ] On iOS: Add to Home Screen opens full screen with the correct icon

**Depends on:** P0-T06 · **Refs:** ADR-011, ADR-014, 05-external-services §5

---

### [~] P0-T08 · Marketing home page v1 · `M`
> **Status 2026-12-02:** home + 6 SSG service pages (en/hi), sitemap, robots, OG metadata. Lighthouse mobile (local, machine benchmark ~700, median of 3): **Performance 79**, Accessibility 100, Best Practices 100, SEO 100; LCP 0.8 s, CLS 0, TBT ~950 ms (down from 3.8 s after removing backdrop-blur and extra prefetching). **Pending:** re-measure on real hosting with PageSpeed Insights; target ≥ 90 (ADR-026).
**Goal:** a fast, attractive landing page that replaces the prototype's look.
**Steps:**
- Sections: hero (navy gradient, headline, orange "Book a service" CTA, inline SVG illustration), service grid (static list for now, custom SVG icons — no emoji), how it works (4 steps), trust strip, cities served, footer.
- Fully static (SSG), translated hi/en.
- SEO basics: title/description per locale, Open Graph image, `robots.ts`, `sitemap.ts`.

**Done when:**
- [ ] Lighthouse mobile: performance ≥ 90, accessibility ≥ 95, SEO ≥ 95
- [ ] First-load JS ≤ 150 KB; CLS ≤ 0.05
- [ ] Looks right at 360, 768 and 1280 px in both languages

**Depends on:** P0-T03, P0-T05 · **Refs:** 08-screens §1.1, guides/04

---

### [~] P0-T09 · Testing & CI setup · `M`
> **Status 2026-12-02:** Vitest (14 tests), Playwright (6 smoke tests × mobile + desktop = 12, using installed Chrome locally), `.github/workflows/ci.yml` (web + database jobs; the database job now uses a `mysql:8.4` service container → `pnpm db:migrate` → `pnpm test:db`, replacing pgTAP per ADR-030). **Pending:** Husky + lint-staged, CI run on GitHub (needs the repo), Playwright browser install step in CI.
**Goal:** every PR is checked automatically.
**Steps:**
- Vitest + Testing Library (jsdom). Example tests for `formatINR` and `LanguageToggle`.
- Playwright with a mobile project (360×800) + a smoke test (home loads, language toggles).
- DB smoke test: `web/tests/db/` (`pnpm test:db`, runs against MySQL).
- Husky + lint-staged (eslint --fix, prettier).
- `.github/workflows/ci.yml` per `guides/06 §4` (Lighthouse CI comes in P0-T10).

**Done when:**
- [ ] CI runs green on a PR; a deliberately broken test makes it fail

**Depends on:** P0-T04, P0-T08 · **Refs:** guides/06

---

### [ ] P0-T10 · Staging deployment & monitoring · `M`
**Goal:** a live HTTPS URL.
**Steps:**
- Hostinger **staging** Node.js app on `staging.<domain>`, deployed from `main` via GitHub (setup per `guides/07 §2`); env vars in hPanel.
- Staging MySQL database in hPanel; apply migrations with `pnpm db:migrate` (method decided in P0-T13).
- Sentry (Next.js SDK, `beforeSend` scrubbing) + `web-vitals` beacon (`guides/04 §1`).
- Lighthouse CI workflow in CI against `pnpm build && pnpm start`, with the assertions from `guides/04 §3`. **Done in P8-T06:** `pnpm perf:audit` (Playwright `perf` project) runs in the CI e2e job on every push and PR; what's left here is a PageSpeed run against the staging URL.
- `/api/health` route (returns ok + version + DB reachable).

**Done when:**
- [ ] The staging URL loads over HTTPS and installs as a PWA on a phone
- [ ] A test error shows up in Sentry; Lighthouse CI runs on PRs
- [ ] **Milestone M0 checked** (see 04-roadmap)

**Depends on:** P0-T07, P0-T09, P0-T13 · **Refs:** guides/07, ADR-030

---

### [x] P0-T12 · Lightweight analytics foundation · `S`
**Goal:** measure from day 1 without a heavy script (ADR-018).
**Steps:**
- Page views as first-party `page_view` events (no third-party analytics script).
- Migration `analytics_events`; access only via `lib/data/analytics.ts` (no client reads; admin read).
- Route `/api/events`: zod-validated allow-list of event names, props without personal data, rate limit per anon id/IP.
- `lib/analytics/track.ts`: `track(event, props)` using `navigator.sendBeacon` (fetch `keepalive` fallback); random `anon_id` in localStorage.
- First events: `install_prompt_shown`, `app_installed`.

**Done when:**
- [x] Events appear in the table; adding `track()` costs < 1 KB of client JS; a disallowed event name or PII-like prop is rejected

> **Done (2026-12-03, before P2-T05 which needs it):** allow-list + prop-key allow-list + personal-data checks in `lib/analytics/events.ts` (phones/long digit runs, e-mails, query strings refused); `lib/analytics/track.ts` (481 B minified; `sendBeacon`, `fetch` keepalive fallback, `gc-anon-id` in localStorage); `/api/events` (2 KB body cap, 60/min per anon id + 300/min per IP, in-memory `lib/utils/rate-limit.ts`, user id from the session if logged in, 204/400/413/429); `lib/data/analytics.ts` (`recordEvent`, admin-only `listRecentEvents`); `PageViewTracker` in the root layout (path only, record ids → `:id`); install prompt sends `install_prompt_shown` / `app_installed`. Tests: unit (payload rules, limiter), `test:db` 070, e2e `analytics.spec.ts`. Retention (180 days) is a cron job in a later phase.

**Depends on:** P0-T10 · **Refs:** ADR-018, NFR-M-04

---

### [ ] P0-T13 · Spike: can Hostinger run GharCare in production? · `S` · **critical path**
**Goal:** confirm ADR-030 with evidence before building on it. Staging (P0-T10) and every later phase depend on the answers.
**Steps:**
- Buy Hostinger **Business** web hosting (the cheapest plan with Node.js apps); choose an India data centre if offered.
- Deploy the P0 app from GitHub through hPanel's Node.js app feature; create a MySQL database in hPanel.
- Check each item:
  - [ ] Next.js 16 deploys from GitHub; `next build` succeeds within the plan's memory/time limits
  - [ ] Next.js 16 runs: SSR, Server Actions, `proxy.ts` (locale), route handlers
  - [ ] ISR + `revalidateTag` work (the CMS depends on this); `next/image` optimisation works
  - [ ] `SELECT VERSION()` on the hPanel database: MySQL or MariaDB, which version → pin the local Docker image to match
  - [ ] Remote MySQL access works for `pnpm db:migrate` from CI / the developer machine; otherwise document "run from SSH"
  - [ ] Separate DB users (app: data rights only; migrations: DDL) possible?
  - [ ] Cron jobs: minimum interval; a test job calling `/api/cron/<job>` with the `CRON_SECRET` header works
  - [ ] Backups: Hostinger's frequency/retention; a weekly `mysqldump` via cron works (or an app-level export if not)
  - [ ] Memory/process usage of one Next.js app with both `www` and the bare domain (processes vs the 120 limit, RAM vs 3 GB)
  - [ ] Polling load test: 20 simulated trackings (POST + GET every 10 s) for 15 min stay within CPU/process/entry-process limits, no 503s
  - [ ] HTTPS with the custom domain; PWA install + service worker work on a real phone
  - [ ] Env vars set securely in hPanel; app restarts automatically after a crash/redeploy
  - [ ] TTFB from Begusarai/Patna on mobile data ≤ 600 ms; logs are accessible
- Record the results + renewal price (not just the intro price) in DECISIONS.md (update ADR-030's "re-check in P0-T13" facts).

> **Started 2026-12-27, before the plan is bought** (Hostinger's help pages + a local trial; steps for the owner: guides/07 §2b):
> - **Build:** Next.js 16.3.3+ must be built with webpack on Hostinger. A plain `next build --webpack` of our app passed but had **no styles** (Tailwind was set up for Turbopack only). Fixed in `next.config.ts`; script `pnpm build:hostinger`, ~5 min on the dev laptop (limit there: 15 min). CI's e2e job runs against this build.
> - **Offline page:** on the webpack build it opened without its script, so it showed no bookings. Webpack names files after the route (`app/[locale]/…`), the browser asks for `%5Blocale%5D`, and the service worker's list had the brackets. `lib/offline/precache.ts` now writes the list as the browser asks. It also leaves out the admin console's 76 page files, which every visitor would have downloaded.
> - **Database:** web hosting runs MariaDB. CI's database job now runs on MySQL 8.4 and MariaDB 11.8, the e2e job on MariaDB. `withTxRetry` also retries error 1020, which MariaDB 11.6+ gives when a locked row changed since the transaction's first read; that was not enough (CI: an assignment failed after three tries), so `lib/db/client.ts` switches the cause, `innodb_snapshot_isolation`, off on every connection (DB test 840). Reading the code for MySQL-only SQL found one case: saving the live location used `FOR SHARE`, an error on MariaDB (now `FOR UPDATE`).
> - **Migrations on MariaDB:** the first try, in CI and on a local `mariadb:11.8`, stopped at `estimates`: MariaDB refuses a generated column that copies a `char` column as it is (error 1901). Fixed with `RTRIM(…)` inside migrations 0010, 0015 and 0053 themselves, since no server had them yet; databases migrated before that keep the old, equal expression.
> - **Server memory:** the webpack build can load one server module more than once per process, so a saved notification text kept showing the old one for up to a minute. What a process must share lives on `globalThis` (guides/02).
> - **Page weight:** the webpack build sends ~12 KB more JS per page than Turbopack (home 205 against 193 KB, over the framework +19 of the allowed +25). It was 8 KB more still: a `Buffer` stand-in pulled in by the logo file, now removed (guides/04 §2, 8b). CI's Lighthouse audit now measures this build. Its first full run (2026-12-27) passed every page but the home page (LCP 2.56 s, limit 2.5): phones were given the 1200 px hero photo; its `sizes` now leaves out the page margins, so they get the 720 px one (34 KB instead of 70); on the dev laptop the scores miss the limit on both builds, so CI's numbers decide.
> - **Answered from the pages:** cron every minute at best; backups daily (7 days) or weekly (7 weeks); remote database access per IP; no npm over SSH, so migrations run from the developer machine.
> - **Still open, needs the plan:** every box above.

**Done when:**
- [ ] Every check above has a recorded result; `guides/07` items marked "(P0-T13)" are resolved; the local MySQL image matches production
- [ ] If a blocker is found (e.g. Next.js 16 won't run, limits too tight), the owner decides the fallback (Hostinger Cloud / VPS / Supabase path) before P0-T10

**Depends on:** P0-T04, P0-T07 · **Refs:** ADR-030, guides/07

---

### [ ] P0-T11 · Owner tasks (business setup — start now, they take time) · `S` each
These are not coding tasks, but later phases depend on them.
- [ ] Decide the business entity (proprietorship/partnership) + **current bank account**; ask a **CA** about GST registration (see PARKING-LOT Q11)
- [ ] Check the **"GharCare" name**: trademark search (IP India) + domain + social handles (Q12)
- [ ] Get a **support phone/WhatsApp** number
- [ ] Buy the **domain** (`.in` / `.com`)
- [ ] **DLT registration** (entity + sender ID + OTP template) and an **MSG91** account → needed for real OTPs (Phase 1 / pilot)
- [ ] **Razorpay account + KYC** → needed in Phase 7 (before pilot). Needs business docs, bank account, and a live website with policy pages (ADR-010)
- [ ] **Ola Maps** account + API key → needed in Phase 4 (Google Cloud account later — ADR-006)
- [ ] **Google Play Console** account ($25 one-time). Prefer an Organization account (needs the business registration + a free D-U-N-S number) → needed in P7-T11 (ADR-029)
- [ ] Budget approved — see `specs/11-cost-estimate.md`
- [ ] Answer the remaining open questions in `specs/PARKING-LOT.md`

**Depends on:** — · **Refs:** 04-roadmap "Dependencies", 05-external-services
