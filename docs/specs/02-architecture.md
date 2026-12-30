# 02 — Architecture

## 1. Tech stack (summary)

| Layer | Choice | Why (details in DECISIONS.md) |
|---|---|---|
| Framework | **Next.js 16 (App Router) + React 19 + TypeScript (strict)** | One codebase for SEO-friendly website, customer app, partner app and admin. Server Components keep client JS small |
| Styling | **Tailwind CSS v4** + **shadcn/ui** (Radix primitives, copied into the repo) | Zero-runtime CSS, consistent design tokens, accessible components |
| Icons | **lucide-react** (tree-shaken) | Light, consistent line icons |
| Forms & validation | **react-hook-form + zod** | Same zod schema validates on client and server |
| Client data | **TanStack Query** (only in interactive client screens that need client caching) | Caching, retries, optimistic updates. Simple status polling uses a tiny poller + `router.refresh()` instead (P2-T08). Offline bookings are a small copy kept on the phone, not TanStack Query (ADR-031) |
| i18n | **next-intl** (`hi`, `en`) | Server-side translations, no hydration cost |
| PWA | Next.js `app/manifest.ts` + **Serwist** (`@serwist/turbopack`) service worker | Offline shell, caching, install, web push |
| Database | **MySQL** on the same Hostinger plan, via **Drizzle ORM + `mysql2`** (server only, `web/lib/db/`) | One plan, one bill. Business rules in TypeScript service functions (`lib/services/*`), permission checks in the data-access layer (`lib/data/*`) — ADR-030 |
| Auth | **Better Auth** (library, not a hosted service) + phone-number OTP plugin, sessions in MySQL. `sendOTP` → **MSG91** (DLT-registered template) | India-compliant SMS delivery, no extra vendor (ADR-030, ADR-005) |
| Maps | **Ola Maps** (tiles, geocoding, autocomplete, directions) rendered with **MapLibre GL JS**, lazy-loaded. A provider interface allows swapping to Google Maps | India-focused data, generous free tier, open-source renderer |
| Navigation for mechanic | Google Maps app deep link | Best turn-by-turn, free, no API cost |
| Live tracking | **HTTP polling** (~10 s both directions); only the latest point per booking in `booking_live_location` | Hostinger has no inbound WebSockets. ~10 s lag is fine for a technician driving across town (ADR-030) |
| Files | Private folder on the hosting disk (outside `public/` and the app directory), served by an authorised route handler | No storage vendor; ID documents are never public (ADR-030) |
| Scheduled jobs | **Hostinger cron** → `/api/cron/<job>` with a secret header, small batches (< 120 s) | No always-running workers on shared hosting (ADR-030) |
| Push | Web Push (VAPID), sent by `lib/push` on node:crypto (RFC 8291/8292, no library; P6-T02) | Works on Android Chrome and iOS 16.4+ home-screen apps |
| Payments | Cash/UPI recorded in v1 → **Razorpay** (Phase 7), Razorpay Route for payouts later | Indian standard, UPI-first |
| Hosting | **Hostinger Business** ("Unlimited") web hosting: Next.js runs as a Node.js app, MySQL on the same plan, deployed from GitHub | One plan, one bill. Business is the cheapest Hostinger web plan that runs Node.js (ADR-030) |
| Monitoring | **Sentry** (errors) + real-user Web Vitals via Next.js `useReportWebVitals` → first-party events (sampled) | Know about problems before users complain |
| Testing | **Vitest**, **Playwright** (mobile viewports), DB integration tests with Vitest against MySQL 8.4 in Docker (`pnpm test:db`), **Lighthouse** budgets from Playwright (`pnpm perf:audit`, guides/04 §3) | See `guides/06-testing.md` |
| Tooling | **pnpm**, ESLint, Prettier, Husky + lint-staged, GitHub Actions | |
| Native wrapper (Phase 9) | **Capacitor** + background-geolocation plugin for the partner app | Background GPS when the screen is off (a PWA can't do this) |

## 2. System diagram

```
                 ┌─────────────────────────────────────────────────────────┐
                 │            Browser / Installed PWA (one codebase)        │
                 │  Customer app  │  Partner app (/partner)  │  Admin (/admin)│
                 │  Service Worker (Serwist): shell cache, offline, push   │
                 └───────┬───────────────────────────────────────┬─────────┘
                         │ HTTPS only: pages, server actions,    │ tiles / geocode
                         │ polling ~10 s (no WebSockets)         │
                         ▼                                       ▼
  ┌──────────────────────────────────────────────────────┐  ┌────────────────┐
  │ Hostinger Business ("Unlimited") — one plan          │  │  Ola Maps APIs │
  │  ┌──────────────────────────────────────────────┐    │  │  (MapLibre GL) │
  │  │ Next.js (Node.js app)                        │    │  └────────────────┘
  │  │ • Server Components · Server Actions         │    │
  │  │ • Route handlers: /api/bookings/*,           │    │
  │  │   /api/files/*, /api/cron/*, /api/webhooks/* │    │
  │  │ • Better Auth (phone OTP) ───────────────────┼────┼──► MSG91 (DLT SMS)
  │  │ • lib/data/*     permission checks           │    │
  │  │ • lib/services/* transactions, state machine ┼────┼──► Web Push (VAPID)
  │  └──────────────┬──────────────────┬────────────┘    │
  │                 │ Drizzle + mysql2 │ fs (server)     │
  │                 ▼ (server only)    ▼                 │
  │  ┌──────────────────────────┐ ┌──────────────────┐   │
  │  │ MySQL (≤ 3 GB / database)│ │ Private files dir│   │
  │  └──────────────────────────┘ │ (outside public/)│   │
  │                               └──────────────────┘   │
  │ Hostinger cron ──► /api/cron/<job> (secret header)   │
  └──────────────────────────────────────────────────────┘
                         ▲
                         │ webhooks
                  ┌──────┴──────┐        ┌───────────┐
                  │  Razorpay   │        │  Sentry   │
                  └─────────────┘        └───────────┘
```

The browser never talks to the database. Every read and write goes through server code (ADR-030).

## 3. Key architectural rules

1. **Server Components by default.** Add `"use client"` only for interactivity (forms, maps, polling). Keep client components small and at the leaves of the tree.
2. **Business logic lives in service functions** (`web/lib/services/*`, ADR-030). State transitions, dispatch, OTP checks and money calculations each run in one transaction: `SELECT … FOR UPDATE` on the row, state-machine check, the change, and the `booking_events` / audit row. Nothing else updates those tables. This keeps rules consistent across customer, partner and admin, and safe even if someone calls an endpoint directly.
3. **Server-only data access with a permission check on every query** (replaces RLS). The browser never connects to MySQL; DB credentials live only in server env. Server Components, Server Actions and route handlers call the data-access layer `web/lib/data/*`, which checks session, role, city scope and ownership before touching rows. A query without a permission check is a bug — code review and tests look for it.
4. **One app, three surfaces.** Route groups split the customer, partner and admin areas. Each area loads only its own code.
5. **Push + polling instead of realtime.** Booking status changes reach clients by web push and by polling while a screen is open. GPS points are polled every ~10 s; only the latest point per active booking is stored and it is deleted when the job ends (see 07-module-live-tracking, ADR-030).
6. **Heavy things are lazy.** MapLibre, image cropper, PDF generator and charts are loaded with `next/dynamic` only on the screens that need them.
7. **Provider interfaces for vendors.** `lib/maps/`, `lib/sms/`, `lib/payments/` hide vendor SDKs behind small interfaces, so we can switch vendors without touching screens.
8. **Times:** stored in UTC (MySQL connection time zone `+00:00`), displayed in `Asia/Kolkata`. **Money:** integer paise.
9. **Stay inside the shared-plan limits** (§9): short requests, small cron batches, a small DB pool, no background workers.

## 4. Repository structure (target)

```
gharCare/
├── docs/                          ← this documentation
├── legacy-prototype/              ← old static demo (reference only, P0-T01)
├── web/                           ← Next.js app
│   ├── app/
│   │   ├── [locale]/
│   │   │   ├── (marketing)/       home, services/[slug], [slug]/[service] (city pages: the city key sits in [slug]), about, legal
│   │   │   ├── (auth)/login       phone → OTP → role select
│   │   │   ├── (customer)/        app/…  bookings, book, addresses, profile, notifications
│   │   │   ├── partner/           partner app: onboarding, home, jobs/[id], earnings
│   │   │   └── admin/             dashboard, bookings, partners, services, areas, settings, live-map
│   │   ├── api/                   route handlers: webhooks/razorpay, track/[bookingId], files/[id], cron/*, maps/{autocomplete,reverse,static}, serviceability (PIN check)
│   │   ├── manifest.ts            customer PWA manifest
│   │   ├── sw.ts                  Serwist service worker source
│   │   └── offline/               offline fallback page
│   ├── components/
│   │   ├── ui/                    shadcn/ui primitives (Button, Sheet, Dialog…)
│   │   ├── shared/                StatusChip, BookingTimeline, EmptyState, PriceTag…
│   │   ├── customer/  partner/  admin/
│   │   └── map/                   map-view (MapLibre, lazy), location-picker, static-map; TrackingMap (P5)
│   ├── lib/
│   │   ├── db/                    client.ts (mysql2 pool + Drizzle), env.ts, schema/ (Drizzle tables)
│   │   ├── data/                  data-access layer: permission-checked reads/writes per resource
│   │   ├── services/              transactional business rules (createBooking, respondOffer, …)
│   │   ├── auth/                  Better Auth config (phone OTP plugin, sendOTP → lib/sms)
│   │   ├── sms/                   MSG91 provider
│   │   ├── maps/                  provider.ts interface, ola.ts, index.ts (picks the vendor), cached.ts, geo.ts, style.ts + client.ts + picker.ts (browser map), links.ts (05 §4)
│   │   ├── payments/              razorpay.ts
│   │   ├── push/                  subscribe.ts, send.ts
│   │   ├── validation/            zod schemas shared by client & server
│   │   └── utils/                 money.ts (paise ↔ ₹), dates.ts (IST), phone.ts
│   ├── messages/                  hi.json, en.json (next-intl)
│   ├── db/
│   │   ├── migrations/            generated by drizzle-kit, applied with `pnpm db:migrate`
│   │   └── seed.ts                services, cities, demo users (local/staging only)
│   ├── public/                    icons, partner manifest, static images (build-time only)
│   └── tests/                     unit + DB integration (vitest) and e2e (playwright)
├── docker-compose.yml             local MySQL 8.4
└── .github/workflows/             ci.yml (web, database, e2e + Lighthouse budgets)
```

Uploaded files live outside the repo and the app directory (e.g. `~/gharcare-files/`, path from env `UPLOADS_DIR`), so redeploys don't delete them.

## 5. Routing & surfaces

| Surface | Path | Who | Notes |
|---|---|---|---|
| Marketing site | `/[locale]`, `/[locale]/services/[slug]`, `/[locale]/[city]/[service]` | Everyone | Static (SSG), SEO, JSON-LD `LocalBusiness`/`Service` |
| Login | `/[locale]/login` | Everyone | Phone → OTP → role select (first time) |
| Customer app | `/[locale]/app/*` | role = customer | Bottom nav: Home · Bookings · Notifications · Profile |
| Partner app | `/[locale]/partner/*` | role = mechanic | Separate manifest "GharCare Partner" (`id` / `start_url` `/partner`, ADR-011) so mechanics get their own icon. First launch asks for the language (FR-M-17) |
| Admin | `/[locale]/admin/*` | role = admin | Desktop-first, responsive. `noindex` |

### 5.1 Play Store apps (TWA, ADR-029, P7-T11)

Both PWAs go to Google Play as Trusted Web Activities built with Bubblewrap (`@bubblewrap/cli`, run with `npx` on the owner's machine; not a project dependency). The apps are thin Android shells: the website is the app, so a deploy updates them.

| | Customer | Partner |
|---|---|---|
| Play name / launcher | GharCare / GharCare | GharCare Partner / GC Partner |
| Package (default) | `in.gharcare.app` | `in.gharcare.partner` |
| Start URL | `/` (→ saved language) | `/partner` (→ saved language) |
| Web manifest | `/manifest.webmanifest` | `/en/partner/manifest.webmanifest` |
| Icons | the 512 px `any` and `maskable` icons of the live web manifest (today's icons, or the Theme's app icon) | same, from the partner manifest |
| Extras | Notifications (web push delegated to Android) | Notifications + location delegation (the job tracker's GPS) |

- **Digital Asset Links:** `GET /.well-known/assetlinks.json` lists, for each app with at least one fingerprint, `delegate_permission/common.handle_all_urls` for its package and SHA-256 certificate fingerprints. Env (server-only, read per request): `TWA_CUSTOMER_PACKAGE`, `TWA_PARTNER_PACKAGE` (defaults above; a malformed name is left out), `TWA_CUSTOMER_SHA256`, `TWA_PARTNER_SHA256` (comma- or space-separated; with or without colons, any case; written as `AA:BB:…`; invalid ones are dropped). Put both the Play App Signing key and the upload key. No fingerprint → `[]`, so the app opens with a browser bar instead of full screen. `application/json`, cached 1 h, never redirected (the proxy skips paths with a dot).
- **Bubblewrap config:** `pnpm twa:manifest --host <domain>` reads both live web manifests (the site must be up on that domain) and writes `android/customer/twa-manifest.json` and `android/partner/twa-manifest.json` from the table above (theme `#0b2b50`, background `#f5f7fa`, portrait, `minSdkVersion` 24, `fallbackType` `customtabs`, site-settings shortcut on). A rerun keeps each file's `appVersion`, `appVersionCode` and `signingKey`. Only these files (and `android/README.md`) are committed; the generated Android projects, keystores and builds are git-ignored.
- **Store assets:** `pnpm store:assets --base <url>` saves phone screenshots (1080 × 1920, en + hi) of the public screens and the 1024 × 500 feature graphics into `android/store/out/` (git-ignored). Signed-in screens are added from a real phone.
- **Listing, Data safety and content rating answers:** `docs/store/play-listing.md`; runbook: `docs/guides/08-play-store.md`.
- **Before submitting:** Play requires an in-app way to delete the account and a web link for deletion requests (Data safety form) → P8-T02 comes first. A personal Play account also needs a closed test with ≥ 12 testers for 14 days before production.

Role guard: `proxy.ts` does a cheap cookie check only (no DB call). A server-side `requireRole()` helper in each group layout reads the Better Auth session from MySQL and redirects users with the wrong role. `lib/data/*` checks again on every query.

## 6. Main data flows

### 6.1 Login
```
Phone → authClient.phoneNumber.sendOtp({ phoneNumber })        (Better Auth phone-number plugin)
      → server creates the OTP + checks rate limits (stored in MySQL) → sendOTP() → MSG91 (DLT template)
User enters OTP → authClient.phoneNumber.verify() → session row in MySQL + HttpOnly cookie
First login → profiles row created in the same request → role-select screen → setRole service
Development: fixed test OTP, no SMS sent
```

### 6.2 Booking → dispatch → job
```
Customer: createBooking service (validates area, slot, fee snapshot) → bookings(status=pending)
  → same transaction inserts booking_events; after commit → advanceDispatch (one round, 06 §4)
Dispatch: findNearbyMechanics (bounding box + haversine; skill, online, approved, not busy)
  → booking_offers(status=offered, expires_at=now()+90s) → push to mechanic (partner home also polls offers ~10 s)
Mechanic accepts → respondOffer service (SELECT … FOR UPDATE, first accept wins) → bookings.status=assigned
No accept in time → offer expired (checked on read) → next mechanic, triggered by a reject, by status polls,
  or by the /api/cron/dispatch sweep → after N tries alert admin
Mechanic: startJourney → on_the_way (location polling begins)
        → markArrived → verifyStartOtp → inspecting
        → submitEstimate → estimate_sent → customer respondEstimate → in_repair | completed
        → completeJob (+ payment record) → completed
```
Details: `06-module-booking.md`.

### 6.3 Live tracking
```
Partner app (on_the_way / arrived): watchPosition → filter → keep only the latest fix
  → every ~10 s POST /api/bookings/{id}/location {lat,lng,heading,speed,accuracy}
     → service checks: caller is the assigned mechanic, status is on_the_way/arrived
     → upsert booking_live_location (one row per booking) · also updates mechanic_locations (≤ every 30 s)
Customer app: GET /api/bookings/{id}/location every ~10 s while the tab is visible (paused when hidden)
  → moves marker, recomputes ETA; the response also carries the booking status
Access: only the booking's customer, the assigned mechanic, permitted staff (lib/data check)
Job leaves arrived → booking_live_location row deleted
```
Details: `07-module-live-tracking.md`.

### 6.4 Notifications
```
Service function writes a booking_events row and, in the same transaction, one notifications row
  per recipient (push_status = pending; it is also the in-app notification centre's row, 03 §3;
  who gets what: 06 §13)
  → after commit (withTxRetry runs the afterCommit hooks): Next's after() sends each row once the
    response has gone, to the recipient's push_subscriptions (RFC 8291/8292, 05 §5)
    → the service worker shows the notification
Retry: Hostinger cron → /api/cron/send-pending-push (every 5 min) re-sends pending / failed rows;
  404/410 deletes the subscription (P6-T03)
```

### 6.4b Website CMS publish (ADR-022)
```
Staff edits content in /admin/website/* → saved as draft (cms_* tables)
  → Preview: Next.js Draft Mode renders the real page with draft data (staff only)
  → Publish: server action (cms.publish) copies draft → published + version row → revalidateTag('cms:…')
  → The next visitor request regenerates only the affected static pages (ISR). No CMS code ships to the browser
```

### 6.5 Payments (Phase 7)
```
Customer taps Pay → server action creates Razorpay order (amount from DB, never from client)
  → Razorpay Checkout (UPI/cards) → client sends payment_id+signature → server verifies signature
  → Razorpay webhook (payment.captured) → idempotent update of payments + bookings.payment_status
```

### 6.6 Files (ADR-030)
```
Upload: browser compresses the image (WebP) → Server Action checks session + permission
  → writes {UPLOADS_DIR}/{kind}/{id}.webp (outside public/) + a row with owner and kind
Read: GET /api/files/{id} → lib/data checks who may see it → streams the file (Cache-Control: private)
CMS media: same disk, folder site-media/, served by /media/{id} with public cache headers
  (files added after the build are not served from public/)
```

## 7. Environments

| Env | App | Database | Purpose |
|---|---|---|---|
| Local | `pnpm dev` | MySQL 8.4 in Docker (`docker compose up -d`), `pnpm db:migrate` + seed | Development, seed data, fixed test OTP |
| Staging | Second Node.js app on the same Hostinger plan (subdomain, `noindex`) | Separate staging database on the same plan | Review and QA (no per-PR previews; CI runs the checks on every PR) |
| Production | Hostinger Node.js app (custom domain), deployed from GitHub `main` | Production database on the same plan | Real users |

Secrets live in the Hostinger app's environment settings (hPanel), never in git. Staging counts against the same process limit (§9). See `guides/07-deployment.md`.

## 8. Caching & offline strategy

| Resource | Strategy |
|---|---|
| App shell, JS/CSS chunks (not the admin console's page files), fonts, icons | Precache (Serwist) — cache-first, versioned per build |
| Marketing pages | Static generation + CDN. Stale-while-revalidate in the SW |
| Service catalog (categories, fees, rate cards) | Server cache: `getCatalog()` in `lib/catalog/cached.ts` (`"use cache"`, profile `catalog` in `next.config.ts`: re-read from MySQL at most hourly, tag `catalog`). Feeds the marketing home, service pages, footer, sitemap and `/app`. Admin catalog edits expire it (P2-T11). With no `DATABASE_URL` (CI build job) it serves the seed catalog |
| Map tiles | Runtime cache-first, max 300 entries, 7 days |
| App data (pages, route handlers) | **Never cached by the SW** (ADR-031): network-only for `/api/*` and the pages under `/{locale}/app`, `/partner`, `/admin`, `/login`, `/track`; a new worker deletes any such entries an older one cached (`lib/offline/sw-cache.ts`). Instead the customer app keeps a small copy on the phone in `localStorage` (`lib/offline/bookings.ts`, P6-T08): home, My bookings and the booking detail save the bookings they show (service, code, status, date + slot; the detail adds the address and the technician's name and number while the page shows them). Up to 20 bookings, each for 30 days, cleared on sign-out. The **start code** (P3-T11) is kept the same way (cleared when the page no longer shows it, after 15 days, and on sign-out). The offline page shows both. The partner app keeps nothing (a job holds the customer's details) |
| Mutations while offline | Blocked: booking and job actions are disabled while Next's `useOffline()` says offline, and the global banner says actions wait for the connection (P6-T08). Other forms rely on `experimental.useOffline`: the request waits and is sent once the connection is back. No background sync in v1 |
| Offline navigation | A page that can't load falls back to the precached `/offline` page (in the URL's language). It shows the bookings and start codes kept on the phone, and reloads the page that was asked for once the connection is back. Inside the app, a link tapped offline waits (`experimental.useOffline`). When the connection comes back, the open page refreshes |

**Clearing a cache after a save:** `expireTags(…)` in Server Actions, `expireTagsFromRoute(…)` in route handlers (`lib/cache/expire-tags.ts`); ESLint refuses `updateTag` / `revalidateTag` elsewhere. They expire the tags at once and again 5 s after the response. Next stamps a prerendered page with the time its render ended, so a page that read the old rows just before the save and finished just after it would otherwise count as fresh for up to an hour (found 2026-12-30 through a flaky e2e test). In that rare case visitors see the old page for about 5 s.

## 9. Capacity & hosting limits (Hostinger Business, ADR-030)

Plan facts as of v6 (22 Sep 2026); re-check in P0-T13.

| Limit | Value | What we do |
|---|---|---|
| Processes / threads | 120, shared by all sites on the plan. One Next.js app ≈ 10–11; `www` and the bare domain each run a process | Only production + staging apps on this plan; no other sites. Watch the process count in hPanel; 503s = upgrade trigger (§10) |
| Entry processes (concurrent requests) | 60 | Keep requests short (target < 300 ms). Polling endpoints read one indexed row. 50 simultaneous trackings ≈ 10 req/s |
| CPU / RAM | 2 cores / 3 GB | No image processing on the server (browser compresses). Heavy reports use summary tables refreshed by cron |
| Request time | Stopped after 120 s | Cron jobs work in small batches and stop well before 120 s; exports are capped |
| Database | MySQL only, 3 GB per database, 75 connections per user, 120 s max query | `mysql2` pool ≤ 10 connections per app. No location history; `data-retention` deletes `analytics_events` after 180 days (P8-T19). `ops-watch` warns when the database gets big |
| Disk | 50 GB, 600k inodes | Images ≤ 300–400 KB WebP; retention purge for documents and photos |
| Not available | Inbound WebSockets, always-running workers, own ports, Docker, Redis | Polling instead of realtime, cron instead of workers, rate limits and caches in MySQL / in-process (single instance) |
| Database engine, backups, cron | MariaDB (example 11.8); daily backups kept 7 days or weekly kept 7 weeks; cron every minute at best | Read the version on our plan in P0-T13. CI tests on MariaDB and MySQL. Our own weekly DB export via cron |

## 10. Upgrade path to Supabase (later)

The pilot runs without Supabase. Move when an ADR-030 trigger is hit: many simultaneous live trackings, 503s from the process limit, the database nearing 3 GB, a need for instant realtime, or more than one developer.

- All database access is in `lib/db`, `lib/data` and `lib/services`, so the change stays contained. Screens don't change.
- Steps: port the Drizzle schema to Postgres, export and import the data, switch tracking from polling to Supabase Realtime, optionally add RLS as a second safety net.
- Rough effort: 2–4 weeks. Cost: Supabase Pro ~$25/month (`11-cost-estimate.md`).
