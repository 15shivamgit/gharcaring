# DECISIONS — Architecture Decision Records

Format: each decision gets an ID, a status, context, the decision, and its consequences. **Never delete** an entry. If a decision changes, add a new ADR that supersedes the old one, and mark the old one `Superseded by ADR-xxx`.

Status values: `Proposed` (waiting for the owner's confirmation) · `Accepted` · `Superseded`.

---

## ADR-001 — PWA-first, single codebase (no native apps in v1)
- **Status:** Accepted · 2026-12-02
- **Context:** We need a website and mobile apps for customers and mechanics, on a small budget with one developer. Customers in tier-2/3 towns are reluctant to install big apps.
- **Decision:** Build one responsive web app that is installable as a PWA. The customer app, partner app and admin panel are route groups in the same codebase.
- **Consequences:** ✅ One codebase, instant updates, no app-store review, SEO for free. ❌ No reliable background GPS; limited iOS features (push only after home-screen install). → Mitigated by ADR-011 and the Phase 9 Capacitor wrapper.

## ADR-002 — Next.js 16 (App Router) + React 19 + TypeScript strict
- **Status:** Accepted · 2026-12-02
- **Context:** We need SEO for marketing and city pages, fast first load on cheap phones, and a large ecosystem.
- **Decision:** Next.js 16 with Server Components by default; Turbopack (the default in v16).
- **Alternatives considered:**
  - **SvelteKit** — smaller bundles, but a smaller ecosystem and fewer Supabase/shadcn examples.
  - **Astro + islands** — great for marketing pages, but awkward for app-like screens.
  - **Plain Vite SPA** — no SSR/SEO.
- **Consequences:** The React runtime costs ~100 KB+ gzipped of baseline JS. We control the rest with strict budgets (`guides/04-performance-budget.md`), Server Components and lazy loading.

## ADR-003 — Supabase as the backend
- **Status:** Superseded by ADR-030 (Hostinger + MySQL for the pilot) · was Accepted 2026-12-02
- **Context:** We need a relational database (bookings, payments, ledger), auth, realtime, file storage and geo queries without running servers.
- **Decision:** Supabase (Postgres + PostGIS, Auth, Realtime, Storage, Edge Functions, Cron), Mumbai region.
- **Alternatives considered:**
  - **Firebase** — NoSQL is a poor fit for relational, money-handling data; geo queries are weaker; vendor lock-in.
  - **Custom Node/NestJS + Postgres** — more control, but much more work and ops.
- **Consequences:** ✅ SQL, RLS, PostGIS, realtime in one place; open source, so we can self-host later. ❌ Business logic in SQL needs discipline: migrations, pgTAP tests.

## ADR-004 — Business rules in Postgres RPC functions + RLS
- **Status:** Superseded by ADR-030 (rules move to TypeScript service functions + server-side permission checks) · was Accepted 2026-12-02
- **Decision:** Booking state transitions, dispatch, OTP checks and money calculations are `security definer` SQL functions. Clients can't insert or update core tables directly.
- **Consequences:** The same rules apply to every client (customer, partner, admin, scripts). Rules are testable with pgTAP. The UI stays thin.

## ADR-005 — Phone OTP via Supabase Send SMS Hook + MSG91
- **Status:** Partly superseded by ADR-030 (Better Auth phone OTP instead of Supabase Auth; MSG91 + DLT unchanged) · was Accepted 2026-12-02
- **Context:** Indian users prefer OTP login. India requires DLT-registered templates. Supabase's built-in SMS providers are limited or expensive for India.
- **Decision:** Supabase Auth phone OTP; the Send SMS Hook calls an Edge Function that sends through MSG91 with a DLT template. Supabase test numbers in development.
- **Consequences:** DLT registration is on the critical path — start in Phase 0. WhatsApp OTP can be added later as a cheaper channel.

## ADR-006 — Maps: Ola Maps + MapLibre, lazy-loaded, behind a provider interface
- **Status:** Accepted · 2026-12-02 (owner confirmed: **Ola Maps first, Google Maps later**)
- **Context:** We need address search, a pin picker, route/ETA, and a live map. Cost and page weight matter.
- **Decision:**
  - Ola Maps for tiles, geocoding, autocomplete and directions, rendered with MapLibre GL JS.
  - MapLibre is loaded only on map screens. Other screens use static map images.
  - Mechanics navigate with a Google Maps deep link.
  - All map calls go through `lib/maps/provider.ts`, so we can switch to Google Maps (India pricing: 70K free Essentials requests/month).
- **Consequences:** ✅ India-focused data, generous free tier, no heavy SDK on most pages. ❌ Ola's data quality in small towns must be verified during Phase 4 (task P4-T01).
- **Switch-to-Google plan:** a Google implementation of `lib/maps/provider.ts` is added in Phase 9 (P9-E10), or earlier if a trigger is hit. Triggers, measured from `maps_lookup_failed` events:
  - more than 15% of address searches end in "not found" or a manual pin — measured as `address_pin_set` with `outcome: not_found` ÷ pins where the customer searched, per city and week (05-external-services §4, "Ola quality baseline");
  - repeated complaints that the map is wrong;
  - Ola pricing or availability changes.
  The provider can also be mixed: Ola tiles with Google autocomplete.

## ADR-007 — Live tracking over Supabase Realtime Broadcast (private channels), no location history
- **Status:** Partly superseded by ADR-030 (HTTP polling instead of Realtime Broadcast; the no-history rule stays) · was Accepted 2026-12-02
- **Decision:**
  - GPS points go over private Broadcast channels authorised by RLS.
  - Only the last-known position is stored (overwritten at most every 60 s).
  - No location history.
- **Consequences:** ✅ Low latency, low DB load, strong privacy. ❌ No route replay for disputes; we keep only the arrival distance in `booking_events`.

## ADR-008 — Tailwind CSS v4 + shadcn/ui + design tokens
- **Status:** Accepted · 2026-12-02
- **Decision:** Tailwind v4 (CSS-first config with `@theme` tokens) and shadcn/ui components copied into `components/ui`. Brand tokens are defined once (`guides/03-ui-design-system.md`).
- **Consequences:** No CSS-in-JS runtime. Accessible primitives (Radix). We own and can trim component code.

## ADR-009 — Hindi + English from day 1 (next-intl)
- **Status:** Accepted · 2026-12-02 (owner confirmed: **default English**)
- **Decision:**
  - All strings live in `messages/en.json` and `messages/hi.json`.
  - Locale is in the URL (`/en/…`, `/hi/…`) for SEO on public pages.
  - The user's choice is saved in a cookie and in `profiles.preferred_locale`.
  - **Default: English.** The हिं/EN toggle is always visible in the header.
  - Browser language detection is **not** used to override the default.
- **Consequences:** A little extra work per screen, but no costly retrofit later.

## ADR-010 — Payments: cash/UPI **and** online (Razorpay) both at pilot
- **Status:** Accepted · 2026-12-02 (owner confirmed: **cash and online both**)
- **Context:** Customers should be able to choose at the pilot. Razorpay KYC needs a live website with policies, a business bank account and business documents, so it takes time.
- **Decision:**
  - At job completion the customer can pay by **Cash**, **UPI to the mechanic/company QR**, or **Online (Razorpay Checkout: UPI, cards, netbanking)**.
  - Phase 7 (payments, ledger, invoices, payouts report) moves **before the pilot**.
  - Razorpay KYC starts in **Phase 0** (owner task P0-T11).
  - Automated payouts via Route or RazorpayX stay post-launch (P9-E8). Payouts are recorded manually through the admin payouts screen.
- **Consequences:**
  - The pilot starts ~1.5–2 weeks later than in the original plan.
  - The `mechanic_ledger` is needed from day 1 of the pilot:
    - cash jobs → the mechanic owes the commission;
    - online jobs → GharCare owes the mechanic their earning.
  - The legal pages (L1–L3) must be live before KYC can complete.

## ADR-011 — Separate "GharCare Partner" install for mechanics
- **Status:** Accepted · 2026-12-02
- **Decision:** The partner area `/partner` has its own web manifest (name "GharCare Partner", its own icon, `scope` and `start_url` = `/{locale}/partner`), linked from the partner layout. Customers install "GharCare".
- **Consequences:** Mechanics get a dedicated app icon. Both share one service worker at the root scope.
- **Amended 2026-12-05 (P3-T12):** `id` = `/partner` and `start_url` = `/partner` for both languages. `proxy.ts` sends `/partner` to the saved language (`NEXT_LOCALE` cookie), so the installed app opens in the language the mechanic chose, even after they change it. `scope` = `/`. A per-language scope (`/en/partner`) made switching to Hindi leave the app (the browser bar appeared) and kept opening the language it was installed in. The manifest URL stays per language (localized name and description). Own icon set: navy-900 tile, house mark with an orange wrench badge (`/icons/partner-*.png`).

## ADR-012 — Money in integer paise; times in UTC shown as IST
- **Status:** Accepted · 2026-12-02
- **Decision:** All amounts are `int` paise. All timestamps are `timestamptz`, displayed in `Asia/Kolkata`. Helpers live in `lib/utils/money.ts` and `lib/utils/dates.ts`.

## ADR-013 — Hosting in Mumbai: Vercel `bom1` + Supabase `ap-south-1`
- **Status:** Superseded by ADR-030 (Hostinger Business web hosting, app + MySQL on one plan) · was Accepted 2026-12-02
- **Decision:** Production compute and database are in Mumbai. Vercel Pro and Supabase Pro are required for commercial production (Vercel Hobby is non-commercial only; Supabase Free pauses inactive projects).

## ADR-014 — Service worker via Serwist (`@serwist/turbopack`)
- **Status:** Accepted · 2026-12-02
- **Decision:** Serwist for precaching, runtime caching, the offline fallback and push handling. If the Turbopack integration causes problems, fall back to `@serwist/next` with `next build --webpack` (document this in a new ADR).
- **Consequences:** Workbox-grade caching without writing a service worker from scratch. The service worker is disabled in `next dev`.

## ADR-015 — pnpm, GitHub, GitHub Actions
- **Status:** Accepted · 2026-12-02
- **Decision:** pnpm for packages, GitHub for the repo, GitHub Actions for CI (lint, typecheck, tests, build, Lighthouse CI), Vercel Git integration for deploys.

## ADR-016 — Start-job OTP and customer-approved estimates are mandatory
- **Status:** Accepted · 2026-12-02
- **Context:** Trust is the main problem we solve.
- **Decision:** A job can't start without the customer's 4-digit OTP, and repair can't proceed without an estimate the customer approves in their own account. Admin overrides are audit-logged.

## ADR-017 — Mechanic ID: masked Aadhaar or other govt ID, never full Aadhaar numbers
- **Status:** Accepted · 2026-12-02 (correction to the first draft of FR-M-02)
- **Context:** The first draft asked for Aadhaar front/back images. The Aadhaar framework restricts collecting and storing Aadhaar numbers. A leaked Aadhaar copy is high-risk under the DPDP Act.
- **Decision:**
  - Accept a **masked Aadhaar** (only the last 4 digits visible — downloadable from the UIDAI portal), or a Voter ID / Driving Licence / PAN.
  - The UI explains how to download a masked Aadhaar.
  - Never store a full Aadhaar number in any database column.
  - Later (P9 / PARKING-LOT): DigiLocker-based verification, so we store only a verification result.
- **Consequences:** Lower legal and breach risk. Admins verify the photo and name match against the selfie.

## ADR-018 — Lightweight, first-party analytics
- **Status:** Accepted · 2026-12-02
- **Context:** We need to know where customers drop out of booking, which sources and services work, and whether Ola Maps fails (ADR-006 triggers). Big analytics SDKs (~50 KB+) would break our JS budget, and they send data to third parties.
- **Decision:**
  - **Vercel Web Analytics** for page views (tiny script, no cookies).
  - **First-party events** sent with `navigator.sendBeacon` to `/api/events` → table `analytics_events`. Events are allow-listed and carry no personal data. *(P8-T19, 2026-12-27: nor the signed-in user's id, which was stored until then and used by no report.)*
  - Admin funnel report in Phase 8.
  - Reconsider PostHog or similar only if we need session replay or experiments (new ADR).
- **Consequences:** ~1 KB of client code, data stays in our database, DPDP-friendly. Fewer features than a full product-analytics tool.

## ADR-019 — Assisted operations: admins can act on behalf of customers and mechanics
- **Status:** Accepted · 2026-12-02
- **Context:** In our towns many customers will call or WhatsApp instead of using the app. Many mechanics will need help uploading documents.
- **Decision:**
  - Admins can create bookings for customers (FR-D-13) and onboard mechanics (FR-D-14).
  - Creating the auth user uses the Supabase Admin API in a server action (service role, server only). Everything else goes through admin RPCs.
  - Every on-behalf action is audit-logged with the admin id. Bookings store `source` and `created_by`.
  - Customers without the app get SMS status updates (FR-C-26).
- **Consequences:** Ops can run the business even with low app adoption. Admin UI and SMS templates need extra work, and SMS costs go up.

## ADR-020 — Rate card lives in the database and doubles as estimate templates
- **Status:** Accepted · 2026-12-02 (replaces "estimate templates in `lib/estimates/templates.ts`" from the first draft)
- **Decision:**
  - `service_categories.rate_card` (jsonb) holds indicative price ranges per common repair.
  - Customers see it before booking (FR-C-23).
  - Mechanics pick from it in the estimate builder.
  - An estimate item above the range max adds the flag `estimate_out_of_range` for admin review. It is not blocked.
- **Consequences:** One source of truth that admin can edit without a deploy. Price transparency builds trust and reduces disputes.

## ADR-021 — Staff roles with permissions and city scope (RBAC)
- **Status:** Accepted · 2026-12-02
- **Context:** One `admin` role is too coarse. Support agents shouldn't change prices, marketing shouldn't see customer data, and city staff should see only their city.
- **Decision:**
  - Keep `profiles.role = 'admin'` to mark staff.
  - Add `staff_members` (staff role + cities) and a seeded `role_permissions` matrix (6 roles: super_admin, ops_manager, ops_agent, field_agent, finance, content_editor).
  - Every admin RLS policy and RPC checks `has_permission(perm, city)`. The UI hides what isn't allowed.
  - MFA is required for all staff.
- **Consequences:** Safer operations as the team grows. Slightly more complex policies, covered by pgTAP tests per role.
- **Update (AC-T01, MySQL — ADR-030):** there is no RLS. The check is `hasPermission(actor, perm, city)` in every admin data and service function. The permissions come from `role_permissions`, read with the staff row by `getSession()`. The tests are `test:db` cases per role. Details are in 09 §2.

## ADR-022 — Built-in structured CMS (in Supabase) instead of a headless CMS
- **Context:** The owner wants to update the website (home page, banners, FAQs, testimonials, legal pages, SEO, contact details) from the admin dashboard, in English and Hindi, without code.
- **Status:** Accepted · 2026-12-02
- **Alternatives considered:**
  - **Sanity / Contentful / Strapi** — powerful, but a separate login, another vendor and bill, a separate permission system, and data outside our DB.
  - **Free-form page builder** — risky for design consistency and performance.
- **Decision:**
  - Structured content types in Supabase tables (`cms_*`) with draft → preview (Next.js Draft Mode) → publish → version history → rollback.
  - Pages are rendered on the server and cached with ISR + tag revalidation.
  - Media goes in a public bucket, auto-optimised to WebP.
  - The same staff accounts and RBAC (`cms.edit`, `cms.publish`) are used.
- **Consequences:** ✅ One system, one login, bilingual by design, fast static pages, no extra cost. ❌ New *section types* still need code (by design). Editors get simple forms and Markdown, not a drag-and-drop page builder.

## ADR-023 — Typed settings registry (pattern adopted from Kratavo)
- **Status:** Accepted · 2026-12-02
- **Context:** Many business values (contact, fees, warranty, dispatch, SEO defaults, flags, theme) must be editable by staff, validated, and safe on a fresh database. The reference project Kratavo solves this well with a key → zod → default registry.
- **Decision:**
  - `lib/settings/registry.ts` defines every key: schema, default, group, en/hi label, input type and permission.
  - The admin Settings UI is generated from it. Values are stored in `app_settings`.
  - Cross-field validation, optimistic concurrency and audit run on save. Reads fall back to defaults.
  - Secrets stay in env.
- **Consequences:** Adding a setting takes ~2 lines of code. There is one source of truth for validation, and no broken site from a bad value.

## ADR-024 — Theme presets (not free colour pickers) and no arbitrary script injection
- **Status:** Accepted · 2026-12-02
- **Context:** The owner wants to control the site's look from admin. Free colour pickers can break contrast (we already fixed failing colours in the prototype). Free script boxes are an XSS and performance risk.
- **Decision:**
  - Staff can change logo, favicon, app icon, OG image and pick a **colour preset** from palettes pre-validated for WCAG AA, plus an optional scheduled festive accent.
  - Tracking is limited to **GA4 / Meta Pixel / Google Ads IDs**, loaded lazily after consent.
  - New presets or tag types are added in code after review.
- **Consequences:** The brand can be refreshed without a developer. Accessibility, performance and security budgets stay intact.

## ADR-025 — Built-in i18n (root params + dictionaries) instead of next-intl
- **Status:** Accepted · 2026-12-02 (during P0-T05; replaces the "next-intl" part of ADR-009 — the language decisions themselves are unchanged)
- **Context:** The installed Next.js is **16.4.6**, with `cacheComponents` and Partial Prefetching on by default.
  - Its bundled docs recommend `app/[locale]` + `next/root-params` + server-side dictionaries.
  - Third-party i18n libraries were not verified against this version.
- **Decision:**
  - Translations live in `web/messages/{en,hi}.json`.
  - Server Components call `getDictionary()` (`lib/i18n/dictionaries.ts`, reads the locale via `next/root-params`).
  - Client components receive their strings as props.
  - `fmt()` handles `{placeholders}`.
  - The locale redirect lives in **`proxy.ts`** — Next 16 renamed `middleware.ts` to `proxy.ts`.
  - `pnpm i18n:check` and a unit test enforce key parity.
- **Consequences:** Zero i18n JavaScript in the browser and one less dependency. No ICU plural engine — use `Intl.PluralRules` in a helper when plurals are first needed.

## ADR-026 — Realistic JS budget for Next.js 16.4 (framework baseline measured)
- **Status:** Accepted · 2026-12-02 (corrects NFR-P-03 and guides/04 §1)
- **Context:** Measured in P0, from a production build served locally, totals gzipped:
  - A page with almost no client code (`/en/offline`) ships **~189 KB** of JS. This is React 19.3 + the Next 16.4 router and prefetch runtime.
  - GharCare's own client code on the home page adds **~3–4 KB**.
  - The original 150 KB public-page budget is therefore impossible with this framework version.
- **Decision:**
  - Budgets now limit **our own client JS on top of the framework baseline**: public pages ≤ +25 KB, app pages ≤ +60 KB, admin ≤ +150 KB, all excluding lazy chunks (maps, charts).
  - Total first-load JS is tracked as a trend, and must not grow more than 10 KB without an ADR.
  - **Lighthouse mobile ≥ 90 (public) and Core Web Vitals stay the hard gates.**
  - The service worker caches the framework chunks after the first visit, so repeat visits don't re-download them.
- **Consequences:** Honest, enforceable numbers. If Lighthouse shows JS hurting LCP/INP on low-end phones, revisit ADR-002 (e.g. turning off `partialPrefetching`, or lighter alternatives for marketing pages).

## ADR-027 — Supabase CLI v3 conventions
- **Status:** Superseded by ADR-030 (Supabase is not used in the pilot) · was Accepted 2026-12-02
- **Decision:**
  - The local config is `supabase/config.jsonc` (CLI v3 replaced `config.toml`).
  - API keys use the new names: `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (browser-safe, replaces "anon key") and `SUPABASE_SECRET_KEY` (server only, replaces "service role key").
  - The CLI is run with `npx supabase@latest` (no global install).
  - Database tests live in `supabase/tests/database/*.test.sql`.

## ADR-028 — Hybrid workforce: own technicians + partner mechanics, with a store (service hub)
- **Status:** Accepted · 2026-12-02 (owner: "apna store bhi hoga, apne mechanic bhi honge")
- **Context:** GharCare will run its own store and employ salaried technicians, and still onboard verified partner mechanics.
- **Decision:**
  - `mechanics.employment_type` = `in_house` | `partner`.
  - **In-house:** created by admin (no self-registration), salaried outside the app, no commission, linked to a `store`. Jobs are assigned by dispatch like partners.
  - **Partner:** self-registration + verification, commission ledger (Phase 7) as before.
  - **Dispatch:** setting `dispatch.prefer_in_house` (default on). Eligible in-house technicians get a score bonus, so salaried capacity is used first; partners fill the gaps.
  - A `stores` table (name, address, location, hours, phone, city) acts as the service hub. It is the default start point for in-house technicians, a pickup point for parts, and a walk-in location (`bookings.source = 'walk_in'`).
  - Spare-parts inventory stays in the PARKING-LOT, but its priority goes up (the store holds stock).
- **Consequences:** The admin needs a "Technicians" view with a type filter. Earnings/ledger screens show only for partners. Reports split jobs by in-house vs partner (utilisation of salaried staff).

## ADR-029 — Play Store distribution before the pilot (TWA), native partner app later
- **Status:** Accepted · 2026-12-02 (owner wants the app on the Play Store)
- **Decision:**
  - Publish both PWAs to Google Play as **Trusted Web Activities** (Bubblewrap): "GharCare" (customer) and "GharCare Partner".
  - A TWA opens our website full-screen with no browser bar. Updates ship instantly with the website — no app update needed.
  - Requirements:
    - Digital Asset Links file (`/.well-known/assetlinks.json`)
    - privacy policy URL
    - Data safety form
    - app icons and screenshots
  - **Google Play account type:** prefer an **Organization** account (needs the registered business + a free D-U-N-S number). New **personal** accounts must first run a closed test with a minimum number of testers for about two weeks before production access. Check the current rule in Play Console.
  - The partner app stays a TWA for the pilot. Phase 9 replaces it with the Capacitor build when background location is needed (same Play listing, new version).
- **Consequences:** One-time $25 Play fee, ~2–3 days of work (P7-T11), and the Play listing becomes part of the pilot gate.

## ADR-030 — Pilot runs fully on Hostinger web hosting: Next.js (Node.js) + MySQL; Supabase later
- **Status:** Accepted · 2026-12-02 (owner: "abhi MySQL hi rakhte hain, sab web hosting mein ho jaaye; business badhe to Supabase le lenge")
- **Context:**
  - The owner wants one bill and one place for the pilot. The company VPS can't be used.
  - Hostinger facts (support pages, plan version v6 from 22 Sep 2026; re-check in P0-T13):
    - Only the **Business/"Unlimited"** web plan (and Cloud) runs Node.js apps, so Next.js needs at least Business. Premium/Single can't run it.
    - Business/Unlimited limits: 2 CPU cores, 3 GB RAM, 120 processes/threads shared by all sites (one Next.js app uses ~10–11 threads; `www` and the bare domain each run a process), 60 entry processes, 50 GB disk, 600k inodes.
    - Each request is stopped after **120 s**.
    - **No inbound WebSockets** (outbound is fine), no always-running workers (queues and timers stop on redeploy), no own ports, no Docker/Redis. Cron jobs are the recommended way to run scheduled work.
    - Database is **MySQL only**: 3 GB per database, 75 connections per user, 120 s max query time.
    - Not stated: MySQL/MariaDB server version, backup frequency, cron minimum interval.
  - Read again 2026-12-27 (Hostinger help pages; the version still has to be read on our own plan, P0-T13):
    - The database is **MariaDB**, not MySQL (their example shows 11.8). CI runs the DB tests on MySQL 8.4 and MariaDB 11.8, and the e2e tests on MariaDB.
    - Next.js **16.3.3 and newer must be built with webpack** there (`pnpm build:hostinger`): their build servers' glibc is too old for Turbopack. Install and build may take 15 minutes each.
    - Cron: down to every minute. Remote database access per IP address, port 3306. npm commands can't be run over SSH.
    - Backups: files and databases, daily (kept 7 days) or weekly (kept 7 weeks) depending on the plan.
    - An app without traffic is stopped and started again by the next request; the every-minute cron keeps it awake.
- **Decision:**
  1. **Hosting:** the Next.js app runs as a Node.js app on Hostinger Business, deployed from GitHub. MySQL is on the same plan.
  2. **Database access:** Drizzle ORM + `mysql2` connection pool, server-only (`web/lib/db/`).
     - The schema is TypeScript in `web/lib/db/schema/`.
     - Migrations are generated by `drizzle-kit` into `web/db/migrations/` and applied with `pnpm db:migrate`. They are reviewed like code.
  3. **Security model (replaces RLS):**
     - The browser never talks to the database. Every read and write goes through server code (Server Components, Server Actions, route handlers).
     - That server code calls the data-access layer `web/lib/data/*`, which checks session, role, city scope and ownership before touching rows.
     - A query without a permission check is a bug. Code review and tests check for it.
  4. **Business rules (replaces Postgres RPC):**
     - Core state changes (booking transitions, dispatch, OTP checks, money) happen only in service functions in `web/lib/services/*`.
     - Each one runs in a transaction with `SELECT … FOR UPDATE` and validates the state machine.
     - The audit/booking event row is written in the same transaction.
     - Nothing else updates those tables.
  5. **Auth:** Better Auth (an open-source library, not a hosted service) with the phone-number OTP plugin, sessions in MySQL.
     - `sendOTP` calls MSG91 with a DLT template (ADR-005's SMS part stays).
     - A fixed test OTP is used in development.
     - OTP rate limits live in the database.
  6. **Live tracking (replaces Realtime Broadcast):** HTTP polling.
     - The partner app POSTs its position every ~10 s, only while the booking is `on_the_way`/`arrived`.
     - The customer page GETs the position every ~10 s and pauses while the tab is hidden.
     - Only the latest point per active booking is stored (`booking_live_location`). It is deleted when the job ends, so ADR-007's no-history rule is kept.
     - Expect ~10 s lag, which is fine for a technician driving across town.
  7. **Geo:** `lat`/`lng` are `DECIMAL(9,6)` columns. Nearest technician = bounding-box filter (indexed) + haversine distance in SQL. That is enough for tens or hundreds of technicians.
  8. **Files:** kept on the hosting disk in a private folder outside `public/`, served only through an authorised route handler.
     - Images are compressed in the browser before upload.
     - ID documents are never public.
  9. **Scheduled jobs (replaces pg_cron):**
     - Hostinger cron calls `/api/cron/<job>` with a secret header.
     - Jobs must finish well within 120 s, so they process in small batches.
  10. **Local development:**
      - MySQL 8.4 runs in Docker (`docker compose up -d` at the repo root).
      - SQL stays portable between MySQL 8 and MariaDB 10.11+ until P0-T13 confirms the server version with `SELECT VERSION()`.
      - DB integration tests use Vitest (`pnpm test:db`, replacing pgTAP).
  11. **Unchanged:** money in integer paise (ADR-012). Times are stored in UTC (the connection time zone is set to `+00:00`) and shown in IST.
- **Moving to Supabase later:**
  - **Triggers:**
    - many simultaneous live trackings
    - 503s from the process limit
    - the database nearing 3 GB
    - the need for instant realtime
    - more than one developer
  - **Why it's manageable:** all database access is in `lib/db`, `lib/data` and `lib/services`, so the move stays contained.
  - **Steps:**
    - port the schema to Postgres
    - export and import the data
    - switch tracking to Realtime
    - optionally add RLS
  - **Rough effort:** 2–4 weeks.
- **Consequences:**
  - ✅ One plan, one bill, no extra database cost; MySQL is familiar and has a large ecosystem.
  - ❌ More code we own: auth, permission checks and tracking.
  - ❌ No RLS safety net: one missed check = a data leak.
  - ❌ Polling is less smooth and makes more requests.
  - ❌ Shared-plan limits apply: processes, RAM, 3 GB database.
  - ❌ Backups depend on Hostinger. We add our own weekly export via cron (P0-T13 confirms the backup policy).
- **Supersedes:** ADR-003, ADR-004, ADR-013, ADR-027; parts of ADR-005 and ADR-007. ADR-022's CMS tables now live in MySQL.

## ADR-031 — Offline bookings: a small copy on the phone, not TanStack Query; the service worker never caches private pages
- **Status:** Accepted · 2026-12-06 (P6-T08; changes 02 §1 "Client data" and §8)
- **Context:**
  - 02 §8 planned TanStack Query to keep the last bookings in IndexedDB. But My bookings, the booking detail and the home card are Server Components (ADR-002), so TanStack Query would mean moving those reads into client fetches and adding three packages to every customer screen, only to keep one list on the phone.
  - Checked in P6-T08 with a production build: Serwist's `defaultCache` was caching **every** same-origin GET for 24 h — the HTML and RSC of `/app`, `/partner`, `/admin` and `/api/*` (including `/api/files`). Offline, the phone showed the last customer page with its start code, and a different user on the same phone could have seen it too. Signing out did not clear it. That broke 02 §8 ("app data is not cached by the SW").
- **Decision:**
  1. **The service worker never caches private pages or APIs.** It goes network-only for `/api/*` and for the pages under `/{locale}/app`, `/partner`, `/admin`, `/login` and `/track`. When the network is down, a page request falls back to the precached `/offline` page. When the worker activates, it deletes any private entries an older worker cached.
  2. **What the customer sees offline is an explicit copy on the phone.** Home, My bookings and the booking detail save the bookings they show in `localStorage`, next to the start codes (P3-T11). Each saved booking has the service, code, status, date and slot; the detail adds the address and the technician's name and number when the page shows them. At most 20 bookings are kept, each for up to 30 days, and signing out clears them. The `/offline` page shows the active bookings with their start codes and the recent ones, and says when they were saved.
  3. **Connectivity comes from Next's `useOffline`** (`experimental.useOffline` is already on). Booking and job actions are disabled while offline, and the global banner says why. When the connection comes back, the page refreshes, and the offline page reloads the page that was asked for.
  4. **The partner app keeps nothing on the phone.** A job holds the customer's address and number, and those stay on the server.
- **Consequences:**
  - ✅ No new dependency and a few KB of client code, built the same way as the start codes.
  - ✅ Nothing private stays in the service worker's caches, and signing out clears what the app kept.
  - ❌ Offline, the customer sees a summary, not the full booking page (no timeline, estimate or photos).
  - ❌ If a later screen needs client-side caching, TanStack Query (02 §1) is still the choice for that.

## ADR-032 — Status SMS: one channel per event, decided when it is written; its own outbox table; the start code rides on the assignment SMS
- **Status:** Accepted · 2026-12-07 (P6-T10; 05 §3.1)
- **Context:**
  - FR-C-26 asks for SMS updates for customers without the app, and P6-T10 says never to send both an SMS and a push for the same event (cost).
  - The task listed six DLT templates, one of them a separate start-code SMS, and logging each SMS in `booking_events`.
  - Two things don't fit `booking_events` alone: the partner welcome is about no booking, and an SMS that failed needs a retry.
- **Decision:**
  1. **One channel per event.** The SMS replaces the push for the customer when:
     - the booking came by phone / WhatsApp / walk-in, or
     - the customer has no push subscription on the customer app.

     This is decided inside the event's transaction. The notification row stays (the in-app list), with `push_status = skipped`. If the template isn't set up, or staff turned status SMS off, the push goes as before.
  2. **`sms_messages` is the outbox and the log**, like `notifications` for push:
     - The row goes in with the event, the SMS goes after commit, and the same 5-minute cron retries (3 tries).
     - Each sent SMS also writes the staff-only event `sms_sent`, so the booking timeline shows it.
     - The monthly count comes from this table.
  3. **The start code goes in the assignment SMS:** one SMS instead of two, and it arrives before the visit. So there are four booking templates plus the partner welcome; the warranty one comes with P8-T13.
  4. **Variables are filled from the booking when the SMS is sent** (technician, code, amount), so nothing secret is copied into the outbox, and a staff resend always carries current values.
- **Consequences:**
  - ✅ About ₹1 per phone booking (4 SMS). Nobody gets two messages for one event. A missing template never silences an update.
  - ✅ Failed SMS are retried, and staff can see and resend them.
  - ❌ The choice is made when the event is written: a push subscription saved a minute later doesn't change an SMS already queued, and a subscription that has died (404/410) only stops counting once a push to it has failed.
  - ❌ One more table and five env template ids to set (ten with Hindi).

## ADR-033 — Admin tables are rendered on the server, without TanStack Table; exports are CSV until the finance views
- **Status:** Accepted · 2026-12-08 (AC-T02; changes 09 §5 "DataTable" and §6.7c)
- **Context:**
  - 09 §5 planned TanStack Table for every admin list and an Export menu with CSV, XLSX and PDF.
  - The admin lists already page, sort and filter on the server through the URL (ADR-002, ADR-030). TanStack would only re-draw rows the server already sorted, and it would add client JS to every admin page.
  - XLSX and PDF need packages (`exceljs`, a PDF writer). The first screen that really needs them is the finance views (AC-T15: GST-ready export opened in Excel).
  - The owner chose "no new packages" for AC-T02.
- **Decision:**
  1. **`DataTable` is a Server Component.** Sorting is links in the column headers (`?sort=…&dir=…`), pagination is links, filters are a GET form. All of it is in the URL, so a view can be shared and works before the page's script loads.
  2. **Only the parts that must run in the browser are client components:** the column chooser and saved views (both in `localStorage`), the export button, the command palette and shortcuts, and the dialogs.
  3. **Exports are CSV for now:** UTF-8 with a BOM, so Excel shows Hindi correctly. Cells that start with `=`, `+`, `-` or `@` are prefixed with `'`, so a spreadsheet never runs them as formulas. XLSX and PDF come with AC-T15.
  4. **An export is a server action that returns the file's text,** not an `/api/admin/*` route. It goes through `adminAction` like every admin action.
- **Consequences:**
  - ✅ No new dependency, and the admin pages' client JS stays small.
  - ✅ The same URL filters drive the table, the chips, saved views and the export.
  - ❌ Sorting and column changes do a server round-trip instead of an instant client re-sort.
  - ❌ The export is held in memory as one string, which is fine at the 10,000-row cap (a few MB).

## ADR-034 — Invoice PDFs: pdfkit on the server with embedded Noto fonts (P7-T07)
- **Status:** Accepted (2026-12-13)
- **Context:**
  - FR-C-20 needs a PDF invoice that shows Hindi and English correctly and stays under 200 KB. Hindi needs real text shaping: ि goes before its consonant, conjuncts (क्ष, श्र, द्ध), the reph.
  - Hostinger web hosting has no headless browser, so printing HTML to PDF (Chromium) is out.
  - Tried in a scratch project with Noto Sans + Noto Sans Devanagari: `pdf-lib` (+ `@pdf-lib/fontkit`) throws while shaping Devanagari; **pdfkit** (fontkit's shaping) matched the browser's rendering line for line, and the test page with four fonts was 15 KB (fonts are subset).
- **Decision:**
  1. `pdfkit` (pure JavaScript) makes invoices in a route handler, Node runtime only; `serverExternalPackages: ["pdfkit"]` so Next doesn't bundle it (it reads its own font data files).
  2. Fonts: Noto Sans (Latin, ₹) and Noto Sans Devanagari, Regular + Bold, static TTF in `web/assets/fonts/` (SIL OFL, licence file alongside). Text is split into script runs; each run uses the matching font.
  3. A PDF is made once per invoice and language, from the frozen `invoices.details`, and cached in the private upload folder (03 §6).
- **Consequences:**
  - ✅ Correct Hindi with no browser, a small file, no external service.
  - ✅ Nothing reaches the client: the package and fonts stay on the server.
  - ❌ ~1.2 MB of font files in the repo and one more server dependency (owner approved).
  - ❌ Layout is drawn by code (coordinates), not HTML/CSS; a template change bumps the template version so cached PDFs are remade.

## ADR-035 — Refunds through Razorpay; the late-cancel fee paid online by default (P7-T08)
- **Status:** Accepted (2026-12-13)
- **Context:** Staff need to give money back (paid twice, a complaint, a goodwill discount), and the late-cancel fee (06 §7) was only recorded. The roadmap allows two ways to collect the fee: a payment on the cancelled booking or adding it to the next booking.
- **Decision:**
  - **Refunds:** only for online (Razorpay) payments, full or partial, by `payment.refund` staff in the booking's city with a reason. The amount is reserved in a `refunds` row before Razorpay is called (no lock held during the call), so two staff can't refund more than was paid; the webhook finishes it and a dashboard refund is recorded too (05 §6.4). Cash / UPI is given back outside the app.
  - **Refunds change neither the invoice nor the partner ledger**: a credit note comes later (09 §6.5); a change to the technician's share is a staff adjustment (AC-T15).
  - **Late-cancel fee:** a setting, `late_cancel_fee_next_booking`, **off by default** = the customer pays it online on the cancelled booking (nothing to remember at the next visit, no surprise on the next bill); on = it is added to the next booking, shown before Confirm. Staff can waive an unpaid fee.
  - A paid late-cancel fee is posted to the partner ledger like any paid booking (the partner who made the trip gets their share).
- **Consequences:** a new table `refunds`, `bookings.fee_carried_to`, Razorpay's `refund.failed` webhook. The owner can switch the fee to "next booking" in Settings → Bookings & fees, or decide later that GharCare keeps the whole fee (one line in `postJobLedger`).

## ADR-036 — Security review (P8-T05): CSP without nonces, and the accepted risks
- **Status:** Accepted (2026-12-17)
- **Context:** P8-T05 went through guides/05 §2 and §4: every `lib/data` reader (191), `lib/services` function (~150), Server Action (~128) and route handler (27), plus `pnpm audit`, a secret scan of the repo and its history, the client bundle and `EXPLAIN` on the main lists. guides/05 asks for a Content-Security-Policy, and there was none.
- **Decision:**
  - **CSP in `next.config.ts` (`lib/security/csp.ts`), no nonces.** A nonce makes every page dynamic and switches off the static shells / partial prerendering the app relies on for speed on Hostinger (Next.js CSP guide); SRI is experimental and doesn't cover Next's inline flight scripts. So `script-src` keeps `'unsafe-inline'`, and the policy limits everything else: scripts, frames and data only to our origin, Razorpay Checkout and the two opt-in tracking tags; `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`; `upgrade-insecure-requests` when the site is https. XSS is still prevented first by React's escaping and by escaping every inline JSON (`lib/utils/json-ld.ts`).
  - **Fixed in P8-T05:** the FAQ page's JSON-LD did not escape `<` (a content editor could run script for every visitor — the one high finding); rate-limit keys used the client-chosen left end of `x-forwarded-for` (now the right-most hop, `lib/utils/request.ts`); sign-in codes had no per-phone limit (now 5 an hour / 10 a day, `lib/auth/otp-limit.ts`); route handlers read whole bodies before the size check (now `readTextCapped`); the in-memory limiter forgot every count when flooded (now refuses new keys); a deleted account could still use customer / partner actions and be offered jobs (`getActiveSession`, dispatch skips deleted profiles); the assisted-booking phone lookup ignored city scope and listed technicians' addresses; a partner's data export held their customers' addresses and words; masked roles got full technician numbers in the assign list; assisted onboarding could touch another city's applicant; invoice ids weren't checked to be UUIDs (cache folder per spelling); sign-out now ends website preview; the unscoped `getProfile` / `listProfiles` readers were removed; `payments(created_at, id)` index for the Payments list (migration `0045_security_review`).
  - **Accepted risks** (reviewed again before launch, P8-T12):
    1. `script-src 'unsafe-inline'` (above).
    2. `pnpm audit`: 2 moderate, both build / dev tools only — esbuild ≤ 0.24 under drizzle-kit (its dev server, never run) and semver ReDoS under `@serwist/turbopack` (build-time, fixed ranges). Nothing user-controlled reaches them; Dependabot will lift them.
    3. A record with no city (a partner who hasn't chosen one, a booking without a city) is in every staff member's scope (ADR-021), so a city-limited agent can open such an applicant's documents.
    4. Session cookie cache (5 min): a session ended by account deletion, MFA enrolment or `staff:mfa-reset` can keep reading for up to 5 minutes; staff permissions are re-read on every request, and deleted accounts can't act (`getActiveSession`).
    5. Website preview (Draft Mode) isn't re-checked against the session on each page (it is read inside cached functions); it ends on sign-out and shows only unpublished marketing text.
    6. A push subscription moves to whoever registers the same endpoint (shared phones); endpoints are unguessable.
    7. The public lead forms take marketing consent for any number without an OTP (rate-limited per IP and phone); the first message to a number must carry an opt-out.
    8. ~~Technicians keep a finished job's address in their job history~~ — **owner decided (Q19, 2026-12-17):** 7 days after a job is completed or cancelled, the technician's job detail drops the street line, landmark and map pin (area, city and PIN stay; no Navigate button); job lists and the partner home card never carry the street line. The customer's phone number already hides 24 h after completion (NFR-S-05).
    9. Some staff readers take raw ids without their own city check (`listAddressesForUser`, `getAddress` for staff, `listReviewsForAdmin`, `listAuditForTarget`, …); every page calls a scoped reader first. Writes in `lib/data` for non-core tables (addresses, catalog, stores, settings, notifications, analytics) are permission-checked; the core-table rule (guides/05 §2.3) holds.
    10. Hostinger's proxy must append (not replace) `x-forwarded-for` for the per-IP limits to key on the visitor — checked at go-live (guides/07).
- **Consequences:** new pages that inline JSON use `jsonLdHtml`; new third-party scripts need a CSP change in `lib/security/csp.ts`; new customer / partner actions use `getActiveSession()`; per-IP keys use `clientIp()`.

## ADR-037 — Lab LCP for signed-in app pages: 4.5 s in the Lighthouse audit (P8-T06)
- **Status:** Accepted (2026-12-17)
- **Context:** The P8-T06 audit (`pnpm perf:audit`, guides/04 §3) put the app pages' lab LCP at 3.2–3.7 s (booking step 1, booking detail, partner home, job detail) while their performance scores were 85–87 (budget ≥ 80) and the LCP the browser really saw was 0.5–0.8 s. Two things add up: (1) every signed-in page streams its content in a Suspense boundary after the static shell (cacheComponents, the session is per request), and React 19.2 reveals boundaries that stream after the shell no sooner than 300 ms after the shell's first frame (`$RT + 300`), so the content paints after all page JS has loaded on a fast server; (2) Lighthouse's simulated throttling (Lantern) then treats every script that finished before that paint as something the LCP waited for, and replays it at 4× CPU — about 2.5 s that a real phone would spend in parallel with the 300 ms wait, not before it. Fixes already made in P8-T06 (zod out of the browser, the ₹ sign from a local font, server-rendered booking form, push card last, parallel queries) took the scores from 53–73 to 85–87 but cannot move this, short of making signed-in content part of the static shell.
- **Decision:** the audit holds app pages to **lab LCP ≤ 4.5 s** and public pages stay at 2.5 s. The app pages measure 3.4–3.7 s with ±0.4 s between runs (a first try at 4.0 s failed once at 4.03 s), and the simulated number there mostly restates total page JS, which the JS-size, TBT and performance-score budgets already hold. To still catch a real slowdown, every page must also have an **observed LCP** (the unthrottled browser's) **≤ 1.5 s** (measured 0.3–0.7 s), and each reported number is the median of that number over the runs. The **field** target in guides/04 §1 (p75 LCP ≤ 2.5 s for app pages) is unchanged and is what counts once the `web-vitals` beacon exists (P0-T10).
- **Consequences:** an app page over 4.5 s lab LCP or 1.5 s observed LCP fails the audit. Revisit when the beacon has real numbers or React changes the reveal throttle.

## ADR-038 — More ways to sign in: WhatsApp OTP, e-mail OTP (Resend) and Google; the mobile number stays the account (P8-T16)
- **Status:** Accepted (2026-12-21, owner asked for e-mail, Google and WhatsApp sign-in on the new split sign-in screen; e-mail service chosen by the owner: **Resend**)
- **Context:** Until now the only way in was a phone OTP by SMS (ADR-005, ADR-030 §5), and the whole app is built on the verified mobile number: `profiles.phone`, bookings, the technician's call, status SMS. Some customers would rather use Google or their e-mail, and WhatsApp delivers codes more reliably than SMS in some areas.
- **Decision:**
  - **Four ways to get in:** SMS OTP (as before), **WhatsApp OTP** (the same code and limits, sent through MSG91's WhatsApp template API, 05 §3.2), **e-mail OTP** (Better Auth `emailOTP` plugin, 6 digits, 10 min, 5 tries, stored hashed; sent through Resend's HTTPS API, 05 §11 — no new package) and **Google** (Better Auth's built-in Google provider; no package). Each extra method is shown only when it is set up on the server (WhatsApp: MSG91 WhatsApp number + template; e-mail: Resend key + sender; Google: client id + secret) or, for WhatsApp / e-mail, in test-OTP mode.
  - **The verified mobile number is still the account.** An e-mail or Google sign-in on its own creates only a sign-in identity with no profile: nothing in the apps opens for it. The next screen is **Add your mobile number** (`/login/phone`): SMS or WhatsApp OTP. Verifying that number signs the person into the account of that number (a new one if the number is new) and **attaches the e-mail / Google identity to it**: the Google link moves over, and a verified e-mail replaces the placeholder address. The identity-only user is then deleted. From then on, Google or the e-mail code opens that same account directly.
  - **Staff accounts (role `admin`) never get e-mail or Google:** the identity is not attached (it is deleted), and a session created by any path other than the phone OTP / two-factor endpoints is refused for an `admin` user. Staff keep phone OTP + authenticator (guides/05 §4.1).
  - **Limits:** per IP (Better Auth, MySQL) and per address: e-mail codes 5 / hour and 10 / day per address, like phone numbers (P8-T05). E-mail addresses must be plain ASCII and at most 200 characters (the OTP key is stored in an ASCII column of 255).
  - Identity-only users that never added a number are removed after 7 days by the daily retention purge (`purge-location-data` cron).
- **Alternatives considered:** e-mail or Google as a full account without a phone — rejected: technicians must be able to call, and every service, status SMS and the booking rules read the verified number. Hostinger SMTP or MSG91 e-mail — the owner chose Resend (free 3 000 / month, HTTPS API).
- **Consequences:** ✅ more ways in, the same account and data rules. ❌ Three more outside setups for the owner (Resend domain, Google OAuth client, MSG91 WhatsApp number + approved authentication template); a Google / e-mail user always gives a mobile number once.

## ADR-039 — More home services: plumber, electrician, carpenter now; scrap (kabadi) pickup next (P8-T17, P8-T18)
- **Status:** Accepted (2026-12-21, owner asked for "plumber, kude wala etc." with the Stitch mock "Services 2: Filterable Directory & Booking Summary"; chose plumber, electrician, carpenter and **kabadi (scrap) pickup**, with draft visit fees to be corrected in the admin console)
- **Context:** The catalogue had six appliance repairs. Plumbing, electrical and carpentry jobs fit the same visit → inspect → quote → approve → repair → pay flow (06-module-booking). Scrap pickup does not: the customer is paid for the scrap by weight, nothing is repaired, and GharCare's earning from it isn't decided.
- **Decision:**
  - **Plumber, Electrician, Carpenter** become ordinary service categories (seeded like the others, `pnpm db:seed` adds them; DRAFT visit fees ₹149 / ₹149 / ₹199 and draft rate cards, confirmed by the owner in Admin → Services). Partners pick them as skills like any other service; dispatch, estimates, payments and invoices are unchanged. Each gets its own duotone icon.
  - **New public page `/services`**: every active service with its visit fee, a search box and a city picker, and a sticky navy booking summary for the chosen service (08 §1.1). The header's default "Services" link goes there.
  - **Electrical safety:** the electrician service is for planned household work (switches, sockets, wiring faults, fans and lights, MCB); the existing FAQ line stays — sparks, burning smells or shocks are an emergency: switch off the mains and call emergency services.
  - **Scrap pickup is a separate task (P8-T18)** with its own flow: no visit fee, the partner weighs the scrap and **pays the customer** at the published per-kg rates, the receipt shows what was bought and paid. Its rate list is a buying rate, not a charge, so it can't reuse the repair rate card or estimate. It is not offered until P8-T18 is done and the owner has decided GharCare's earning (per-kg margin or a fee from the scrap partner).
  - **Update 2026-12-21 (owner):** GharCare earns a **per-kg (or per-piece) margin** on scrap ("GharCare har kg par margin le"): each buying rate has a margin next to it, and when the partner pays the customer the partner's ledger is charged the margin on what was bought (06 §16). The first buying rates and margins are DRAFT, corrected in Admin → Services. Scrap pickup is seeded switched **off**; the owner switches it on when scrap partners are onboarded.
  - **Waste (kachra) pickup** — "wasted kachra jo koi kam ka nahi hota hai usko bhi uthane ke liye service" — is an **ordinary paid category** (`waste-pickup`): the customer pays a visit fee (DRAFT ₹49) and the partner quotes the load from its rate card (small load, large load, debris sack, bulky item) like any repair estimate. Nothing is bought back.
- **Alternatives considered:** scrap pickup as a ₹0 repair job — rejected: the estimate and invoice would show the customer paying, the payment and ledger rules (P7) assume money flows from the customer.
- **Consequences:** ✅ three more services with no change to the booking rules; one list page for all services. ❌ The marketing texts that say "appliance repair" now undersell the catalogue; the home hero and SEO texts are CMS-editable and are left to the owner. Partner onboarding needs technicians for the new skills before they're switched on in a city.

## ADR-040 — Coupons and referrals: GharCare pays the discount, the partner's earning is unchanged (P9-E5)
- **Status:** Accepted (2026-12-23, owner picked "Referrals & coupons" as the first Phase 9 feature; amounts are DRAFT settings the owner changes in the admin console)
- **Context:** Launch needs a way to bring customers in: discount codes for campaigns and a "refer a friend" reward. A discount changes what the customer pays, but the partner's work and GharCare's commission rules (06 §8, ADR-028) must not silently change with it, and a code must not be usable over and over.
- **Decision:**
  - **Coupons** are created by staff (`coupon.manage`): a code, flat ₹ or percent (with an optional ₹ cap), optional services, dates, a total-use limit, "first booking only", on/off. One coupon per booking, each customer uses a coupon once, entered on the last step of the booking wizard (app bookings only in v1).
  - **The discount applies to the visit's own bill** — visit fee + approved estimate — never to a late-cancel fee carried from an earlier booking, a warranty re-visit or a scrap pickup. It is recomputed whenever the bill changes (estimate approved or rejected) from a snapshot of the coupon's rule taken at booking, so later edits to the coupon don't change booked prices.
  - **GharCare pays the discount.** Commission is taken on the full bill; the partner's ledger gets a `discount_credit` for the discount, so the partner earns exactly what they would have without the coupon. In-house technicians get no ledger entries, as before.
  - **Referrals:** every customer has a code (`REF…`). A new customer who enters a friend's code on their **first** booking gets a flat discount; when that booking is **paid**, the friend gets a personal one-use reward coupon (`RW…`, valid N days). Abuse checks: one account per phone, no own code, first booking only, one referrer per customer, reward only after payment, a monthly cap per referrer. Switched off by default (`referral_enabled`).
  - A cancelled booking frees its coupon / referral, so the customer can use it again.
- **Alternatives considered:** the partner bears the discount (rejected: partners would refuse coupon jobs); wallet / credit balance for rewards (rejected for v1: a reward coupon reuses the coupon engine and needs no new money account or refund rules).
- **Consequences:** ✅ one discount engine for campaigns and referrals; partner payouts unchanged; invoices show the discount line. ❌ GharCare's take on a discounted job can go below zero (a large coupon on a small bill) — the owner sets caps; no device fingerprinting, so a person with two phone numbers can still refer themselves once per number.

## ADR-041 — AMC plans: paid once, visit fee waived, the customer books each visit, a fixed technician pay (P9-E4)
- **Status:** Accepted (2026-12-24, owner's answers to the four P9-E4 questions; plan prices are DRAFT)
- **Context:** Recurring revenue from care packs ("AC service twice a year"). Each choice — how it is paid, what a visit covers, who books it, what the technician earns — changes the whole flow.
- **Decision:**
  - **Paid once for the plan's length** (Razorpay Checkout, or staff record UPI / cash), with a renewal reminder. No auto-debit subscription.
  - **A plan visit has no visit fee.** Repairs found on it are quoted and paid as usual.
  - **The customer books each visit** after a reminder. No booking is created automatically.
  - **GharCare pays the partner a fixed amount per plan visit** (set on the plan), as a ledger credit when the visit completes. Commission is taken on the repair part only.
  - A plan is for **one service at one address**.
- **Alternatives considered:**
  - Razorpay Subscriptions: rejected for now (mandates, failed debits, more setup).
  - A percent off repairs, or a fixed free service: rejected (harder to explain and to price).
  - Auto-created bookings: rejected (technicians arriving at times nobody chose).
  - No pay for the visit: rejected (partners would refuse plan visits).
- **Consequences:**
  - ✅ It reuses Checkout, the wizard, the ledger and the reminder cron, and partners know what a plan visit pays.
  - ❌ Unused visits are GharCare's gain, but a plan whose technician pay is too high loses money (the admin form shows the margin and refuses a negative one).
  - ❌ A refund of a plan is handled by staff in Razorpay's dashboard in v1.


## ADR-042 — In-app chat: per booking, polled, open from assignment until 24 h after the job (P9-E9)
- **Status:** Accepted (2026-12-26, owner's answers to the P9-E9 questions; blocking 2026-12-27)
- **Context:** Customers and technicians call each other for small things (gate, parking, model number). A chat is cheaper and leaves a record, but Hostinger has no WebSockets (ADR-030) and chat content is personal data (DPDP).
- **Decision:**
  - **One chat per booking**, between the customer and the assigned technician; staff read it and can hide a message, but don't write in it.
  - **Open from assignment until 24 h after completion or cancellation**, then read-only; the technician loses read access 7 days after the job ended (like the street line, ADR-036).
  - **Polling** (4 s while the chat is on screen, 15 s when quiet; the unread badge has its own 15 s poll), no realtime service.
  - **Text and one photo per message**, photos compressed in the browser and stored privately like booking photos.
  - **Retention 180 days** after the booking ended; erased accounts lose their messages at once.
  - **Blocking (P9-T14):** either side can block the other. The chat closes for both, in every booking they share, **and dispatch doesn't match the two again** until the one who blocked undoes it. Staff can still assign by hand with a reason; the other person isn't told.
- **Alternatives considered:**
  - A realtime service (Pusher, Ably, Supabase Realtime): rejected for now (cost, a second vendor); it is one of the triggers for the Supabase move.
  - WhatsApp deep links between the two: rejected (exposes numbers beyond the job, no moderation, no record).
  - Chat always open: rejected (customers would bypass the app for later jobs).
  - A block that closes the chat only, with the two matched again later: rejected by the owner (nobody wants the person they blocked at the door again).
- **Consequences:**
  - ✅ No new vendor or cost; reuses the polling, file and notification code.
  - ❌ A message can take up to ~4 s (15 s when quiet) to appear, and polling adds requests while a chat is open.
  - ❌ Staff reading chats is a privacy step: it is audit-logged, and the privacy policy says so.
  - ❌ A chat between users makes the Play Store apps "user-generated content" apps: report, block and terms are required there (P9-T13, P9-T14, docs/store/play-listing.md §4).
  - ❌ A block takes one technician away from that customer: where there are few, their bookings wait longer. Staff see why in the assign list and can assign anyway.
