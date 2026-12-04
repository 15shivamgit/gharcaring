# Phase 2 — Service Catalog & Customer Booking (manual assignment)

**Goal:** a customer books a service in ≤ 3 steps and follows its status. An admin sees the booking and **manually** assigns a (seeded) mechanic.
**Milestone:** M1 — Bookable · **Estimate:** 8–10 days
**Specs:** FR-C-01, 05–12, 16–17, FR-D-01–03, 07, 12, FR-A-09 · `06-module-booking.md` · `03-data-model.md` · ADR-030 (data access, services)

---

### [x] P2-T01 · Catalog, areas & settings tables + seed · `S`
**Steps:**
- Migrations: `service_categories`, `service_areas`, `app_settings` (+ `lib/data/catalog.ts`: public read of active categories; admin write).
- Seed 6 services (hi/en names, descriptions, `common_issues`, **`rate_card`** with 4–8 common repairs each and price ranges — draft values confirmed by owner/mechanics from P0-T00, `is_featured`), 6 cities (Begusarai active), and default `app_settings` (including `warranty_days: 30`).

**Done when:**
- [x] The seed gives 6 active categories; a signed-out read works; a customer can't write (`test:db`)

> Done 2026-12-03. Migration `0004_catalog`. `lib/data/catalog.ts` (public `listActiveCategories` / `getActiveCategoryBySlug`; admin `listAllCategories`, `createCategory`, `updateCategory`, zod-validated incl. JSON shapes — `lib/validation/catalog.ts`), `lib/data/areas.ts` (`listActiveAreas`, `isServiceable` via haversine), `lib/data/settings.ts` + registry `lib/settings/registry.ts` (keys, schemas, defaults; invalid stored values fall back). `pnpm db:seed` (`db/seed.ts`, `tsx`): 6 services with hi/en text, 4–6 common issues and 5–7 rate-card items each, Geyser featured as "Winter special"; 6 cities (Begusarai active, 15 km); 8 default settings incl. `warranty_days: 30`. Idempotent (insert-missing only) — CI seeds twice. **Rate-card prices are drafts → owner/mechanics confirm (P0-T00).** The static `lib/catalog/services.ts` is replaced by DB reads in P2-T04. Tests: unit 66, `test:db` 45.

**Depends on:** P1-T01 · **Refs:** 03-data-model §3

---

### [x] P2-T02 · Core booking tables (+ minimal mechanics) · `M`
**Steps:**
- Migration `create_mechanics_core`: enum `mechanic_status`, tables `mechanics` (core columns) and `mechanic_skills`. Extend `setRole('mechanic')` to create the `mechanics` row. `lib/data/mechanics.ts` `getMechanicPublic()` returns only public columns.
- Migration `create_bookings`: enums `booking_status`, `time_slot`, `actor_type`, `payment_status`; tables `bookings`, `booking_otps`, `booking_events`, `booking_photos`; booking `code` generator (`GCYYMM-#####` from a per-month counter row locked with `SELECT … FOR UPDATE`); indexes.
- `lib/data/bookings.ts` read functions per the data model (no direct writes — those go through `lib/services`). `test:db`: customer sees own, mechanic sees assigned, others denied; no mechanic-facing function returns `booking_otps`.
- Seed 4 mechanics (2 approved, with skills).

**Done when:**
- [x] Migrations apply; `pnpm test:db` passes

> Done 2026-12-03. Migration `0005_mechanics_bookings`: `mechanics` (core columns; `store_id` FK waits for `stores`), `mechanic_skills`, `bookings` (generated stored `city` from the address snapshot, all listed indexes, unique `(customer_id, client_request_id)`), `booking_code_counters`, `booking_otps`, `booking_events` (bigint auto-increment), `booking_photos`. `setRole('mechanic')` creates the draft `mechanics` row in the same transaction. Booking codes: `lib/bookings/code.ts` (IST month, format) + `nextBookingCode(tx)` (one-statement counter with `LAST_INSERT_ID`, row locked till commit) + `withTxRetry` for deadlocks. Reads: `lib/data/bookings.ts` (customer own + start OTP while unused; assigned mechanic — never the OTP, customer name only; staff list/filter by status & city + internal events, no OTP; others get NOT_FOUND) and `lib/data/mechanics.ts` (`getMechanicPublic`, own, staff list). Demo seed `pnpm db:seed --demo`: admin, 2 customers, 4 mechanics (2 approved with skills, 1 pending, 1 draft); refused in production. Tests: unit 69, `test:db` 59 (parallel codes unique + consecutive, OTP never in mechanic/admin output), Playwright 46/46.

**Depends on:** P2-T01 · **Refs:** 03-data-model §3 bookings, booking_otps, booking_events

---

### [x] P2-T03 · Booking services: create, cancel, reschedule · `M`
**Steps:**
All in `lib/services/bookings.ts`, each in one transaction (`SELECT … FOR UPDATE`) that also writes the `booking_events` row.
- `createBooking(session, ...)`: role check; the address belongs to the caller; date/slot rules (06-module-booking §3); ≤ 5/day; idempotency via `client_request_id`; snapshot the fee and address; generate the OTP; insert the `created` event. (The serviceability check is added in Phase 4; for now, validate the city is an active area.)
- `cancelBooking(session, id, reason)`: policy per §7 (fee only recorded).
- `rescheduleBooking(session, id, date, slot)`: only before `on_the_way`.
- Error codes per §10 (`AppError`). A `test:db` test for each rule.

**Done when:**
- [x] All rules in 06-module-booking §2/§3/§7 relevant to these functions have passing `test:db` tests

**Depends on:** P2-T02 · **Refs:** 06-module-booking

> **Done (2026-12-03):** `lib/services/bookings.ts` (create / cancel / reschedule), pure rules in `lib/bookings/slots.ts` + `state.ts` (unit-tested), zod inputs in `lib/validation/booking.ts`, §10 codes in `lib/errors.ts`. `tests/db/060-booking-services.test.ts` (25 tests): snapshots, role/ownership, inactive category, inactive city, date window, same-day 2 h rule, enabled slots, 5/day (cancelled count, assisted don't, new IST day resets), idempotency incl. a parallel double tap and the 10-min window, cancel fees per status, admin reason, final states, a cancel race, reschedule rules. Spec fixes: 06 §2 slot rule now matches §3 (2 h, not "+60 min"); 06 §2 reschedule row; 06 §8 cancelled `total_due`; 06 §9 key reuse; 03 §4 lock list.
> **Left for later:** translated `errors.*` messages arrive with the wizard UI (P2-T06/T07); `admin_audit_log` for staff cancels with P2-T09; dispatch after create in Phase 4.

---

### [x] P2-T04 · Customer home (catalog from DB) · `S`
**Steps:**
- `/app`: greeting, default-address chip, **featured seasonal services strip** (`is_featured`, with label, FR-C-24), `ServiceTile` grid from `service_categories` (server component, cached 1 h), active-booking card (most recent non-final booking).
- Service page `/services/[slug]` shows the **rate card** ("Common repairs & usual prices", FR-C-23) with the note "Final price after inspection, only with your approval".
- Marketing home and service pages now also read the catalog (SSG with revalidate).

**Done when:**
- [x] Changing a fee in the DB shows on `/app` (after revalidate); skeleton + empty states exist

**Depends on:** P2-T01, P1-T05 · **Refs:** FR-C-01, 08-screens wireframe "Customer — Home"

> **Done (2026-12-03):** catalog read once through `lib/catalog/cached.ts` (`"use cache"` + `cacheLife("catalog")` = 1 h, tag `catalog`, `revalidateCatalog()` ready for P2-T11; seed fallback when no DB is configured, so the CI build job still works). `lib/catalog/model.ts` maps rows to plain `PublicService` (unit-tested). Static `lib/catalog/services.ts` and the per-service copy in `messages/*` are gone; cities moved to `lib/catalog/cities.ts`. `/app`: greeting with first name, default-address chip (or "Add your address"), active-booking card (`getActiveBookingForCustomer`, DB-tested), "In season" featured strip, service grid; each part streams in its own Suspense with skeletons; empty state when no service is active. Service page: common issues, rate card ("Common repairs & usual prices" + "Final price after inspection, only with your approval"), featured label. Marketing home, footer and sitemap read the same catalog. `ServiceIcon` takes the DB `icon` key (wrench for unknown). e2e `customer-home.spec.ts`: rate card, 404 slug, home parts, and a fee changed in MySQL showing on `/app` (CI builds with `CATALOG_REVALIDATE_SECONDS=5`).
> Until P2-T06/T07 exist, tiles open the service page and the booking card opens `/app/bookings`.

---

### [x] P2-T05 · Booking wizard — Step 1: problem (+ photos) · `M`
**Steps:**
- `/app/book/[service]`: service header with fee; issue quick-pick chips from `common_issues` (multi-select); a collapsible "Usual repair prices" rate card; note (≤ 500 chars, counter); up to 3 photos (client-side compression to WebP ≤ 400 KB, preview, remove).
- Track `booking_step_viewed` (step 1/2/3) and `booking_confirmed` events (P0-T12).
- Wizard state is kept in the URL/search params + sessionStorage (survives a refresh). Progress bar "Step 1/3".
- Photos are uploaded after the booking is created (P2-T06), to the private upload folder (`booking-photos/<booking id>/`), served only to booking parties + admins via an authorised route.

**Done when:**
- [x] Works on a low-end phone; compression keeps photos ≤ 400 KB; back/forward navigation keeps state

**Depends on:** P2-T04 · **Refs:** FR-C-05–07

> **Done (2026-12-03):** `/app/book/[service]`: wizard header with "Step 1/3" progress bar, service + inspection fee, quick-pick chips from `common_issues` (stored as their English text = `issue_tags`), collapsible "Usual repair prices" (`<details>`, no JS), note with 0/500 counter, up to 3 photos. Photos: `preparePhoto` (longest side 1600 → 800 px, WebP/JPEG, ≤ 400 KB; compressor loaded only when a photo is picked), kept in IndexedDB (`lib/booking/photo-store.ts`) until P2-T06 uploads them. Draft (issues, note, `requestId` for createBooking idempotency) in sessionStorage per service (`lib/booking/draft.ts`); the step lives in the URL path. Needs ≥ 1 issue or a 3+ character note. `booking_step_viewed` sent per step (needed P0-T12, done first). `/app` tiles and the featured strip now open the wizard. Step 2 is a placeholder (summary + "next update") until P2-T06. e2e `booking-step1.spec.ts`: 2400×1800 noisy PNG → ≤ 400 KB, next/back/forward/refresh keep chips, note and photo, remove photo, Hindi, unknown service; the mobile run uses 4× CPU throttling.

---

### [x] P2-T06 · Wizard — Step 2 address, Step 3 slot & confirm · `M`
**Steps:**
- Step 2: saved addresses as radio cards + "Add new" (reuses `AddressPicker`).
- Step 3: date pills (next 7 days), slot cards (disabled when not allowed), summary, fee + "repair extra after your approval" note, sticky orange **Confirm booking** CTA.
- Server action → `createBooking` → upload photos → redirect to the booking detail with a success toast.
- Handle errors (daily limit, slot no longer valid, duplicate).

**Done when:**
- [x] A returning customer with a saved address can book in **< 60 s**
- [x] Double-tapping confirm creates only one booking

**Depends on:** P2-T03, P2-T05, P1-T08 · **Refs:** FR-C-05, 08, 10, wireframe "Book step 3"

> **Done (2026-12-03):** Step 2 `/app/book/[service]/address`: saved addresses as radio cards (default pre-selected, choice kept in the draft), "Add new address" → `/app/addresses/new?next=` and back. Step 3 `/app/book/[service]/slot`: 7 date pills (`lib/booking/days.ts` `bookableDays`, from the `slots_enabled` setting and the slot cut-off rules), slot cards (full/past ones disabled), summary with "Change" links, fee + fee note, sticky **Confirm booking**. Opening step 2/3 without the earlier step sends the customer back. `confirmBookingAction` (`lib/actions/bookings.ts`) sends the form + compressed photos in one request (server-action body limit 2 MB = 3 × 400 KB + form), calls `createBooking` (idempotent by the draft's `requestId`) and then `addProblemPhotos` (`lib/services/booking-photos.ts`: checks size + magic bytes, ≤ 3, own non-final booking, writes `booking-photos/<booking id>/`, `photos_added` event). A failed photo upload doesn't fail the booking; the detail page says so. Double tap: a ref guard + disabled button on the client, `clientRequestId` on the server. Errors shown in both languages from the new `errors.*` messages (area, slot taken → availability refreshed, daily limit, duplicate → link to My bookings, network). `/api/files/[id]` now uses `canReadFile`: booking photos for the booking's customer/mechanic + staff. The redirect goes to a **minimal** `/app/bookings/[id]` (success banner, code, status, when, address, problem, fee, photos); P2-T07 makes it the full detail page. Also fixed: `fieldset` gets `min-width: 0` in `globals.css`. Before, the scrolling date-pill row made the page 809 px wide on a 412 px phone. e2e `booking-flow.spec.ts` covers booking in < 60 s with a photo (checked in MySQL + served image), a double tap making 1 booking, and the missing-step redirect. DB test `080-booking-photos`.

---

### [x] P2-T07 · My bookings & booking detail · `M`
**Steps:**
- `/app/bookings`: tabs Active / Past, cards (service icon, code, date/slot, status chip), cursor pagination (20).
- `/app/bookings/[id]`: `BookingTimeline`; mechanic card placeholder ("Finding the best technician…"); OTP block (hidden until `assigned` — implemented in P3-T11); summary; Help; Cancel (confirm dialog, shows the fee if any) and Reschedule (sheet) when allowed.

**Done when:**
- [x] Loading/empty/error states exist; cancel and reschedule follow the rules and update the timeline

**Depends on:** P2-T06 · **Refs:** FR-C-10–12, 16, 17

> **Done (2026-12-03):**
> - **List (`/app/bookings`):** Active / Past tabs are links (`?tab=past`) and work without JS. Cards link to the detail. 20 per page, newest first. "Older bookings" uses `?cursor=<last id>` (UUID v7 sorts by creation time) and "Back to latest" returns to page one. `listOwnBookings` now returns `{ items, nextCursor }`.
> - **Detail (`/app/bookings/[id]`):** shows the technician card (name, avatar, rating, jobs, skills), or the "Finding…" placeholder until one is assigned.
>   - Start code: shown for `assigned` / `on_the_way` / `arrived`. P3-T11 adds offline caching.
>   - Timeline: built by `lib/bookings/timeline.ts` `buildTimeline` from the public events. It lists what happened with IST times (booked, rescheduled to date · slot, reassigning, each status, cancelled), then the steps still to come in grey. Public events now carry `rescheduledTo`; all other event payloads stay internal.
>   - Also on the page: summary, photos, and a Help card linking to `/contact`.
> - **Cancel / Reschedule** (`BookingActions`, `Sheet`):
>   - Shown only when `canCancel` / `canReschedule` allow it.
>   - The cancel dialog says "free right now", or shows the late fee from `late_cancel_fee_paise` ("Cancel and pay ₹49"). It also offers an optional quick reason; `CANCEL_REASONS` keys are stored as English text.
>   - Reschedule reuses the step-3 picker, now pulled out into `DateSlotPicker`.
>   - Server actions `cancelBookingAction` / `rescheduleBookingAction` call the services and then `refresh()`. Errors are shown in both languages; `errors.INVALID_TRANSITION` and `errors.NOT_ALLOWED` were added.
> - **Loading and error states:** `loading.tsx` skeletons for the list and the detail, plus a bookings `error.tsx` (top bar and nav stay usable). An unknown or someone else's id gives a 404.
> - **Not done here:** no call button on the technician card yet (no phone in `MechanicPublic`; Phase 3). Status polling arrives with Phase 3/5.
> - **Tests:**
>   - unit: `timeline.test.ts`
>   - DB: `090-booking-lists` (tabs, cursor pages, other customer, reschedule detail, reason keys)
>   - e2e: `my-bookings.spec.ts` (empty states, list → detail, reschedule updates "when" + timeline, free cancel moves the booking to Past, on-the-way booking shows the start code / hides reschedule / charges ₹49, 404, Hindi). The shared e2e helpers moved to `tests/e2e/helpers.ts`.

---

### [x] P2-T08 · Live booking status updates (polling) · `S`
**Steps:**
- Route `GET /api/bookings/[id]/status` → `lib/data` (booking parties + admins only): returns `{status, updated_at, mechanic summary}`; tiny JSON, `Cache-Control: no-store`.
- `useBookingStatus(id)` hook: polls ~10 s while the booking is not final and the tab is visible (pauses when hidden, refetches on focus). When `updated_at` changes it calls `router.refresh()`, so the server-rendered detail re-renders; the list is dynamic, so it is fresh on the next visit. No WebSockets (ADR-030).
- *Spec change (2026-12-03):* a ~1 KB poller instead of TanStack Query. Here TanStack would only run one interval, its ~13 KB gz is more than the 10 KB growth ADR-026 allows without an ADR, and the page data is server-rendered anyway. TanStack Query comes in when a screen needs client caching or offline persistence (02-architecture §1).

**Done when:**
- [x] When an admin assigns in one browser, the customer's detail page updates within ~10 s without a refresh
- [x] `test:db`/route test: an unrelated user gets 404; polling stops on final statuses and hidden tabs

**Depends on:** P2-T07 · **Refs:** ADR-030 §6

> **Done (2026-12-03):**
> - **Route:** `GET /api/bookings/[id]/status` returns `{ status, updatedAt, mechanic: { fullName } | null }` with `Cache-Control: private, no-store`. It reads through `lib/data/bookings.ts` `getBookingStatus`: the customer, the assigned mechanic and staff get the status; everyone else gets 404, the same as a missing booking. No session gives 401.
> - **Poller:** `lib/booking/status-poller.ts` is plain TS, unit-tested with fake timers. It polls every 10 s only while the tab is visible and the booking isn't final, checks at once when the tab is shown again, and stops for good on a final status or a 401/404.
> - **Page wiring:** `useBookingStatus` wraps the poller, and `BookingStatusWatcher` on the detail page calls `router.refresh()` when `updatedAt` changes. That catches status changes, assignments and reschedules. After a refresh, polling restarts from the new snapshot.
> - **Why `updatedAt`:** it is set by Drizzle's `$onUpdate` (app-level), so every write through `lib/services` moves it. Raw SQL must set it itself, as the e2e does.
> - **Spec change:** a tiny poller instead of TanStack Query (see the step above and 02-architecture §1).
> - **Tests:**
>   - unit: `status-poller.test.ts`
>   - DB: `090` getBookingStatus (unrelated customer and mechanic → NOT_FOUND, staff and assigned mechanic → OK, a reschedule moves `updatedAt`)
>   - e2e `booking-status.spec.ts`, desktop only: an admin-style assignment shows up in place within 15 s without a reload; no polls while hidden, an immediate poll when shown, no polls after cancel; the route gives 401, 404 for another customer, and 200 with no-store.
>   - Shared e2e helpers `bookAc` and `queryDb` are in `tests/e2e/helpers.ts`.

---

### [x] P2-T09 · Admin shell, dashboard & audit log · `M`
**Steps:**
- Migration `admin_audit_log`. Create the admin user via seed (test number) — admins are never self-assigned.
- `/admin` dashboard: KPI tiles (today: total, pending, in progress, completed, cancelled; revenue placeholder), list of pending bookings older than 10 min, recent `booking_events`.

**Done when:**
- [x] Only role `admin` can open `/admin`; KPI counts match the DB

**Depends on:** P2-T02, P1-T05 · **Refs:** FR-D-01, FR-D-12

> **Done (2026-12-03):**
> - **Audit log:**
>   - Migration `0006_admin_audit_log`, written by `lib/services/audit.ts` `writeAudit` in the same transaction as the change.
>   - Now used by staff `cancelBooking`, `setSetting` and `createCategory` / `updateCategory` (the last three now run in a transaction).
>   - Actions are listed in 03-data-model §3.
> - **Admin user:** `pnpm db:seed --admin 98765xxxxx [--name "…"]` (`db/seed/admin.ts`).
>   - Allowed in production, and the only way to get an admin.
>   - New number → role admin. Existing customer → promoted. Technician → refused. Re-run → "exists".
>   - Consent is left empty, so the admin accepts the notice at first login.
>   - Writes `admin.grant` to the audit log.
>   - Documented in guides/07 (first deploy) and guides/01. Dev and CI keep the demo admin `9999900001`.
> - **Dashboard (`/admin`):**
>   - KPI tiles for bookings scheduled today (IST): total, pending, in progress, completed, cancelled; revenue "—" until Phase 7.
>   - "Needs attention": the count + the 20 oldest pending bookings created more than 10 min ago, with how long each has waited (min / h / d).
>   - "Recent activity": the latest 20 booking events.
>   - Data comes from `lib/data/admin-dashboard.ts`, staff only. Definitions are in 09 §4 "Dashboard v1".
> - **Shell:** the admin shell from P1 is unchanged; the layout's role gate plus `requireRole("admin")` keep others out.
> - **Tests:**
>   - DB `100-admin`: staff-only, KPI deltas on a fixed future day, the 10-minute rule, audit rows for staff vs customer cancel and settings, and the seed (create / exists / promote / refuse).
>   - e2e `admin-dashboard.spec.ts`: a customer is redirected to `/app` and a logged-out visitor to login; the tiles equal the MySQL counts (re-checked until one read lines up, since other workers book in parallel); a seeded admin logs in, gives consent and lands on `/admin`.

---

### [x] P2-T10 · Admin bookings: list, detail, assign, cancel · `M`
**Steps:**
- `/admin/bookings`: table with filters (status, city, date range, service), search by code/phone, pagination.
- `/admin/bookings/[id]`: full timeline (all events), customer, address, issue, photos (authorised file route), actions:
  - **Assign/Reassign** (picker of approved mechanics with the skill, showing the city).
  - **Unassign.**
  - **Cancel** (reason).
  - **Add note** (event).
- Services `adminAssign`, `adminUnassign` (+ audit log, same transaction). `test:db`.

**Done when:**
- [x] Admin assigns a seeded mechanic → the booking becomes `assigned` → the customer sees it live

**Depends on:** P2-T09, P2-T08 · **Refs:** FR-D-02, FR-D-03

> **Done (2026-12-03):**
> - **Services (`lib/services/admin-bookings.ts`):** each runs in one transaction with the event and the audit row.
>   - `adminAssign`: assign or reassign while `pending`/`assigned`. Locks booking, then mechanic. The mechanic must be approved. Missing skill (`MECHANIC_NO_SKILL`) or another open job in the same date + slot (`MECHANIC_BUSY`) can be overridden with a reason, which is saved in the event payload. Picking the same mechanic again changes nothing.
>   - `adminUnassign`: `assigned` → `pending` (optional reason). Cancel reuses `cancelBooking` (reason required).
>   - `addBookingNote`: internal `note` event (≤ 1000 chars). Customers never see it.
>   - Audit actions: `booking.assign` / `booking.reassign` / `booking.unassign` / `booking.note` / `booking.cancel`.
>   - Spec fixes first: 03 service rows (assign/unassign follow the state machine, override rule, `addBookingNote`); 06 §2 and §10 (`MECHANIC_NO_SKILL`).
> - **List (`/admin/bookings`):** GET filter form (status, city, service, date range), search by booking code or mobile, 25 per page, newest first, Previous/Next keep the filters. Masked phone in the table. Data: `listBookingsForAdmin`, staff only.
> - **Detail (`/admin/bookings/[id]`):** full timeline incl. internal events, with who did it and details (assigned to, override, reason, moved to, fee). Problem + photos, customer with a call link, visit, address + map link, amounts, flags. The picker (`listAssignableMechanics`) lists approved mechanics with badges for same city / no skill / busy, best match first. The page watches the status (P2-T08), so a change by someone else shows without a reload.
> - **Scope:** this is the v1 of 09 §6.1. Detail tabs, saved views and the other actions come with later tasks (see the note there).
> - **Tests:**
>   - DB `110-admin-bookings` (12): assign, reassign, overrides, busy, unassign, note, final states, list filters/search/paging, the picker.
>   - e2e `admin-bookings.spec.ts`: in two browsers, the admin finds a booking by code and assigns Mohan, and the customer's open page turns "Assigned" with the mechanic card. Then note (hidden from the customer), unassign (back to "finding"), cancel (reason required), and the audit rows are checked. Also: customers are kept out, and the status filter still applies on page 2.

---

### [x] P2-T11 · Admin: manage services · `S`
**Steps:**
- `/admin/services`: list + edit form (names hi/en, descriptions, icon, fee in ₹ converted to paise, common issues editor, **rate card editor** (rows: name en/hi, kind, min ₹, max ₹; reorder), **featured toggle + label**, active, sort order).

**Done when:**
- [x] Edits reflect in the customer app; existing bookings keep their fee snapshot

**Depends on:** P2-T09 · **Refs:** FR-D-07

> **Done (2026-12-03):**
> - **Pages:**
>   - `/admin/services`: every service, hidden ones included, in display order. Shows fee, issue/rate counts, Active/Hidden, the featured label and sort order.
>   - `/admin/services/[id]` and `/admin/services/new`: one form (`components/admin/service-form.tsx`).
>     - Names and descriptions en/hi, icon (built-in set + wrench; a media library comes later), fee in ₹.
>     - Common issues editor and rate card editor: add, remove, move up/down. Rate card rows: name en/hi, part/labour, min ₹, max ₹.
>     - Active, featured + en/hi label, sort order.
>     - The slug is set once on create and shown fixed afterwards. New services start hidden.
> - **Saving:** `saveServiceAction` (`lib/actions/admin-catalog.ts`).
>   - zod `serviceForm` works in rupees (2 decimals max, max ≥ min, a label needed when featured). `serviceFormToCategory` turns it into paise.
>   - Rate card keys: existing rows keep their key (estimates refer to them, ADR-020); new rows get one made from the English name, made unique.
>   - Field errors come back as paths and are shown next to each field. A used slug gives `SLUG_TAKEN`.
>   - After a save, `updateTag("catalog")`. Customer-app pages render per request and show the change on the next load. Prerendered website pages (service pages, home) may serve the old copy for one more visit while they rebuild.
>   - Tried and dropped: `revalidatePath("/", "layout")` made the service page fail to re-render at runtime.
> - **Writes (`lib/data/catalog.ts`):**
>   - `updateCategory` locks the row and writes only the fields that really change. The audit row keeps `{ before, after }`; saving with no change writes nothing.
>   - Fixed a bug: `categoryUpdate` (zod `.partial()`) still filled defaults, so a partial update reset `sortOrder` to 0 and `isActive`/`isFeatured` to their defaults. It is now built from the fields without defaults.
>   - Bookings keep their fee: `bookings.inspection_fee_paise` is copied at booking time (P2-T03); covered by the test below.
> - **Tests:**
>   - Unit `lib/validation/catalog.test.ts`: round trip of a seeded service, rupees → paise, key rules, form rules.
>   - DB `120-admin-catalog`: before/after audit, no-op save, `SLUG_TAKEN`/`NOT_FOUND`/`FORBIDDEN`, old booking keeps ₹199 while a new one gets ₹299, rate card keys kept.
>   - e2e `admin-services.spec.ts`: the admin edits RO (fee +₹1, featured label, a new rate card row moved to the top; max < min is refused at the field first). A new customer's `/app` then shows the label and the fee on the first load, and the service page shows them within a reload or two. The audit row and the paise values are checked, and RO is put back after the test. Also: customers are kept out, and a used web address is refused.

---

### [x] P2-T12 · Help & support + FAQ · `S`
**Steps:**
- Help sheet (from booking detail and profile): call support (`tel:`), WhatsApp (`https://wa.me/<number>?text=<booking code>`), FAQ link.
- `/faq` static page (hi/en): booking, fees, OTP, cancellation, payment, safety. (It moves to the CMS in AC-T12.)
- **Floating WhatsApp button** on public pages (FR-A-10): number + prefilled message from `app_settings` (moves to the settings registry in AC-T07). Hidden on booking/payment steps to avoid covering the CTA.

**Done when:**
- [x] The support number comes from `app_settings`; the WhatsApp message includes the booking code

**Depends on:** P2-T07 · **Refs:** FR-A-09

> **Done (2026-12-03):**
> - **Settings:**
>   - New registry keys: `support_whatsapp` (empty = use `support_phone`) and `whatsapp_greeting` `{en, hi}`.
>   - Public pages read them through `getPublicSettings()` (`lib/settings/cached.ts`, `"use cache"`, tag `settings`, profile `settings` = the catalog's timing). It also gives the late-cancel fee and warranty days, so the FAQ never repeats numbers by hand.
>   - `pnpm db:seed --set key=value` (validated against the registry) is how the owner sets the number until AC-T07. Documented in guides/07.
> - **Links:** `lib/support/links.ts` builds `tel:` and `wa.me/<digits>?text=` links (URL-encoded) and formats the number as "+91 98765 43210". With no number set, there is no call and no WhatsApp.
> - **Help sheet** (`components/support/help-sheet.tsx`):
>   - On booking detail it replaces the "Contact support" link; the profile gets a new help card.
>   - It offers call, WhatsApp and the FAQ. On a booking the WhatsApp text is "…help with my booking GC…", with the code.
>   - With no number set, it says the number is coming soon and shows only the FAQ.
>   - Links are built on the server (`lib/support/help-props.ts`); the client only opens and closes the sheet.
> - **`/faq`** (hi/en, static):
>   - 6 sections (booking, fees, start code, cancelling, payment + warranty, safety) as `<details>`, so no JS.
>   - The lowest inspection fee comes from the catalog; the late-cancel fee and warranty days come from settings.
>   - Has FAQPage JSON-LD, plus "Still need help?" call/WhatsApp buttons.
>   - Linked from a new footer "Help" column (FAQ, Contact us) and added to the sitemap.
> - **Floating WhatsApp button** (`components/support/whatsapp-fab.tsx`): a plain link, no client JS, only in the marketing layout, so it never covers the booking steps inside `/app`. Hidden while no number is set.
> - **Note:** prerendered pages (home, FAQ) may serve the old copy for one more load after a settings change, as with the catalog (P2-T11).
> - **Tests:**
>   - Unit `lib/support/links.test.ts`.
>   - DB `130-support-settings`: `--set` for a phone, JSON and bad input; the app reads the stored contact.
>   - e2e `support.spec.ts`: sets the number in MySQL, then checks the WhatsApp button link, the FAQ sections with live fee and call link (en + hi), the help sheet on a new booking (tel + WhatsApp text with the code + FAQ link), and that the profile sheet's text has no code. Settings are put back after the test. Also: the help sheet on a phone opens the FAQ.

---

### [x] P2-T13 · E2E: booking + admin assignment · `S`
**Done when:**
- [x] A Playwright test covers: customer books → admin assigns → the customer detail shows `assigned`; plus the cancellation rules

**Depends on:** P2-T10 · **Refs:** guides/06 §2 · **Milestone M1** ✅ when done

> **Done (2026-12-04):** `tests/e2e/m1-journey.spec.ts`, desktop project, two browsers.
> - **Test 1 (M1 journey):**
>   - The customer books through the whole wizard. The booking shows as Pending in My bookings and as Pending / Unassigned in the admin list.
>   - The admin assigns Mohan (giving a reason if he is busy in that slot). The customer's detail then shows Assigned, Mohan, and the start code that equals `booking_otps.otp`; Reschedule is still offered.
>   - The customer cancels for free (fee 0). The admin page follows by polling, and its timeline says "Cancelled · by <customer>".
> - **Test 2 (cancellation rules after the technician sets off):**
>   - At `arrived` the customer can cancel, with ₹49.
>   - At `inspecting` the customer has no Cancel, no Reschedule and no start code.
>   - Staff can still cancel at `inspecting` (reason required); the customer is charged ₹0 and the reason is stored.
>   - Together with `my-bookings.spec.ts` (free at `pending`, ₹49 at `on_the_way`), every row of the customer cancel rule is covered.
> - **How the steps are made:** the technician app comes in Phase 3, so the test sets `on_the_way` / `arrived` / `inspecting` straight in MySQL, with Mohan on the booking.
> - **Timeout:** each test gets 180 s. Alone each takes about 60 s, but beside another worker they went past the usual 90 s.
> - **Milestone M1 is not complete yet:** the roadmap also needs real phone-OTP login, which is P1-T02 (MSG91). Everything else for M1 is in place.

---

### [x] P2-T14 · Assisted (phone / WhatsApp) booking by admin · `M`
**Steps:**
- Migration: `booking_source` enum + `bookings.source`, `created_by`; service `adminCreateBooking` (audit-logged, 50/admin/day cap).
- Server action (admin only): find a customer by phone, or create the Better Auth user (phone marked verified, no password) + profile name + verbal-consent record, in one transaction.
- `/admin/bookings/new`: phone search → customer card (past bookings, addresses) → address (saved, or new; the map pin comes in Phase 4) → service + issue + slot → source (phone/WhatsApp/walk-in) → confirm.
- After creating: show the booking code and a "Send SMS" status (the SMS itself comes in P6-T10).

**Done when:**
- [x] Ops can create a booking for a new phone number in < 2 min; the customer can later log in with that phone and see it; `test:db` for the service
- [x] Bookings list shows a source filter/column

**Depends on:** P2-T10 · **Refs:** FR-D-13, ADR-019, 06-module-booking §11

> **Done (2026-12-04):** details in 06 §11 "As built".
> - **Migration `0007_verbal_consent`:** `profiles.verbal_consent_at` and `verbal_consent_by`. `bookings.source` and `created_by` already existed.
> - **Service:** `adminCreateBooking` (`lib/services/assisted-booking.ts`). The app's booking insert was moved into the shared `insertBookingTx`, so both paths apply the same rules.
> - **Actions:** `lookupCallerAction` and `createAssistedBookingAction` (`lib/actions/admin-bookings.ts`).
> - **Page:** `/admin/bookings/new`, reached from a "New booking" button on the bookings list. The list also gained a Source filter.
> - **New error codes:** `NAME_REQUIRED`, `CONSENT_REQUIRED`, `NOT_A_CUSTOMER`, `ASSISTED_LIMIT_REACHED`.
> - **Tests:**
>   - `tests/db/140-assisted-booking.test.ts` (11 tests): phone normalising; new customer, user and consent records; reuse of a saved address; an app customer's name and consent kept; the 5-a-day limit skipped; another customer's address refused; a half-made account completed; technician/staff refused; idempotency; staff only; the 50-a-day cap; the source filter.
>   - `tests/e2e/admin-assisted-booking.spec.ts`: the admin books for a new WhatsApp caller (the test checks it takes under 2 minutes), then finds the booking with the source filter. The same number then shows as an existing customer. The customer logs in with OTP, sees the name prefilled, accepts the privacy notice, and finds the booking in My bookings.
> - **Not in this task:** the SMS (P6-T10) and the map pin for new addresses (Phase 4).

---

### [x] P2-T15 · Booking funnel events · `S`
**Steps:**
- Instrument `service_viewed`, `booking_step_viewed` (1–3), `booking_confirmed`, `booking_abandoned` (on leaving the wizard without confirming; best effort) with props `{service, step, city, locale, source}`.

**Done when:**
- [x] One test booking run produces the expected event sequence in `analytics_events`

**Depends on:** P0-T12, P2-T06 · **Refs:** ADR-018, FR-D-15

> **Done (2026-12-04):** event table and props are in 03-data-model `analytics_events` → "Booking funnel".
> - **Client helpers:** `lib/analytics/funnel.ts` (the events and the open-funnel state in `sessionStorage`) and `lib/analytics/source.ts` (the entry source).
> - **Where events are sent:**
>   - `ServiceViewed` is on the public service page.
>   - `StepViewed` is on steps 1–2. Step 3's is inside `SlotStep`, so it knows the address city.
>   - `booking_confirmed` is sent from `SlotStep`.
>   - The new wizard layout `app/[locale]/app/book/[service]/layout.tsx` holds `WizardExitTracker`. It sends `booking_abandoned` when the wizard unmounts, or on `pagehide`. The unmount check waits a tick, so React's dev double effects don't count.
> - **Tests:**
>   - `tests/e2e/booking-funnel.spec.ts` arrives with `?utm_source=whatsapp`, signs up, opens the service page and books. It checks the stored sequence service_viewed → step 1 → 2 → 3 → booking_confirmed and the props (`source: whatsapp`, city at step 3, `user_id` on confirm). It then starts again, goes to step 2, back to 1, and leaves: that is `booking_abandoned {step: 1, outcome: "left"}`.
>   - Unit tests: `lib/analytics/funnel.test.ts` (source rules, event order, every payload passes the allow-list) and `components/booking/step-viewed.test.tsx` (`closed` on pagehide, once; `left` on unmount; a quick remount sends nothing).
> - **Why `closed` is not in the e2e:** headless Chromium did not deliver beacons sent from `pagehide` reliably in local runs (sometimes yes, sometimes no). That matches "best effort" in the task.
> - **Admin funnel report:** still Phase 8 (ADR-018).
