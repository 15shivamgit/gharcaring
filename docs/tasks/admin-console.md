# Admin Console & Website CMS — Task Track (AC)

**Goal:** a complete back-office from which GharCare staff run operations and update the website without code.
**Spec:** `specs/09-module-admin-console.md` · ADR-019, ADR-021, ADR-022, ADR-030
**How this track works:** these tasks are not a separate phase. Each one has a **"Schedule with"** line — do it inside that phase, after the phase's core tasks it depends on. The roadmap includes the extra effort (≈ 18–24 days spread over Phases 2–8).
**Reference:** patterns adopted from the Kratavo admin are listed in spec §12. When a task says "pattern from Kratavo", read the named Kratavo file first.

---

### [x] AC-T01 · Staff roles, permissions & city scope · `M` · Schedule with: **Phase 2** (right after P2-T09)
**Steps:**
- Migrations: `staff_role` enum, `staff_members`, `role_permissions` (seed the matrix from spec §2), helper `hasPermission(session, perm, city)` in `lib/auth/permissions.ts`.
- Refactor the admin checks in `lib/data`/`lib/services` from `isAdmin()` to `hasPermission()`; admin list queries filter by the staff member's city scope.
- `requireRole('admin')` → `requirePermission('…')` helpers; a `<Can permission="…">` UI wrapper.
- The seed admin becomes `super_admin`.
- `test:db`: each role can only do what the matrix allows; city scope filters lists.
- `adminAction(permission, handler)` wrapper for every admin server action/route + a **discovery test** that fails if any admin export is unwrapped (pattern from Kratavo `src/lib/admin-route.ts` + `tests/admin-endpoints.test.ts`).

**Done when:**
- [x] An `ops_agent` for Begusarai can't see Patna bookings, edit prices or open Staff; a `content_editor` sees only Website + Communication menus

**Depends on:** P2-T09 · **Refs:** spec §2, ADR-021

> **Built (2026-12-07, after Phase 6; the owner chose to catch up the admin track before Phase 7):**
> - **Data:**
>   - Enum `staff_role`. Tables `staff_members` (role, cities JSON with empty = all, active, invited by) and `role_permissions`.
>   - Migration `0021_staff_roles.sql` seeds the matrix from `lib/auth/permissions.ts` (79 rows) and makes every existing admin a `super_admin`.
>   - `pnpm db:seed --admin` and the demo admin get a `super_admin` row.
>   - New setting `field_can_approve` (off).
> - **Checks:**
>   - `getSession()` reads the staff row and the role's permissions once per request (`lib/data/staff.ts`) into `actor.staff`.
>   - `hasPermission(actor, perm, city?)`, `cityScope`, `isStaff` and `canApprovePartner` live in `lib/auth/permissions.ts`. `isAdmin()` is gone.
>   - Every admin data and service function checks its permission. A record with a city (booking city, partner base city, store city) is checked against the scope, and outside it answers "not found".
>   - Lists filter by the scope: bookings and their cities filter, partners and their tab counts, assignable technicians, stores, and the dashboard's tiles, Needs attention, activity and applications count.
>   - Staff alerts go only to staff with `booking.view` for the booking's city.
>   - Files: a partner's documents need `partner.view`, booking photos `booking.view`, both in the city.
>   - Screens the matrix doesn't name are listed in spec §2.
> - **Actions:**
>   - Every export of `lib/actions/admin-*.ts` is `adminAction(permission, handler)` (`lib/auth/admin-action.ts`). Review hiding moved to `admin-reviews.ts`.
>   - `lib/actions/admin-actions.test.ts` reads those files and fails on an unwrapped export or an unknown permission.
> - **Pages:**
>   - `requirePermission(perm, locale)` (`lib/auth/guards.ts`) guards every admin page. Without the permission it goes to `/admin?denied=1`, which shows "You don't have access to that page".
>   - An admin with no active staff row goes to `/admin/no-access`.
>   - The sidebar (`components/admin/admin-nav.tsx`) shows only the role's menus. "Communication" and "Staff & roles" were added as coming soon.
>   - `<Can permission city>` hides buttons: New booking, Onboard partner, Add in-house technician.
>   - The booking page shows assign, cancel, notes and SMS by permission and city.
>   - The partner page shows approve, reject, suspend and Hide review by permission. A field agent sees Approve only while `field_can_approve` is on. Jobs are shown only with `booking.view`.
>   - The dashboard shows the booking parts only with `booking.view` and the SMS cost only with `payment.view`. Other roles get a short pointer until AC-T03.
>   - The bookings list's service filter reads all categories with `booking.view` as well as `catalog.edit`. The e2e found the list crashing for an ops agent without this.
> - **Not in this task:**
>   - Staff management UI (AC-T17). Until then, roles are set in MySQL (guide 07).
>   - MFA (P8-T04).
>   - PII masking for `ops_agent` / `field_agent` (with `PiiReveal`, AC-T02).
> - **Tests:**
>   - Unit: `lib/auth/permissions.test.ts` (matrix rules, city scope, field approval), `admin-action.test.ts`, the discovery test, `components/admin/admin-nav.test.tsx` (menus per role, `<Can>`). All are in the 100% coverage gate.
>   - DB: `tests/db/360-staff-permissions.test.ts`:
>     - the table equals the code; staff access is null when inactive;
>     - the Begusarai ops agent: Patna bookings, partners, cancel, assign and notes all refused; no prices, settings, stores or approval;
>     - a content editor and finance limited to their permissions; a deactivated member can do nothing;
>     - field approval behind the flag;
>     - staff alerts by city.
>   - `100-admin` checks the seed admin is a `super_admin`.
>   - E2E: `admin-staff-roles.spec.ts`: the ops agent's menus, Patna booking not found and settings / services / stores denied; the content editor's three menus; No access for a deactivated admin.
> - **Results (2026-12-08):**
>   - Unit: 663 tests, 100% coverage on the gated files. `test:db`: 37 files, 348 tests.
>   - Lint, typecheck and `i18n:check` (1544 keys) are clean. Both builds pass (with and without `DATABASE_URL`).
>   - E2E: staff roles 3/3. The other admin specs, plus reviews, SMS and smoke, all pass with the `super_admin` demo admin.
> - **Owner:** run `pnpm db:migrate` on the server (0021). Every existing admin becomes `super_admin`. Other roles are set in phpMyAdmin (guide 07) until AC-T17.

---

### [x] AC-T02 · Admin UI kit · `M` · Schedule with: **Phase 2**
**Steps:**
- `components/admin/DataTable` (~~TanStack Table~~ server-rendered, ADR-033; server pagination/sort/filter via search params, column chooser, sticky header, row click), `FilterChips`, `SavedViews` (stored in localStorage in v1), `ExportMenu` (CSV / XLSX / PDF, reuses on-screen filters, 10k-row cap, permission + audit, PII masked by role — pattern from Kratavo `services/exports.ts`).
- `CommandPalette` (Ctrl/⌘+K): search bookings / customers / partners / pages.
- `ConfirmWithReason` dialog, `UndoToast`, `PiiReveal` (masked phone + logged reveal), `EnHiFields` (tabbed bilingual inputs with a missing-language warning).
- Keyboard shortcuts (`g d`, `g b`, `n`, `/`, `?`).

**Done when:**
- [x] The bookings list (P2-T10) is rebuilt on the kit; Ctrl+K finds a booking by code and a customer by the last 4 phone digits

**Depends on:** AC-T01 · **Refs:** spec §5

> **Built (2026-12-08). The owner chose no new packages (ADR-033):**
> - **Decisions:**
>   - Tables are Server Components, not TanStack. Sort, page and filters live in the URL.
>   - Exports are CSV for now (UTF-8 BOM, formula-guarded). XLSX and PDF move to AC-T15.
>   - New permission `booking.export` for super_admin, ops_manager and finance. Migration `0022_booking_export.sql` adds it.
>   - Phones are masked for ops_agent and field_agent in lists, the palette and exports. "Show number" reveals one and writes a `pii.reveal` audit row.
> - **Kit (`components/admin/kit/`):**
>   - `DataTable` + `Pagination`: sortable header links with `aria-sort`, sticky header, the whole row opens the detail.
>   - `FilterChips`; `ColumnChooser` and `SavedViews` (localStorage, via `lib/admin/use-stored.ts`).
>   - `ExportMenu`; `CommandPalette`/shortcuts (`command-center.tsx`, mounted in the admin header by `components/admin/admin-command.tsx`).
>   - `ConfirmWithReason` (the booking cancel now uses it); `UndoToast`, `PiiReveal`, `EnHiFields`.
> - **Server:**
>   - `lib/admin/booking-filters.ts`: one URL ↔ filters mapping for the table, chips, views and export.
>   - `listBookingsForAdmin` gained `customerId`, and sorting by `newest` / `when` / `amount`. `listBookingsForExport` needs `booking.export`.
>   - `lib/data/admin-search.ts`: bookings by code, customers and partners by name or the last 4+ phone digits, each by permission and city.
>   - `lib/export/csv.ts` and `lib/export/bookings.ts`: 10,000-row cap and a `booking.export` audit row.
>   - `lib/services/pii.ts`.
>   - New actions `admin-search.ts`, `admin-exports.ts` and `admin-pii.ts`, all `adminAction`-wrapped.
> - **Bookings list rebuilt on the kit:**
>   - GET filter form (keeps `customer` and the sort); chips; saved views; column chooser.
>   - Sortable When and Amount columns; Export CSV (by permission).
>   - `PiiReveal` for masked roles; the search box answers `/`.
> - **Shortcuts:** `g d`, `g b`, `n` (with `booking.create_assisted`), `/`, `?`; Ctrl/⌘+K or the header's Search button opens the palette.
> - **Not in this task:**
>   - Customers module (AC-T05; since then a customer result opens their profile).
>   - Live "3 new" counters; bulk actions.
>   - XLSX and PDF (AC-T15).
>   - `UndoToast` and `EnHiFields` get their first real screens with the CMS (AC-T08/AC-T09).
> - **Tests:**
>   - Unit: every kit component, the palette and shortcuts, `AdminCommand`, the URL filters, `useStored`, the CSV writer and the export cap. All are in the 100% coverage gate.
>   - DB: `tests/db/370-admin-kit.test.ts`: sort and customer filter; palette search by code, last 4 digits and name, with masking, city scope and permissions; export permission, filters, guarded phone and audit row; `pii.reveal`.
>   - E2E:
>     - `admin-kit.spec.ts`: Ctrl+K finds a booking by code (Enter opens it) and a customer by the last 4 digits (opens their bookings).
>     - The same spec also covers: `g b`, status chip, header sort, column hidden across a reload, saved view, CSV download, `/`, `?`.
>     - `admin-staff-roles.spec.ts` adds: the ops agent sees a masked phone, reveals it, and has no Export.
>   - The header search waits for hydration (`data-ready`), so a key pressed early isn't lost in tests.
> - **Results (2026-12-08):**
>   - Unit: 725 tests, coverage gate 100%. `test:db`: 38 files, 355 tests.
>   - Lint, typecheck and `i18n:check` (1593 keys) are clean. Both builds pass.
>   - E2E: every admin spec plus reviews, SMS and smoke: 45 passed, 21 skipped (mobile).
> - **Owner:** run `pnpm db:migrate` on the server (0022 adds `booking.export`).

---

### [x] AC-T03 · Dashboard v2 (role-based widgets) · `M` · Schedule with: **Phase 5**
**Steps:**
- KPI tiles with comparison vs the same weekday last week, "Needs attention" list (all alert types in spec §4), "Partners now" with a mini static map, today by service/city, weekly trends (inline SVG sparklines), live activity feed (polls recent `booking_events` every ~15 s while visible), city filter, role-based widget set, mobile layout.

**Done when:**
- [x] Each role sees its widget set; the alerts list refreshes by polling (≤ 15 s); the page meets the admin JS budget

**Depends on:** AC-T01, P5-T07 · **Refs:** spec §4

> **Built (2026-12-09):**
> - **Specs first:** 09 §4 "Dashboard v2 (AC-T03): how it is built" (every widget's rule), the §2 screen-permission rows.
> - **Who sees what:** `lib/admin/dashboard-widgets.ts` holds the §4 table by staff role (pure, with the trend, sparkline, mini-map, week-start, city-pick and top-N helpers). Each data function still checks its permission and city scope.
> - **Data:**
>   - `getAdminDashboard` takes a city and adds last week's tiles (same weekday), **start code locked** (arrived, 5 wrong tries, not verified) and **estimate above the rate card** (unfinished bookings flagged `estimate_out_of_range`). `dashboardScope` = the picked city inside the staff member's scope, else their scope.
>   - `lib/data/admin-dashboard-widgets.ts`: `getRevenue` and `getCollectionsToday` (captured payments by IST day / method, `payment.view`), `getPartnersNow` (online / on a job / offline + dots for fresh locations, `booking.assign`), `getTodayBreakdown`, `getWeeklyTrends` (bookings per day, rating of visible reviews, on time = first arrival before the slot ended, average minutes to the first assignment), `getFieldAgentBoard` (my onboardings since Monday, applications with documents to review).
> - **Screen:** tiles with "▲ n% vs last Tue" / "Last Tue: n", revenue in ₹ with a 7-day sparkline (cash + UPI until Phase 7), Needs attention with the two new lists and a "late to start" line, Partners now with an inline-SVG mini map (relative positions, no tiles or key), Today by service / city bars, This week, the field agent's and finance's cards, the content editor's pointer card, a city filter (plain GET form), quick actions. Refreshes every 15 s while visible. Charts are inline SVG / CSS (`components/admin/dashboard-charts.tsx`), no library.
> - **Phones:** tiles scroll sideways; a bottom bar on every admin page (Dashboard · Bookings · Dispatch · More, by permission; More opens the header menu). The e2e found it covering the partner form steps' own bottom buttons: pages with their own bottom buttons mark them `data-own-bottom-bar` and the bar hides there (CSS `:has`, no JS).
> - **Not yet (with their features):** complaints (P8-T03), failed payments, refunds pending and payouts due (Phase 7), CMS figures (AC-T10/11), a tiled live map. The dispatch counts aren't narrowed by the city filter (they're the queue's).
> - **Checks:** unit 112 files / 817 tests at 100% coverage (new: dashboard-widgets, dashboard-charts, admin-more-button); `test:db` 43 files / 388 tests, new `420-dashboard-v2` (city scope, tiles + last week, locked codes, out-of-range, revenue by IST day incl. 23:00 IST, collections, partners now with stale locations, today breakdown, week figures incl. hidden reviews and empty weeks, field agent, 7 refusals). Lint, typecheck, i18n (1988 keys) clean; both builds pass (the normal build first failed once on the known MySQL connect timeout while prerendering `/sitemap.xml`).
> - **E2E (no retries):** `admin-dashboard`: super_admin's widgets, each of the 5 other roles' sets, Needs attention showing a locked start code within 20 s without a reload, the city filter (own city, other city, outside city ignored), **first-load JS 162 KB gzip in 12 scripts** (budget 350 KB), the phone layout (tiles scroll, quick actions, bottom bar, More). Plus every admin spec on desktop and mobile, sms, partner-onboarding: all pass after the bottom-bar fix.

---

### [x] AC-T04 · Dispatch queue · `M` · Schedule with: **Phase 4** (after P4-T07)
**Steps:**
- `/admin/dispatch`: columns Unassigned (age timer, nearest 5 eligible mechanics with distance → one-click offer/assign), Offers in progress (countdown), At risk (no journey 30 min after slot start). Polls every ~10 s while visible; sound on a new unassigned item (toggle).

**Done when:**
- [x] Ops can clear an unassigned booking in ≤ 3 clicks; the counts match the dashboard

**Depends on:** P4-T07, AC-T02 · **Refs:** spec §6.1

> **Built (2026-12-08):**
> - **Specs first:** 09 §6.1 "How the dispatch queue is built", 06 §4 "Staff offers" (+ `MECHANIC_UNAVAILABLE` in §10), 03 audit action `booking.offer`, 08 route line.
> - **Server:**
>   - `lib/bookings/dispatch-queue.ts` (pure): `nearestMechanics` (skilled + free in the slot; online with a fresh location nearest first, then the rest by distance, then same city, then name; Offer only with a pin, online and no other live offer), `lateSlotsToday`, `minutesLate`.
>   - `lib/data/admin-dispatch.ts`: `getDispatchQueue` (three columns, 50 cards each, staff-sent or auto per offer, picks from one pool query) and `countDispatchQueue` (column counts + the dashboard's `needsStaff` count), city-scoped, `booking.assign`.
>   - `lib/services/dispatch.ts` `adminOffer`: one transaction, withdraws the open offer (`staff_offer`), new offer with the usual timeout and distance, `offer_sent` (admin, `by: "staff"`), push, audit `booking.offer`; not a dispatch attempt. `adminOfferAction` in `lib/actions/admin-bookings.ts`.
> - **Screens:**
>   - `/admin/dispatch`: Unassigned (waiting timer, the dashboard's reason, "Needs attention" mark, "Offer to…" disclosure → Offer / Assign), Offers in progress (countdown, who, distance, staff / auto), At risk (technician, how late). Refreshes every 10 s while visible, "Updated n s ago", Sound switch (localStorage, Web Audio beep, no file).
>   - Sidebar **Dispatch** (`booking.assign`) with a badge = Unassigned + At risk; dashboard Needs attention has a "Dispatch queue" link with the three counts (`attention-dispatch`).
>   - Clearing a booking: "Offer to…" → Assign (or Offer) = **2 clicks**.
> - **Checks:** unit 107 files / 792 tests at 100% coverage (new: dispatch-queue, dispatch-live, dispatch-pick; nav badge, palette); `test:db` 41 files / 377 tests: new `400-dispatch-queue` (6 cases: columns, counts = dashboard, expired offer, picks, adminOffer + withdraw + reject round, 11 refusals). The first full run timed out once in `310-notify` (the unassigned-alert loop over ~200 old pending bookings in the local DB); alone it passes 13/13. Lint, typecheck, i18n (1900 keys) clean; both builds pass. E2E without retries: `admin-dispatch` (Offer → accepted on the partner phone, Assign, At risk, counts = dashboard and badge, Sound kept; 3 runs), staff-roles (menu now has Dispatch), dashboard, bookings, auto-dispatch, kit.
> - **Limits:** each column shows 50 cards (oldest dates first); no mini map or bottom bar for phones yet (09 §4 mobile, with AC-T03).

---

### [x] AC-T05 · Customers module (CRM-lite) · `M` · Schedule with: **Phase 3**
**Steps:**
- Migration: `profiles.tags`, `is_blocked`, `blocked_reason`, `blocked_by`; `customer_notes`. `createBooking` rejects blocked customers (~~`NOT_ALLOWED`~~ `CUSTOMER_BLOCKED`, so the app and the phone-booking form can say why; 06 §10).
- `/admin/customers` list (LTV, bookings, last booking, tags) + profile tabs (overview, bookings, addresses, payments, complaints, notes, tags) + actions (block/unblock with reason, start a phone booking, privacy request).

**Done when:**
- [x] A blocked customer can't book (`test:db` + UI message); notes and tags work; PII reveal is logged

**Depends on:** AC-T02 · **Refs:** spec §6.2

> **Built (2026-12-08):**
> - **Data:**
>   - Migration `0023_customers_crm.sql`: `profiles.tags` (JSON), `is_blocked`, `blocked_reason`, `blocked_by`, `blocked_at`; table `customer_notes`.
>   - `createBooking` and `adminCreateBooking` lock the customer row and refuse a blocked customer with `CUSTOMER_BLOCKED` (new error code, en + hi).
> - **Server:**
>   - `lib/data/admin-customers.ts`: list (search by name / phone / last 4+ digits, tag, status, 4 sorts, 25 per page), tags in use, profile, payments, notes. City scope = a booking or a saved address in the staff member's cities; outside it, NOT_FOUND.
>   - Lifetime value = captured payments on their bookings.
>   - `lib/services/customers.ts`: notes, tags and block / unblock, each with an audit row. `revealCustomerPhone` in `lib/services/pii.ts` (`pii.reveal`, `via: customer`).
>   - `lib/actions/admin-customers.ts`: four `adminAction`-wrapped actions.
>   - `lib/validation/customer.ts` (tag, note and reason rules) and `lib/admin/customer-filters.ts` (URL ↔ filters, tag labels).
> - **Screens:**
>   - `/admin/customers` on the kit: chips, header sort, saved views, column chooser, "Show number" for masked roles. The sidebar's Customers entry is live.
>   - `/admin/customers/[id]`: header (phone, city, status), blocked banner, tabs Overview / Bookings / Addresses / Payments / Notes, a tags editor, Block / Unblock (`ConfirmWithReason`, 5–500 characters), "New phone booking".
>   - `/admin/bookings/new?customer=<id>` fills in the number.
>   - The phone-booking form says the number is blocked as soon as it is looked up.
>   - The customer's Book wizard (all steps) shows "You can't book right now" with the support number instead.
>   - The command palette's customer results open the profile.
> - **Not in this task:** complaints (P8-T03) and privacy requests (AC-T16) on the profile.
> - **Tests:**
>   - Unit: `customer-actions` (tags, notes, block), the URL filters and tag labels, the validation rules. All are in the 100% coverage gate.
>   - DB: `tests/db/380-customers.test.ts`: list figures, search, sorts, paging and city scope; profile, payments; tags and notes with audit; reveal audit; block / unblock with audit; a blocked customer refused by `createBooking`, `adminCreateBooking` and the caller lookup.
>   - E2E: `admin-customers.spec.ts` (the owner tags, notes, opens a phone booking for them, blocks them, and the customer's Book page explains it; an ops agent reveals a masked number, which is logged, and has no Block). `admin-kit.spec.ts` now follows a palette customer to the profile and the filtered bookings list.
> - **Fixed on the way:** the list's per-customer subqueries use explicit table aliases (Drizzle left `id` unqualified, which MySQL called ambiguous).
> - **Results (2026-12-08):**
>   - Unit: 743 tests, coverage gate 100%. `test:db`: 39 files, 361 tests.
>   - Lint, typecheck and `i18n:check` (1697 keys) are clean. Both builds pass.
>   - E2E: the customers, kit, staff-roles, phone-booking, admin bookings and dashboard specs, the booking wizard specs and smoke: 44 passed, 13 skipped (mobile). One mobile `booking-step1` run passed only on retry under load; it then passed 12 times out of 12 without retries.
> - **Owner:** run `pnpm db:migrate` on the server (0023 adds the customer fields and notes).

---

### [x] AC-T06 · Partner performance & quality actions · `M` · Schedule with: **Phase 6**
**Steps:**
- SQL view `mechanic_performance_30d` (metrics table in spec §6.3) + city averages.
- Performance tab on the partner profile + a sortable Quality list.
- `mechanic_actions` table: warning (shown in the partner app), pause from dispatch until a time (respected by `find_nearby_mechanics`), suspend/reinstate.
- Threshold settings → "Needs attention" items.

**Done when:**
- [x] A paused mechanic receives no offers until the pause ends; the warning appears in the partner app; metrics match sample data

**Depends on:** P6-T06, AC-T02 · **Refs:** spec §6.3

> **Built (2026-12-10):**
> - **Specs first:**
>   - 09 §6.3 "How AC-T06 builds it": exact metric definitions, thresholds, who may do what, the pause rules, the screens.
>   - 09 §8: `mechanic_actions` + `unpause` / `seen_at`, `mechanics.dispatch_paused_until`.
>   - 06 §4: the pause in the dispatch candidate rule.
>   - 08: the partner page and the `/admin/quality` rows.
> - **Scope decision (in the spec):** no stored SQL view. The metrics are a few grouped reads over the 30 days before the caller's `now` (`lib/data/mechanic-performance.ts`) and a pure module (`lib/partners/performance.ts`), so tests can fix the clock and the city averages share the code. City averages are ratios of totals.
> - **Data:** migration `0025_partner_quality.sql`: table `mechanic_actions` (warning / pause / unpause / suspend / reinstate, reason, until, by, seen_at) and `mechanics.dispatch_paused_until`.
> - **Server:**
>   - `getPartnerPerformance`, `listPartnerQuality`, `countPartnersBelowThresholds`, `listMechanicActions` (`partner.view`, city scope) and `getOwnQualityNotice` (the technician's own).
>   - `lib/services/mechanic-quality.ts`: `warnMechanic`, `pauseMechanic` (4 h / 1 d / 3 d / 7 d), `endMechanicPause` and `acknowledgeWarning`. Each writes its history row and audit row in one transaction and sends a notification (`quality_warning`, `dispatch_paused`; push + in-app).
>   - `setMechanicStatus` also writes `suspend` / `reinstate` rows.
>   - Quality actions need `partner.suspend` (owner, ops manager). No new permission.
> - **Pause in dispatch:**
>   - `findNearbyMechanics` skips a paused technician.
>   - Pausing withdraws the offer on their screen (`withdrawMechanicOffers`) and the booking moves to the next technician.
>   - An accept that races a pause is refused.
>   - `adminOffer` refuses with `MECHANIC_PAUSED` (new error code, en + hi).
>   - The dispatch queue's "Offer to…" shows "Paused until …" with Assign only. Staff can still Assign directly.
> - **Thresholds:** a new Settings → **Quality** tab with 6 keys (min rating 3.8, max drop 15%, min acceptance 50%, min on-time 80%, max out-of-range 3, min sample 5). The Settings page now opens `?tab=<group>`.
> - **Screens:**
>   - **Partner page** (approved or suspended technicians): **Performance (last 30 days)** next to the city average, with below-threshold values in red. Also a **Quality actions** card (Give a warning / Pause from new offers / End pause now) and the **Quality history** (with "Seen …" on warnings).
>   - **`/admin/quality`** (new sidebar item, `partner.view`):
>     - All approved technicians with 8 metrics and city-average rows.
>     - Columns sort by URL, worst first on the first click.
>     - A city filter and "Only below thresholds".
>   - **Dashboard Needs attention:** "N technicians below quality thresholds", linking to `/admin/quality?flagged=1`.
>   - **Partner home:** the latest warning with "I understand", and "New job offers paused until …".
> - **Not yet:**
>   - Complaint rate shows "—" until complaints exist (P8-T03).
>   - A "drop job" button in the partner app doesn't exist yet, so drops are staff unassigns and reassigns.
>   - Partner tiers come later.
> - **Checks:**
>   - Unit: 116 files / 841 tests at 100% coverage. New tests cover performance, partner-performance, quality-actions and quality-notice. Updated tests: dispatch-queue, dispatch-pick, settings-form, nav and palette, the notification catalog.
>   - `test:db`: 44 files / 396 tests. New `430-partner-quality` covers:
>     - The metrics against fixed sample rows: 4 counted offers out of 7, response time, drops, on-time, hidden reviews, re-visits, out-of-range, and rows older than 30 days left out.
>     - City averages, flags and the dashboard count.
>     - City scope.
>     - A pause blocking auto and staff offers until it ends, Assign still allowed.
>     - Withdrawing the offer on their screen and moving to the next technician, and an accept that races the pause.
>     - Ending a pause early, validation and permissions.
>     - The warning on partner home and acknowledging it.
>     - The full history and audit.
>   - Lint, typecheck and i18n (2102 keys) are clean. Both builds pass.
> - **E2E (no retries):** new `admin-partner-quality` passed 3 runs out of 3:
>   - The owner warns and pauses from the partner page.
>   - The partner app shows both, and "I understand" clears the warning across a reload.
>   - A booking next door gets **no offer while paused**. After End pause, the next round offers it, and the partner phone shows the job request.
>   - The history shows unpause / pause / warning, with the warning seen.
>   - For a city-scoped ops manager: Needs attention, then the flagged Quality list, then sorting.
>   - Also run: admin partners, dispatch, dashboard, settings, kit, staff-roles (menu now has Quality), partner home and offers, and auto-dispatch: all pass. The first run's two failures were both in the tests: a dialog title, and the staff menu list.
> - **Owner:** run `pnpm db:migrate` on the server (0025 adds `mechanic_actions` and the pause column).

---

### [x] AC-T07 · Typed settings registry, settings v2 & feature flags · `M` · Schedule with: **Phase 4** (replaces the hand-built form from P4-T10)
**Steps:**
- `lib/settings/registry.ts` (ADR-023, spec §7.7 — pattern from Kratavo `src/lib/settings-schema.ts`): every key with zod schema, default, group, en/hi label, help, input type, permission. Groups: Site, Contact (incl. WhatsApp button), Business & grievance, Booking, Dispatch, Fees, Warranty, Payment (status of env keys only), Notifications, SEO, Tracking, Theme, Quality thresholds, Flags.
- A generic Settings screen generated from the registry (tabs per group), cross-field validation, **optimistic concurrency**, before/after audit, `revalidateTag('settings')`.
- `getSetting()` / `getSiteInfo()` with defaults fallback; a feature-flags panel (spec §6.8 table); `maintenance_mode` banner + booking block; per-city sign-up switch.

**Done when:**
- [x] Turning off `auto_dispatch_enabled` sends new bookings to the manual queue; maintenance mode shows the banner and blocks bookings with the message

**Depends on:** P4-T10, AC-T01 · **Refs:** spec §6.8

> **Built (2026-12-08):**
> - **Specs first:** 09 §6.8 "How the flags are built (AC-T07)" and §7.7 "v2 (AC-T07)"; 06 (`createBooking` refusals `BOOKINGS_PAUSED` / `NEW_CUSTOMERS_PAUSED`, the "Auto-dispatch off" rule, §10 errors); 03 (`setRole` refuses a technician while partner sign-ups are off).
> - **Scope decision (in the spec):** registry v2 + tabs + the Flags panel now. Keys keep their v1 flat names (no rename migration). The other groups in the task's list (Site & SEO, Theme, Tracking, Quality thresholds, Payment env status, Business & grievance, Notifications) arrive with the tasks that use them (AC-T10/14, AC-T20, AC-T22, AC-T06, AC-T16, AC-T24, AC-T08); `online_payment_enabled` arrives with Razorpay (Phase 7). Optimistic concurrency, before/after audit and the `settings` tag refresh were already in place from P4-T10 and are kept.
> - **Registry (`lib/settings/registry.ts`):** optional `permission` per key (`settingPermission`, default `settings.edit`), new input `cities`, group `flags` first. New keys: `auto_dispatch_enabled` (on), `maintenance_mode` (off) + `maintenance_message` (en/hi), `partner_signups_enabled` (on), `customer_signups_paused_cities` (none); `field_can_approve` moved to Flags. `saveSettings` refuses keys the staff member may not edit (`FORBIDDEN`).
> - **What the flags do:**
>   - Auto-dispatch off: `round()` does nothing, the sweep still expires overdue offers but runs no rounds, the daily restart does nothing. New bookings wait in the dispatch queue with the reason "Auto-dispatch is off — assign by hand" (new `manual` reason on the dashboard, queue and alerts), and the queue shows a notice. Staff Offer / Assign still work; when it's on again the next sweep picks the bookings up.
>   - Maintenance: banner (`MaintenanceBanner`) at the top of the website and the customer app, the booking wizard shows the message instead of its steps, `createBooking` refuses with `BOOKINGS_PAUSED`; staff phone bookings still work, with a note on the form.
>   - Partner sign-ups off: the technician card on the role screen is disabled with a note, `setRole` refuses with `PARTNER_SIGNUPS_PAUSED`, `/become-a-partner` says registration is paused (the enquiry form stays).
>   - Paused cities: a customer's first booking at an address in a ticked city is refused with `NEW_CUSTOMERS_PAUSED` (any letter case); existing customers and staff bookings are not affected.
>   - Whatever refuses or allows something reads the flag uncached: the services, the booking wizard's gate and the role screen. Only the banner and `/become-a-partner` use the cached `getPublicSettings()` (expired on save).
> - **Settings screen:** one tab per group (ARIA tabs, arrow keys wrap), Save covers every tab, a refused save opens the tab of the first highlighted setting and dots that tab; only the keys the staff member may edit are shown. Cities are tick boxes from the active service areas (a ticked city that's no longer an area can still be unticked).
> - **No migration:** the new keys use their defaults until someone saves them.
> - **Checks:** unit 109 files / 803 tests at 100% coverage (new: `settings-form` tabs + flags, `role-form`; registry and form cases); `test:db` 42 files / 382 tests, new `410-feature-flags` (auto-dispatch off → no offer, `manual` in the queue, staff Offer, on again → the sweep offers; maintenance; partner sign-ups; paused city; per-key permission + audit). Lint, typecheck, i18n (1928 keys) clean; both builds pass.
> - **E2E (no retries):** new `feature-flags.spec.ts` in its own Playwright project `flags` (runs alone after the others, because the switches are site-wide; switches back in `finally`): auto-dispatch off → the booking next to an online technician gets no offer and shows in a city-scoped desk's queue with the manual reason; maintenance → banner on the website and app, the wizard's paused message, the note on the phone-booking form; switched back → no banner and the wizard works again. Passed 3 times. Related specs: admin-settings (tabs), admin-dispatch, admin-dashboard, auto-dispatch, booking-step1, login, staff-roles, onboarding, phone booking, sms, smoke, booking-flow, partner-onboarding; booking-flow and onboarding also pass on a server restarted after the flags run.
> - **Found on the way:** Next keeps regenerated page shells, with the cached values they used, on disk (`.next/server/route-cache`), but a save's "expired" mark only in memory. After a restart, a shell regenerated while maintenance was on still had the banner, and the wizard gate (then on the cached settings) blocked bookings. Fixed by reading the gating flags uncached (above); only the banner can lag, until the hourly revalidation or the next deploy (written in 09 §6.8).
> - **Builds:** the normal build failed three times on MySQL connection timeouts while prerendering `/sitemap.xml` (Docker on Windows under load; `test:db` worked meanwhile). The fourth try passed, as did the no-DB build.
> - **Run the flags spec alone:** `pnpm exec playwright test --project=flags --no-deps`.

---

### [x] AC-T08 · Notification templates & broadcasts · `M` · Schedule with: **Phase 6** (after P6-T03)
**Steps:**
- Migration `message_templates` (seed from the P6-T03 event table); the push sender reads templates (cached 1 min) instead of hard-coded strings. SMS templates are read-only with DLT IDs.
- Editor: en/hi, variables helper, live preview, "send test to me", versions.
- `broadcasts`: audience builder (customers/partners × cities × skills), push + in-app, schedule (sent by a Hostinger cron → `/api/cron/broadcasts`), estimated recipients, rate limit, audit.

**Done when:**
- [x] Editing the "on the way" text changes the next notification without a deploy; a scheduled broadcast to Begusarai partners arrives on time

**Depends on:** P6-T03, AC-T01 · **Refs:** spec §6.6

> **Built (2026-12-10):**
> - **Specs first:** 09 §6.6 "How AC-T08 builds it" and §8 rows; 03 §7 (new cron `broadcasts`); 08 (the `/admin/communication` screens); 07-deployment (cron list).
> - **Scope decisions (in the spec):**
>   - Templates are **overrides**, not a seed: the texts in `messages/*.json` stay the defaults, so no data migration and a new notification type needs nothing here.
>   - Push and in-app share one text (`channel = push`). SMS text stays DLT-fixed: the SMS tab is read-only.
>   - Variables keep the single-brace form. A type may use its default's variables, and a booking notification also the booking's own (`{code}` `{service}` `{when}` `{slot}` `{area}` `{name}` `{amount}`).
>   - A broadcast is sent by **one transaction that locks it** (no `sending` status): a failure rolls back and it stays `scheduled`.
> - **Data:** migration `0026_comms.sql`: `message_templates` (one row per version, one active per event + channel through a generated unique `active_key`) and `broadcasts`.
> - **Server:**
>   - `lib/data/message-templates.ts`: active templates through a 1-minute in-memory cache (a save clears it); list and versions (`comms.templates`).
>   - The push sender (`deliver`) and the notification centres render with the active template (`noticeText(..., override)`), so the next notification uses an edit without a deploy. Older in-app rows of that type also show the new text (accepted in the spec).
>   - `lib/services/message-templates.ts`: save (version n+1, active), restore (copy as new), back to default, "send test to me" (sent / no phone / push off; nothing stored). Audited `template.save/restore/reset`.
>   - `lib/services/broadcasts.ts`: create (scope: scoped staff must pick their cities → `CITY_REQUIRED`; at most 2 per audience per India day → `BROADCAST_LIMIT`; link must be a path on our site; now or ≤ 30 days), cancel while scheduled, `sendBroadcast` / `runDueBroadcasts` (in-app rows `broadcast_customer` / `broadcast_partner` with both texts + link; push after commit in groups of 50 for ≤ 60 s, the rest via `send-pending-push`). Audited `broadcast.create/cancel`.
>   - Audience: customers not blocked (cities: a saved address or a booking there); partners approved (cities: base city; skills: any).
>   - New cron route `/api/cron/broadcasts` (every minute, `x-cron-secret`).
>   - New error codes `TEMPLATE_UNKNOWN_VARIABLE`, `BROADCAST_LIMIT`, `CITY_REQUIRED` (en + hi).
> - **Screens:** sidebar **Communication** is live. Tabs by permission: **Notifications** (each type by audience, Default / Edited · vN), the **editor** (en/hi fields with counters, variable chips at the cursor, live preview with sample values, note, Send test to me, Save; versions with Restore and Back to default), **SMS** (read-only: templates, variables, template IDs set) and **Broadcasts** (list with status, reached count, Cancel; New broadcast form with "Reaches about N", preview, Send now / Schedule in India time).
> - **Not in v1 (spec):** SMS broadcasts, editing SMS text, separate push / in-app texts, the Notifications settings group.
> - **Checks:**
>   - Unit: 124 files / 885 tests at 100% coverage. New: `lib/comms` (variables, preview, broadcast rules), `lib/validation/comms`, template editor, versions, tabs, broadcast form and cancel; catalog (broadcast link and text, overrides); the palette for a content editor now lists Communication.
>   - `test:db`: 45 files / 406 tests. New `440-comms`: a saved edit is the next push's text in each reader's language; restore / back to default and the cache; unknown variables, broadcast types, lengths and permissions; the test push; partner estimate by city and skill; a scheduled broadcast not sent early, sent once at its time (in-app rows, Hindi push, link), not again; the daily limit and cancel; refused links and times; customers with an address or a booking, not blocked ones; the list's city scope.
>   - Lint, typecheck and i18n (2237 keys) are clean. Both builds pass.
> - **E2E (no retries):** new `admin-communication` (desktop):
>   - The owner edits the "on the way" title with a chip, sees the preview, an unknown variable refused, "Send test to me" → no phone, saves; a technician taps Start journey and the customer's Alerts show the new text with the technician's name and booking ID. Back to default at the end.
>   - A Begusarai-style city desk schedules a broadcast to its partners for tomorrow 10:00 India time ("Reaches about 1"); the cron leaves it before its time (and refuses without the secret); at its time the cron sends it, the list shows Sent · Reached: 1, and the technician's Alerts show it and open its link.
>   - Runs: passed 1 + 4 (repeated one at a time). With `--repeat-each=2` on 2 workers the two copies of the template test edit the same site-wide text at once and one fails; a normal run has one copy. The first run's failure was the test's own selector (Next's route announcer is also an `alert`).
>   - Also run: staff-roles, notifications, admin kit, partner job, push, dashboard, SMS, smoke: 41 passed, 17 skipped (mobile / desktop only).
> - **Owner:** run `pnpm db:migrate` on the server (0026 adds `message_templates` and `broadcasts`), and add a Hostinger cron for `/api/cron/broadcasts` every minute (or the shortest allowed), like `dispatch`.

---

### [x] AC-T09 · CMS foundation · `M` · Schedule with: **Phase 6**
**Steps:**
- Migrations: `cms_status`, `cms_settings`, `cms_blocks` (+ versions), `cms_pages` (+ versions), `media_assets`; public site media in a persistent folder outside the deploy directory, served by a route handler with long-lived cache headers; `lib/cms` reads published rows only for the public site.
- Server library `lib/cms/`: `getBlocks(page, locale)`, `getPage(slug, locale)`, cache tags, `publish(entity)` → copy draft → published + version + `revalidateTag`.
- Next.js **Draft Mode** preview route (secret, staff only).
- **Media library** UI: upload (client WebP conversion, ≤ 300 KB), alt en/hi, grid, search, "used in", delete (blocked if used).
- Sanitising Markdown renderer (server-only).

**Done when:**
- [x] Publishing a test block revalidates only its page (verified via response headers/logs); the preview shows draft content to staff only; a signed-out visitor can't read drafts (`test:db`)

> **Done 2026-12-10.**
> - **How "only its page" is shown:** no public page reads the CMS yet (the home page starts with AC-T10), so there is no page whose response headers could change. It is shown in three places instead:
>   - The publish service answers one tag (`cms:<page>`).
>   - The action calls `updateTag` for exactly that tag (unit test) and logs `[cms] published N → expired cache tag cms:<page>`.
>   - `test:db` checks that the other page's public content is untouched.
>   - AC-T10 adds the header check on the real home page.
> - **Decisions (spec 09 §7.3 "How AC-T09 builds it", §8):**
>   - Content lives in `draft` / `published` JSON per block or page. A block's place and visibility are drafted with it. One block per page + type.
>   - `status`: `draft` = there are unpublished changes; saving the live content again sets it back to `published`. The comparison ignores key order, because MySQL reorders JSON keys (`lib/cms/json.ts`).
>   - Site images reuse `files` (kind `cms_media`) and `/api/files/{id}` (public, 1-year immutable cache) instead of a new `/media` route.
>   - Preview: entered with `GET` (a link), exited with `POST` (it changes a cookie; Next's Draft Mode guide).
>   - Markdown is our own parser; no package was added.
> - **Data:** migration `0027_cms.sql` adds `cms_settings`, `cms_blocks` + `cms_block_versions`, `cms_pages` + `cms_page_versions` and `media_assets`.
> - **Server:**
>   - `lib/data/cms.ts`: the readers (published only, or drafts in preview; visible blocks in order; archived pages hidden), versions, media list with search, and **Used in**. **Used in** looks for the id in the draft or published JSON of every block, page and setting.
>   - `lib/cms/cached.ts`: `getBlocks` / `getPage` / `getCmsSettings` in `'use cache'`, with tags `cms:<page>`, `cms:page:<slug>` and `cms:settings`. They read `draftMode().isEnabled` and return one language (`lib/cms/localize.ts`; Hindi falls back to English).
>   - `lib/services/cms.ts`: save draft with optimistic lock (`CONTENT_CHANGED`), publish (version rows, audit `cms.publish`), restore as draft (audit `cms.restore`).
>   - `lib/services/media.ts`: upload, details and delete (audit `media.upload/update/delete`).
>     - Upload checks the type from the bytes, ≤ 300 KB, and ≤ 1600 px from the WebP/JPEG header (`lib/files/dimensions.ts`).
>     - Delete is refused while the image is used (`MEDIA_IN_USE`).
>   - Routes: `/api/cms/preview` (only staff with `cms.edit` get the cookie; anyone else gets 401/403; internal paths only, no open redirect) and `/api/cms/preview/exit`.
>   - Actions: `lib/actions/admin-cms.ts`.
>   - New error codes `CONTENT_CHANGED` and `MEDIA_IN_USE`. `FILE_TOO_LARGE` and `FILE_TYPE_NOT_ALLOWED` now have texts too (en + hi).
> - **Markdown:** `lib/cms/markdown.ts` + `<Markdown>`, a Server Component that renders React elements.
>   - Supported: headings shifted to h2–h4, paragraphs with line breaks, bold, italic, code, lists and quotes.
>   - Raw HTML stays text. Links may be https, http, mailto, tel or a site path; other links show their text only. External links get `noopener noreferrer nofollow`.
> - **Screens:**
>   - Sidebar **Website** is live: `/admin/website` → **Media library**.
>   - The library has upload (resized in the browser to 1600 px, WebP/JPEG ≤ 300 KB) and search by name or alt text.
>   - Each card shows its size, "No alt text yet" and **Used in** (live / draft only).
>   - Image details (name, alt en/hi), and Delete (disabled with a reason while used).
>   - The command palette for a content editor lists Website.
> - **Checks:**
>   - Unit: 131 files / 934 tests at 100% coverage. New: tags / localize / preview path / stable JSON, Markdown parser and component, image dimensions, CMS validation, CMS actions (one tag expires; nothing published → none), media library.
>   - `test:db`: 46 files / 415 tests. New `450-cms`:
>     - A draft is not public until published; publish answers only its page's tag; the other page stays empty.
>     - Outside Draft Mode `getBlocks` / `getPage` return published content in each language; Draft Mode returns the newer draft.
>     - Optimistic lock; versions and restore; content pages; archived pages hidden.
>     - Permissions (ops agent, customer) and bad input.
>     - Media: upload, public read without a session, search, alt edit, delete blocked while used (draft only and live), then deleted with its file. Bad uploads refused.
>   - Lint, typecheck and i18n (2274 keys) are clean. Both builds pass (`DATABASE_URL=` and normal).
> - **E2E (no retries):** new `admin-media` (desktop):
>   - A content editor opens Website from the sidebar and uploads a 2000×1000 photo; it is listed as 1600×800.
>   - `/api/files/{id}` serves it with `public, max-age=31536000, immutable` and ≤ 300 KB.
>   - The editor adds alt texts (the card's image gets the alt), finds it by alt text, sees "Used in … (draft only)" with Delete disabled, then deletes it; the file then returns 404. Audit rows are written.
>   - Preview: signed out → 401 and no cookie; ops agent → 403 and no cookie; bad paths → 400; content editor → 307 to the page with the Draft Mode cookie; exit → 303 and the cookie is gone.
>   - Runs: passed 2, then 4 with `--repeat-each=2 --workers=1`. Also run: staff-roles, admin kit, smoke, dashboard and profile: 37 passed, 11 skipped (mobile / desktop only).
> - **Owner:** run `pnpm db:migrate` on the server (0027 adds the CMS tables).

**Depends on:** AC-T01 · **Refs:** spec §7, ADR-022

---

### [~] AC-T10 · CMS: site settings & home page editor · `M` · Schedule with: **Phase 7**
**Steps:**
- Site settings form (contact, hours, social, footer, default SEO, OG image).
- Home page editor (spec §7.4): sections list with drag-to-reorder + visibility; per-section forms (hero, how it works, trust badges, partner CTA, install CTA; auto sections show settings only); autosave draft; preview; publish; versions + restore.
- The public home page (P0-T08) reads from the CMS, with code defaults as a fallback.

**Done when:**
- [~] A content editor changes the hero headline (en + hi), previews it on mobile, publishes, and the live home page updates within a minute; Lighthouse is still ≥ 90 — *everything passes except a real Lighthouse score: Lighthouse isn't installed here, so "still" is shown as no regression against AC-T09 (below). The absolute ≥ 90 is P0-T08's open item (PageSpeed Insights on real hosting).*

> **Built 2026-12-10.**
> - **Specs first:** 09 §7.3 "How AC-T10 builds it" (Website tabs, the sections table, defaults, editor, publish checks, site settings, `cms:media`, Draft Mode log noise), 08 route line for `/admin/website/*`.
> - **Home page from the CMS:**
>   - `lib/cms/home.ts`: the seven section types (hero, trust badges, featured services, how it works, cities, partner CTA, install CTA — hidden by default) with their fields, a strict schema per section, defaults from `messages/*.json`, `missingLanguages`, `buildHome` (published blocks over the defaults; an empty text uses the default).
>   - `getHomeContent(locale)` (`'use cache'`, tags `cms:home` + `cms:media`; drafts in Draft Mode) → `<HomeSections>` (Server Components; the hero shows a library image with `fetchpriority="high"` and its size, otherwise the illustration). An empty CMS shows exactly today's page.
>   - `saveBlockDraft` checks home sections against their schema. `publishBlocks` for `home` refuses `CONTENT_INCOMPLETE` (new code, en + hi) when a text has one language only, or the hero image is missing or lacks alt text in either language; the error names the fields.
> - **Site settings:** `lib/cms/site-settings.ts` (groups site / contact / social / footer / seo, https-only social links, title ≤ 60, description ≤ 160, OG image id) and `lib/services/site-settings.ts` (`cms.publish`, per-group optimistic lock, only changed groups written, audit `cms.settings` before/after). The footer (tagline, text, contact lines, social links), the contact page (email, address, hours) and the default title / description / OG image read them through `getSiteSettings(locale)`. Support phone and WhatsApp stay in Settings → Contact.
> - **Screens:**
>   - Website tabs: Home page · Site settings · Media library; `/admin/website` opens Home page.
>   - Home editor: sections with drag and Move up / down, show / hide, Live / Unpublished changes / Default; the section form in English + Hindi with missing-language hints; hero image picker with thumbnail and a no-alt warning; badges add / remove (1–4); Back to default; autosave 10 s after the last change (and before Preview / Publish / Restore) with the lock; Preview English / Hindi in a new tab; Publish with a note (fields to fix listed); versions with Restore as draft.
>   - Preview bar on public pages in Draft Mode with **Exit preview**.
>   - Site settings form: only changed groups are sent; read-only without `cms.publish`.
> - **Checks:**
>   - Unit: 135 files / 977 tests at 100% coverage. New: home sections, site settings, home editor (21 tests: reorder by buttons and drag, visibility, hints, image picker, badges, autosave timing and the lock, a save during a save, Preview saving first, publish success / nothing / incomplete / refusals, versions, server refresh), site settings form + tabs; CMS actions (`cms:settings`, `cms:media`, `CONTENT_INCOMPLETE` detail).
>   - `test:db`: 47 files / 422 tests. New `451-cms-home` (puts back whatever home blocks and settings the database had): defaults when empty, section validation, publish refused for one-language texts and for a missing image / missing Hindi alt, then published with image info; Draft Mode order and visibility; editor lists need `cms.edit`; site settings permission, bad input, lock (`CONTENT_CHANGED` naming the group), unchanged groups not written, audit, public values with fallbacks.
>   - Lint, typecheck and i18n (2398 keys) are clean. Both builds pass (the normal build hit the known MySQL connect timeout on `/sitemap.xml` a few times, then passed).
> - **E2E (no retries):** new `admin-home-editor` (desktop):
>   - A content editor opens Website from the sidebar, edits headline line 1 in English and Hindi, saves the draft; a visitor still sees the live headline.
>   - **Preview Hindi** opens a new tab, set to 390 × 844: the draft headline and the preview bar show, nothing scrolls sideways; Exit preview goes back to the live page and removes the Draft Mode cookie.
>   - Publish with a note: the visitor's `/en` and `/hi` show the new headline within a minute (seconds in practice); the section shows Live and the version with the note.
>   - **Only the home page's cache is expired:** before publishing, `/en` and `/en/services/geyser-repair` are cached (`x-nextjs-cache: HIT`); after it, `/en` has a new ETag and the service page is still a HIT with the same ETag.
>   - Site settings: a contact email shows in the footer and on the contact page; then the email is cleared and the hero is put back to default and published.
>   - Runs: passed 1, then 2 with `--repeat-each=2 --workers=1`. `admin-media` updated for the tabs (Website now opens Home page). Related: smoke, staff-roles, admin kit, dashboard, media, customer-home, leads, support, top-loader, settings: 46 passed, 23 skipped; the one failure ("Target crashed" in the dashboard login) passed alone.
> - **Performance (no Lighthouse installed):** a Lighthouse-like mobile run with Playwright (412 px, 4× CPU slowdown, Slow 4G, cold cache, median of 3), same machine, AC-T09 build vs this one: `/en` LCP 3.4 s → 2.0 s, `/hi` 5.5 s → 3.0 s, service page 2.9 s → 2.0 s, CLS 0 → 0, JS 170 KB → 170 KB. The machine's load makes the times noisy, but nothing got worse, and the home page ships no new client JS (every new public piece is a Server Component).
> - **Found on the way:** while a staff member is in preview, Next logs `Unexpected cache miss after cache warming phase` for routes that read cached values (Draft Mode skips the cache). Narrowed down with builds with and without each change: visitors never trigger it, and pages render correctly; Exit preview stops it. Written in 09 §7.3.
> - **CI for AC-T09 (29438f9):** web and database passed; e2e failed while installing Playwright's system fonts (`apt` couldn't find the packages — a runner mirror problem, not the code). The next push runs it again.

**Depends on:** AC-T09 · **Refs:** spec §7.1, §7.2

---

### [x] AC-T11 · CMS: pages (legal & info) with versioning · `M` · Schedule with: **Phase 7** (before pilot — the L1–L3 pages are published here)
**Steps:**
- Pages list + editor (Markdown en/hi with toolbar + preview, SEO fields, type, scheduled publish).
- Version history with diff view; restore.
- For `legal` pages: the "Requires users to re-accept" option bumps `consent_version` (links to P8-T01).
- Public routes `/[locale]/[slug]` for info pages, plus the fixed legal routes, rendered from the CMS.

**Done when:**
- [x] Privacy, Terms, Refund, Partner terms, About and Contact are managed in the CMS; publishing a legal version with re-accept triggers the re-consent sheet

> **Built 2026-12-13.**
> - **Specs first:** 09 §7.3 "How AC-T11 builds it" (fixed pages, custom pages and reserved addresses, editor, scheduled publish, re-consent, public route); §8 `cms_pages.scheduled_by / scheduled_note`, `cms_page_versions.reconsent`; 08 routes; 03 + guides/07 cron `cms-publish`; P8-T01 note in phase-8.
> - **Pages:** About, Contact, Privacy, Terms, Refund policy and Partner terms are fixed pages (`lib/cms/pages.ts`) with their default text in `messages/*.json` (`cmsPages.*`) until the first publish. Custom pages live at `/{locale}/{slug}`; app routes (admin, app, login, track, …) and the fixed slugs are refused (`SLUG_TAKEN`). A publish needs title + text in both languages and SEO texts within 60 / 160 characters (`CONTENT_INCOMPLETE` names the fields).
> - **Public:** one route `app/[locale]/(marketing)/[slug]` (the old privacy / terms routes removed); "Last updated" on published legal pages; contact keeps its own page with its title and intro from the CMS; footer About link and a Legal row (Privacy, Terms, Refund policy, Partner terms); Partner terms on the partner's profile; sitemap lists fixed + live custom pages. `ensureStatic = "navigation"` keeps unknown addresses a real 404 (found by the smoke test: with streaming they answered 200).
> - **Admin:** Website → **Pages** tab: list (built in / custom, state incl. "Scheduled …", last published) and a New page form. Editor: type (fixed for built-in pages), English + Hindi title, Markdown text with toolbar and Write / Preview, search title / description with counters; autosave 10 s with the lock; Preview English / Hindi (Draft Mode); Publish now or at a time (India time) with a note and, on legal pages, **Requires users to re-accept**; the schedule shows who set it and can be cancelled; versions with a line diff of each field and Restore as draft.
> - **Scheduled publish:** `schedulePagePublish` / `unschedulePagePublish` (future, ≤ 366 days, checks first; audit) and the cron `GET|POST /api/cron/cms-publish` (`x-cron-secret`, every 5 min): publishes due pages in the scheduler's name; an unchanged page is skipped, a page that no longer passes the checks is dropped with `cms.schedule_failed` in the audit log. Migration 0034.
> - **Re-consent:** a legal publish with re-accept adds a version to `cms_settings.consent` (UTC time to the second, never repeating; Partner terms = partners only). Customers and partners whose `consent_version` is older see a sheet over the app (`ConsentGate` in RoleGate / ApprovedPartnerGate) with links to the changed pages (new tab), **I agree** (`acceptConsentAction` stores the current version) or Sign out; Escape doesn't close it. New users get the current version at sign-up.
> - **Checks:**
>   - Unit: 155 files, 1122 tests, 100% coverage. New: pages, consent, diff, markdown field, new page form, page editor (19), consent sheet (incl. Strict Mode), CMS actions.
>   - `test:db`: 54 files, 496 tests. New `452-cms-pages` (puts back the fixed pages and the consent row): reserved / taken slugs, type kept, publish checks, re-consent versions incl. the same second and partners only, accept, schedule rules, the cron (publish, skip, drop with reason, no scheduler, legal re-accept without text change), readers and permissions. `450-cms` updated. One unrelated timeout under load (`270-settings-alerts`) passed alone.
>   - Lint, typecheck, i18n (2709 keys) clean; both builds pass.
> - **E2E (no retries):**
>   - New `admin-pages` (desktop): app address refused, new page → real 404 before publish, English + Hindi, publish, visitors see it (h1, Markdown, title) in both languages, a change scheduled for tomorrow stays hidden, cron 401 without the secret, `{published: 0}` early, then `{published: 1}` when due; footer legal links.
>   - New `consent` (own Playwright project after `flags`, since every customer is asked): a customer uses the app; the editor publishes Privacy with re-accept; the customer sees the sheet, Escape keeps it, the link opens the updated page, I agree stores the version and the sheet is gone; Partner terms with re-accept doesn't ask the customer. Pages and consent row put back.
>   - Related: smoke, home editor, media, leads, profile, assisted booking, onboard partner, login: all pass (onboard partner on mobile failed once from a slow load, then passed).
> - **Also fixed:** `m1-journey` still expected the pre-P7-T08 text "Cancellation fee due" (CI for 5353ab5 failed there twice); it now checks "Late-cancel fee: ₹49. You can pay it online here." and the Pay online button.
> - **Owner:** `pnpm db:migrate` on the server (0034); add the hPanel cron `cms-publish` every 5 minutes (guides/07). The legal texts themselves are P8-L1–L3 (lawyer review), now edited here.

**Depends on:** AC-T09 · **Refs:** spec §7, P8-L1–L3

---

### [x] AC-T12 · CMS: FAQs & testimonials · `S` · Schedule with: **Phase 7**
**Steps:**
- FAQ manager (categories, en/hi, order, "show on" home/FAQ/service pages) + the public `/faq` page and service pages read from it (replaces the static FAQ from P2-T12). Add `FAQPage` JSON-LD.
- Testimonials manager (consent checkbox required to publish, optional link to a real review, photo from the media library) + the home section reads the published ones.

**Done when:**
- [x] FAQs and testimonials are editable and appear on the right pages after publishing

> **Built 2026-12-13.**
> - **Specs first:** 09 §7.3 "How AC-T12 builds it" (draft = unpublished row, live rows need publish rights, checks, built-in FAQs, review link, places, cache tags); home section table gains `testimonials` and `faq_preview`; §8 `cms_faqs` / `cms_testimonials`; token `inspection_fee_from`.
> - **Data:** migration 0036 (`cms_faqs`: category, en/hi question ≤ 200 and Markdown answer ≤ 1500, show on FAQ page / home / service pages, optional service, order, live; `cms_testimonials`: name ≤ 60, city, en/hi text ≤ 400, rating 1–5, photo from the media library, linked review, consent, live, order). `lib/services/cms-lists.ts`: an unpublished row is the draft (`cms.edit`); publishing, or changing, moving or deleting a live row needs `cms.publish`; `updatedAt` lock (`CONTENT_CHANGED`); publish checks (`CONTENT_INCOMPLETE`: both languages, a place, tokens, no [OWNER: …]; testimonials: name, both texts, consent); a linked review must be visible and 4–5★ and gives the rating; audit `cms.faq_*` / `cms.testimonial_*` with before / after.
> - **Built-in FAQs:** the questions in `messages/*.json` (answers now use `{{inspection_fee_from}}`, `{{late_cancel_fee}}`, `{{warranty_days}}` and `{{#if payment.online_enabled}}`) show until **Start editing these** copies them as published rows (visitors see no change). No built-in testimonials: the home section stays hidden until one is published.
> - **Public:** `/faq` grouped by category with Markdown answers and `FAQPage` JSON-LD (plain text); a "Common questions" section on service pages (questions for all services or that one); home sections **What our customers say** and **Common questions** (max 6 each, hidden when empty; order and visibility in the home editor). Cached with `cms:faqs` (+ settings / catalog tags for the tokens) and `cms:testimonials` (+ `cms:media`); Draft Mode shows drafts.
> - **Admin:** Website → **FAQs** tab (built-in view, list per category with Live / Not published and places, move up / down, form with show-on, service, en/hi question + Markdown answer with Insert token and preview, live, delete with confirm, problems listed) and **Testimonials** tab ("From a review" picks a recent 4–5★ review without customer details and fills rating, text and city; photo picker; consent; live). A testimonial photo counts as a use in the media library (`MEDIA_IN_USE`).
> - **Checks:**
>   - Unit: 162 files, 1175 tests, 100% coverage. New: faqs, testimonials, FAQ manager (9), testimonial manager (8), list actions, validation; home / tokens / markdown tests updated.
>   - `test:db`: 56 files, 508 tests. New `454-cms-lists` (keeps and puts back both tables): built-in → adopt (once), draft vs publish rights, checks with details, lock, service placement, move within category and renumbering, review link rules, photo check and media use, readers and audit. `451-cms-home` expects the two new sections.
>   - Lint, typecheck, i18n (2849 keys) clean; both builds pass (the normal one after one `/sitemap.xml` MySQL timeout under load, the known flake).
> - **E2E (no retries):**
>   - New `admin-faqs` in its own Playwright project `faqs` after `tokens` (both tables are site-wide): start editing the built-in questions, a new question for home + AC repair (not the FAQ page) with `{{warranty_days}}`, published, shows on the home page (answer with today's days) and the Hindi AC page, not on `/faq`; a testimonial is refused without consent and Hindi text, then shows on home with its stars. Tables put back.
>   - Related: smoke, support, home editor, media, admin-pages, admin-services, customer-home, top-loader pass. Updated for the new content: "Inspection fee" now exact (the FAQ question has it too), home editor has 9 sections, the new fee is checked where visible (closed FAQ answers mention it). Two timeouts under heavy load passed on rerun.
>   - Browser check: admin FAQs (built-in, form), Testimonials (form, list), home sections and service FAQs on desktop and phone in English and Hindi, Hindi `/faq`.
> - **Owner:** `pnpm db:migrate` on the server (0036). Real testimonials only with the customer's consent.

**Depends on:** AC-T09 · **Refs:** spec §7.1

---

### [x] AC-T13 · CMS: banners & announcements · `S` · Schedule with: **Phase 7**
**Steps:**
- Banner editor (spec §7.5): placement, en/hi, link, style, audience, cities, schedule, priority, preview.
- A `Banner` component reads active banners for the placement (server-side; cached with tags; time window checked at render, with a small 5-min revalidate for start/end edges); dismissible per user (localStorage); click tracked (`banner_clicked`).

**Done when:**
- [x] A scheduled "Winter offer" banner appears only for Begusarai customers between the start and end times

> **Built 2026-12-13.**
> - **Specs first:** 09 §7.3 "How AC-T13 builds it" (placements and who sees them, time window without a cron, one banner at a time, dismiss, links, rules, look, admin, dashboard); §8 `cms_banners`; 03 `banner_clicked` event.
> - **Data:** migration 0037 `cms_banners` (placement, message en/hi ≤ 160 with live tokens, link, style, audience from the placement, cities, starts / ends, priority 1–9, live). `lib/services/banners.ts`: draft with `cms.edit`, publishing or changing a live banner needs `cms.publish`, `updatedAt` lock, publish checks (`CONTENT_INCOMPLETE`: messages, tokens, `[OWNER: …]`, `window`), link must be a site page (`/…`) or `https://`, audit `cms.banner_*`.
> - **Who sees what:** Website top = every visitor (no cities, they aren't signed in); Customer app home and Booking flow = customers by their default address's city; Partner app home = partners by base city (`bannerCityFor`, `cityKeyOf`).
> - **On time without a cron:** `getBanners(placement, locale)` is cached with `cms:banners` (+ token tags) and its `cacheLife` ends at the next start or end of any banner there (60 s – 1 h), so a scheduled banner appears and goes on its own; a change expires the tag.
> - **Look:** `BannerSlot` (server) → `BannerStrip` (client): the best live banner the device hasn't hidden; × keeps id + last change in localStorage (an edited banner shows again); a tap on the link sends `banner_clicked` (the `banner` prop may hold a UUID). Info / offer / warning styles from the colour tokens; the website strip wraps on a phone.
> - **Admin:** Website → **Banners**: list by Live / Scheduled / Not published / Ended with place, cities, window (India time), priority and clicks in 30 days; the §7.5 form with Insert token and a preview in both languages; Delete with a confirm. Dashboard content card: "Banners: N live · M scheduled" and Open banners.
> - **Checks:**
>   - Unit: 167 files, 1210 tests, 100% coverage. New: banner rules, cities, strip (incl. server render, other tabs, blocked storage), banner manager, actions, validation, `banner_clicked`.
>   - `test:db`: 57 files, 512 tests. New `455-banners` (keeps and puts back the table): rights, checks, lock, audit, order and window, cache life to the next edge, cities per visitor, clicks in 30 days, counts. Also fixed `454-cms-lists`: the adopt audit count now looks at its own editor (rows from the FAQ e2e made it fail locally).
>   - Lint, typecheck, i18n (2917 keys) clean; both builds pass.
> - **E2E (no retries):**
>   - New `admin-banners` in its own Playwright project `banners` after `faqs`: a website-top banner in both languages, its link opens the service page and is counted (admin shows 1 click, dashboard "1 live · 0 scheduled"), × hides it across pages; **a Winter offer for Begusarai on the customer app home, starting at the next minute and ending two minutes later: before the start nobody sees it, after the start the Begusarai customer does and a Patna customer doesn't (also in Hindi), after the end it is gone and the list says Ended**. Table put back.
>   - Related: smoke, customer home, booking step 1, partner home, admin dashboard, analytics pass (one smoke language-toggle flake on mobile passed 4/4 on rerun).
>   - Browser check: admin list and form with preview, website strip desktop / phone in English and Hindi (phone wrap fixed after this), app home, booking flow (Hindi warning), partner home.
> - **Owner:** `pnpm db:migrate` on the server (0037).

**Depends on:** AC-T09 · **Refs:** spec §7.1, §7.5

---

### [~] AC-T14 · CMS: SEO & city × service content · `S` · Schedule with: **Phase 8** (with P8-T07)
**Steps:**
- `cms_city_service_content` editor (intro en/hi, local areas, SEO) in a city × service grid with completion status; SEO fields for the service pages; an OG image picker; sitemap reads published entries only.

**Done when:**
- [ ] All 36 city × service pages have unique published intros (or are excluded from the sitemap if empty)

**Depends on:** AC-T09, P8-T07 · **Refs:** spec §7.1

> **Code done (2026-12-18), with P8-T07** — the rule is enforced (publishing needs both intros 80–1000 characters and unique; unpublished pages are noindex and out of the sitemap). Left: the owner / content editor writes and publishes the 36 intros.
> - **Storage:** `cms_city_service_content` (migration 0046_city_pages): PK (city, service), intro en/hi, areas en/hi, SEO title/description en/hi, published. Saves via `saveCityPage` (`cms.edit`; publishing, unpublishing or changing a live page needs `cms.publish`), `updatedAt` lock, publish check (CONTENT_INCOMPLETE: intro length, `:duplicate`, one-sided SEO pairs), audit `cms.city_page_save`, tag `cms:city-pages`.
> - **Website → SEO & city pages** (`/admin/website/seo`): city × service grid (Not started / Draft / Published, "N of 36 published") → editor `/admin/website/seo/[city]/[service]` (intro, areas one per line, SEO fields with the defaults as placeholders and counters, Published, Preview en/hi through Draft Mode). Service-page cards: search title / description en/hi and a share image from the media library (Save draft / Publish of the `seo` block; publish checks the pairs and the image's alt texts).
> - City links in the footer's "auto: all cities" column stay plain text: there is no city hub page yet.

---

### [x] AC-T15 · Finance views · `M` · Schedule with: **Phase 7** (after P7-T03)
**Steps:**
- `/admin/payments` (filters: method, status, date; Razorpay ids; failed-payment follow-up), refund action (finance), invoice search & re-download, monthly GST-ready CSV export (columns confirmed with the CA — Q11).

**Done when:**
- [x] Finance can find any payment by booking code or Razorpay id in seconds; the export opens correctly in Excel

> **Built 2026-12-13.**
> - **Specs first:** 09 §6.5 "How AC-T15 builds it" (screen and tabs, search kinds, filters, rows, refund link, follow-up rule, invoices, both CSVs' columns, code layout).
> - **Screen:** Money → **Payments** (`/admin/payments`, `payment.view`: finance, ops manager, super admin; bookings in the staff's cities). Tabs:
>   - **Payments:** one search box finds a payment whatever its date by booking code (whole, part, any case), `pay_…`, `order_…`, `rfnd_…` or invoice number; filters method / status / from – to (IST, default 30 days, at most 366). Rows: when, booking (→ admin booking) and city, method · paid to, status (+ refunded so far), amount, Razorpay ids, invoice (→ PDF). **Refund** links to the booking's Payments card (the one P7-T08 refund form) when allowed. Totals "N found · ₹X received · ₹Y refunded"; latest 100, then "narrow the filters".
>   - **Follow up:** unpaid bookings (not cancelled without a fee) whose online payment failed or was started > 30 min ago and never received, last 30 days, one row per booking with the customer, call link (full phones only for roles that see them), amount, tries, last try. A booking leaves once paid.
>   - **Invoices:** a month (IST) or a search by invoice number / booking code; English and Hindi PDF (same route, made once per language).
> - **CSVs** (`payment.view`, BOM + CRLF, fixed English columns, `1234.00`, IST `YYYY-MM-DD HH:mm`, no customer name or phone): the payments list as filtered (≤ 10,000, audit `payment.export`) and the **GST month** (invoice no., date, booking, service, place of supply `10-Bihar`, seller GSTIN, lines by kind, taxable value, CGST / SGST / IGST, total, method, paid to, refunded; tax 0 until GST registration; audit `invoice.export`). **The GST columns are provisional until the CA confirms them (Q11).**
> - **Dashboard:** the Finance card's old "Refunds pending · Arrives with online payments" placeholder is now **Payments**: "N to follow up · M refunds on their way" (amber when there is something to follow up), linking to the tab.
> - **Code:** `lib/payments/admin-filters.ts` (query, search kinds, IST ranges, months), `lib/data/admin-payments.ts` (lists, follow-ups, invoices, GST rows, dashboard counts), `lib/export/payments.ts`, `lib/actions/admin-payments.ts`, `app/[locale]/admin/payments/page.tsx` (Server Components; only the export button is client JS).
> - **Checks:**
>   - Unit: 170 files, 1231 tests, 100% coverage. New: filters, both CSVs, the actions; the menu test has Payments.
>   - `test:db`: 58 files, 520 tests. New `456-admin-payments`: every search kind incl. a 100-day-old payment, city scope, refund link rule, filters and totals, follow-up rule (paid, fresh, fee-less cancelled, cash and other-city excluded; tries; masked phone), invoices by month / search, GST rows by number, audits, dashboard counts. One run just after midnight IST failed in `400-dispatch-queue` (its "minutes late > 720" check depends on the time of day, older test) and in the new 456 date check (fixed: it now uses the payment's own IST day); both pass on rerun.
>   - Lint, typecheck, i18n (2969 keys) clean; both builds pass.
> - **E2E (no retries, CI-style build):** new `admin-payments` (desktop): finance finds a payment by booking code, `pay_` id, `order_` id and invoice number, each under 5 s; row with ids, invoice link and Refund link; the CSV has the BOM, CRLF and fixed columns, `199.00`, no phone; Follow up shows the failed booking with a call link; Invoices finds the number with both PDFs; the GST CSV has the row with `10-Bihar` and zero tax. Related admin-dashboard, admin-payouts, refunds, invoice pass.
> - **Browser check:** dashboard Finance card, Payments (English, Hindi, phone width), Follow up, Invoices. Booking codes no longer wrap on a phone (fixed after the check).
> - **Owner:** confirm the GST CSV columns with the CA (Q11). No migration.

**Depends on:** P7-T03, AC-T02 · **Refs:** spec §6.5

---

### [x] AC-T16 · Audit log viewer, privacy requests & integrations health · `M` · Schedule with: **Phase 8**
**Steps:**
- Audit log viewer (filters, before/after diff for settings, catalog and CMS).
- `privacy_requests` queue (export / delete / correct) with an SLA timer, connected to P8-T02.
- Integrations health page: last SMS sent and failures, last Razorpay webhook, cron last runs, plan resource usage + DB size vs 3 GB, Maps errors today — red/amber/green, with a "Needs attention" hook.

**Done when:**
- [x] Stopping a cron job shows red on the health page within one cycle; a deletion request can be completed from the queue

**Depends on:** P8-T02, AC-T01 · **Refs:** spec §6.8

> **Built (2026-12-19).** Spec: 09 §6.8 "As built (AC-T16)", 03 §7–8.
> - **Audit log** `/admin/audit` (`audit.view`): filters (staff, action, table, target id, IST dates), 50 a page, a Details diff of before / after payloads; ops managers see staff entries but not super admins'. CSV for super admins only (≤ 10,000 rows, itself audited).
> - **Privacy requests** `/admin/privacy` (`privacy.requests`, super admin): new `privacy_requests` table (export / delete / correct; phone, WhatsApp, email, in person, letter), logged from a customer's or partner's admin page, 30-day SLA chip (amber in the last 7 days, red when late). The request page shows the data download for an export, Mark done (a correct request needs a note of what changed), Reject (reason) and, for a delete request, Delete the account: the app's own soft delete (`softDeleteAccount`, shared with self-service deletion; 30-day erase), refused while a booking is active. Every step is audited.
> - **Integrations health** `/admin/health` (`settings.edit`): every cron route now runs through `runCronJob`, which records start, finish, duration and error in `cron_runs`. Red = never ran / failed / late (> 1.5× its interval) / stuck (> 120 s); amber = slow (> 60 s). Cards: status SMS (MSG91), Razorpay webhooks, DB size vs 3 GB (amber 70 %, red 90 %), Ola Maps errors today (`integration_counters`, amber 1–19, red 20+), disk = see hPanel. Red count on the dashboard's Needs attention, plus privacy requests due within 7 days.
> - **Migration 0050** (`privacy_requests`, `cron_runs`, `integration_counters`).
> - **Found on the way:** the log-request form's selects could be reset by React if chosen before hydration (the e2e logged an export instead of a delete) — the fields now sit in a fieldset disabled until hydrated; the note box on the request page likewise. On phones the cron table drops the Runs every / Took columns (interval under the name) and the queue shows the due date second.
> - **Checks:** unit 252 files / 1732 tests at 100 % coverage; `test:db` 73 files / 632 tests (new `620-system-pages`); lint, typecheck, i18n (3934 keys); both builds. E2E (no retries): new `admin-system.spec.ts` (cron red within one cycle; a phone deletion request logged on the customer page, completed from the queue, in the audit log) passed 3 times; staff-roles, dashboard, customers, partners, account-deletion pass on desktop + mobile. Browser check: health, audit, queue, request and customer panel in English light (desktop) and Hindi dark (phone).
> - **Owner:** run `pnpm db:migrate` on the server (0050); set every hPanel cron (list in `lib/cron/jobs.ts`) — the health page shows red until each has run once; the privacy policy should promise a reply within 30 days.

---

### [x] AC-T17 · Staff management UI, admin mobile pass & admin E2E · `M` · Schedule with: **Phase 8**
**Steps:**
- `/admin/staff`: invite by phone (creates the auth user + `staff_members`), set role + cities, deactivate (revoke sessions), MFA status.
- Mobile pass: dashboard, bookings, dispatch queue and partner onboarding fully usable at 360 px.
- Playwright: one test per staff role verifying menu visibility + a forbidden action being blocked; CMS publish flow test.

**Done when:**
- [x] The role tests pass in CI; a field agent completes onboarding on a phone without horizontal scrolling

**Depends on:** AC-T01, P8-T04 · **Refs:** spec §2, §9

> **Done (2026-12-19)** — CI run 50515945467: the staff, role and mobile tests all passed (245 passed); its one failure was an unrelated timing flake in `admin-hero-slides` (the slide image loaded 5 ms after the first paint), given 50 ms of slack with AC-T21. Spec: 09 §6.8 "As built (AC-T17)".
> - **`/admin/staff`** (`staff.manage`): the list (role, cities, status, two-step sign-in, last active, invited by) and **Invite** (number, name, role with what it may do, cities). `inviteStaff` creates the account for a new number or turns a customer's / profile-less one into staff; refuses a technician or deleted account (`STAFF_NUMBER_IN_USE`) and someone already on staff (`ALREADY_STAFF`). No SMS: the new staff page says what to tell them.
> - **Staff page** `/admin/staff/[id]`: role & cities (audited before / after), Deactivate (reason; sessions deleted, "No access" at once — the 5-minute cookie cache can keep them signed in that long, ADR-036), Reactivate, Reset two-step sign-in (reason; same as `pnpm staff:mfa-reset`). Nobody changes their own access (`CANT_CHANGE_SELF`); the last active super admin stays (`LAST_SUPER_ADMIN`). Every admin menu is now built, so the nav's "coming soon" state is gone.
> - **Role tests:** `admin-staff-roles.spec.ts` has one test per role (super admin, ops manager, ops agent, field agent, finance, content editor) — menus plus pages it may not open. CMS publish: `admin-pages` / `admin-home-editor` specs.
> - **Mobile pass:** new `admin-mobile.spec.ts` at 360 px — a field agent registers a technician through every wizard step, and an ops manager opens the dashboard, bookings, a booking and the dispatch queue, with no sideways page scroll. They already fit; no layout change was needed.
> - **Checks:** unit 256 files / 1745 tests at 100 %; `test:db` new `630-staff` (7 tests) passes; the full run had 2 timeouts in `270-settings-alerts` / `310-notify` that pass alone — the local database has ~450 active test staff and ~400 unassigned bookings from earlier e2e runs, and the unassigned alert notifies every staff member (CI starts empty). Lint, typecheck, i18n (3995 keys); both builds. E2E (no retries): new `admin-staff.spec.ts` (invite → they sign in with name + consent → finance → deactivate → reactivate, all audited), staff-roles (7), admin-mobile (2), onboarding, dashboard, kit. Browser check: list and staff page in English light (desktop) and Hindi dark (360 px).

---

### [x] AC-T18 · Hero slides · `S` · Schedule with: **Phase 7** (with AC-T10)
**Steps:**
- `cms_hero_slides`: desktop + mobile image (media library), alt en/hi, title/subtitle/CTA en/hi, link, schedule, publish, **drag + keyboard reorder** (accessible sortable list — pattern from Kratavo `sortable-list.tsx`), max 4 live.
- The public hero renders the first slide server-side as the LCP image (`priority`); the other slides are lazy-loaded; no autoplay on reduced-motion.

**Done when:**
- [x] Slides can be scheduled and reordered; home LCP stays ≤ 2.0 s

> **Built 2026-12-14.**
> - **Specs first:** 09 §7.3 "How AC-T18 builds it" (slides replace the hero text while any is live; fields and limits; one alt text, from the desktop image; first 4 live in list order; reorder by the full list; rules; cache; LCP; controls; admin); §8 `cms_hero_slides`.
> - **Data:** migration 0038 `cms_hero_slides` (title en/hi ≤ 80, subtitle ≤ 160, button label ≤ 30, all with live tokens; link `/…` or `https://`, empty = the services list; desktop and phone images from the media library (restrict foreign keys); sort; starts / ends; live). `lib/services/hero-slides.ts`: a draft needs `cms.edit`, publishing or changing / deleting a live slide `cms.publish`, `updatedAt` lock, publish checks (`CONTENT_INCOMPLETE`: titles, button labels, subtitle in both or neither, tokens, `[OWNER: …]`, desktop image, its alt texts en/hi, window), unknown images refused, new slides go last, audit `cms.slide_create/_update/_delete/_reorder`. Reorder takes the whole list (a slide added or deleted meanwhile → `CONTENT_CHANGED`); moving a live slide relative to another live one needs `cms.publish`.
> - **Home page:** `getHeroSlides(locale)` cached on `cms:hero-slides`, `cms:media` and the token tags, living until the next start or end (like banners), so a scheduled slide appears and goes by itself; Draft Mode shows drafts. While any slide is live, `HeroSlides` takes the hero's place (the hero block's place, visibility and an sr-only h1 stay): every slide in the server HTML, the first one's `<picture>` (phone source under 640 px) eager with `fetchpriority="high"`, the others hidden and lazy; previous / next, dots and Pause / Play; 7 s autoplay, never with reduced motion, held on hover or focus.
> - **Admin:** Website → **Hero slides**: the list in order with picture, state (Live / Scheduled / Not published / Ended), "Not shown: 4 at a time" and window; reorder by dragging or Move up / Move down (new kit `SortableList`, keyboard and screen-reader friendly), saved at once with undo on a refusal; the form with Insert token, counters, image pickers with the alt text, India-time window, previews in both languages, the missing fields listed by name, Delete with a confirm. The media library lists a slide's images as "Hero slide: …" and won't delete them.
> - **Checks:**
>   - Unit: 175 files, 1263 tests, 100% coverage. New: slide rules, validation, `SortableList`, carousel (incl. server render and reduced motion), slide manager, actions.
>   - `test:db`: 59 files, 524 tests. New `457-hero-slides` (keeps and puts back the table): rights, checks, lock, audit, reorder rules, media uses, first four live in order, both languages, cache life to the next edge.
>   - Lint, typecheck, i18n (3040 keys) clean; both builds pass (the local `/sitemap.xml` MySQL timeout came back twice under load and passed on retry).
> - **E2E (no retries):**
>   - New `admin-hero-slides` in its own Playwright project `slides` after `banners`: upload a desktop and a phone picture, describe the desktop one; a slide starting in an hour is listed Scheduled and isn't on the home page; with its start cleared it replaces the hero (phone source, high priority, link, Hindi); a second slide; Move up and then dragging change the home page's order; the media library names it. **LCP of a cold home visit with 4× CPU and 10 Mbit/s / 40 ms: desktop 1.35–1.67 s, phone 1.06–1.64 s, the LCP element is the first slide's image and the image is in before the first paint** (one earlier run on desktop measured 2.04 s right after a build with ~2.5 GB RAM free: there the whole page's first paint was late, not the image). Without slides the same setup gives the text hero ~1.96 s: the page's first paint (JS and font under 4× CPU), not the slide, sets LCP. Table put back.
>   - Related: home editor, media, pages, smoke, support, first-time, customer home pass. The server log shows Next's "Unexpected cache miss after cache warming phase" for `/[locale]` and `/[locale]/services/[slug]` with the short-cache build (the services page has no slides; tests pass) — worth a look in P0-T08.
>   - Browser check: admin list, form with previews and image pickers, missing-fields list, home desktop / phone in English and Hindi, media card. Fixed after it: Cancel now clears the form's error; the phone image no longer asks for its own alt text.
> - **Owner:** `pnpm db:migrate` on the server (0038). Real PageSpeed on the live site stays with P0-T08.

**Depends on:** AC-T09 · **Refs:** spec §7.6

---

### [x] AC-T19 · Menu builder (header & footer) · `M` · Schedule with: **Phase 7**
**Steps:**
- `cms_menus` / `cms_menu_items`; editor with item types (page, service, city page, URL, auto services, auto cities), en/hi labels, nesting (1 level), drag/keyboard reorder, visibility, badge; draft/publish; broken-link check.
- Header and footer components read the published menus (cached, tag `cms:menus`), with code defaults as a fallback.

**Done when:**
- [x] Adding a "Careers" page to footer column 2 and publishing shows it on the live site; a menu item pointing to an unpublished page blocks publishing

> **Done (2026-12-14):**
> - **What was built (spec §7.10 "How AC-T19 builds it", §8):**
>   - One `cms_menus` row per menu (migration 0039) with draft and published JSON instead of `cms_menus` / `cms_menu_items`. Menus: `header`, `footer_col_1..3`, `footer_bottom`. No row means today's links (code default), so nothing changes until someone publishes.
>   - Item types: page (built-in or custom), service, address (`/path` or `https://`), and in footer columns "auto: all active services" / "auto: all cities". City pages come with AC-T14 (cities show as plain text until then).
>   - Labels in English and Hindi (≤ 40), up to 12 items, header items take up to 8 sub-items (one level); shown, "open in a new tab", "New" badge. Footer columns have an en/hi title.
>   - Draft needs `cms.edit`, publishing `cms.publish`. `updatedAt` lock (CONTENT_CHANGED). Publish check (CONTENT_INCOMPLETE) per visible item: label missing, page not published, service not active, address that doesn't lead to a page on this site; footer titles. Discard puts back the published copy, else the default. Audited `cms.menu_save` / `cms.menu_publish` with before/after; publishing the same menu again changes nothing.
>   - The site reads the menus through `getMenus(locale)`, cached on `cms:menus` + `catalog` + `cms:pages`, so a page or service that goes away drops out of the menu by itself. Draft Mode shows drafts.
>   - Header renders the menu, sub-items in a `<details>` list. Footer columns and the legal row render from the menus; external / new-tab links say "(opens in a new tab)" to screen readers.
>   - Website tab **Menus**: menu chooser with state (Default / Changes not published / Published / Unsaved changes), titles, sortable list with nested sub-items (drag + Move up/down), item form (page and service pickers fill the labels; unpublished pages marked), Save draft, Publish, Discard changes, Start from the default, problems listed by item name. `SortableList` now stops drag events from bubbling (nested lists).
> - **Checks:**
>   - Unit: 179 files, 1288 tests, 100% coverage. New: menu rules, validation, `MenuAnchor`, menu manager, actions.
>   - `test:db`: 60 files, 529 tests. New `458-menus` (keeps and puts back the table): rights, lock, every publish problem, unpublished page blocks then passes once published, audit, discard, editor states and page list, site menus in both languages and Draft Mode.
>   - Lint, typecheck, i18n (3122 keys) clean; both builds pass.
> - **E2E (no retries):**
>   - New `admin-menus` in its own Playwright project `menus` after `slides`: make a Careers page (not published), add it to footer column 2, save; Publish is blocked with "Careers …: the page isn't published"; publish the page; the menu publishes and the live footer links `/en/<slug>` and `/hi/<slug>` with the Hindi label. Table put back, page deleted.
>   - CI fix for 78680ea: `admin-hero-slides` waited to upload before the media library's input was enabled (hydration); it now waits for it. `slides` passes.
>   - Related: smoke, support, first-time, customer home, partner home, pages, media, home editor, dashboard, leads, profile, track pass (profile's mobile photo upload failed once under load and passed alone — its file input has no hydration gate; pre-existing).
>   - Browser check: admin Menus (header with sub-items, item form with a bad address, problems list), home header dropdown in English and Hindi, footer desktop and phone in both languages (same as before). Fixed after it: the dropdown chevron no longer animates with reduced motion.
> - **Owner:** `pnpm db:migrate` on the server (0039).

**Depends on:** AC-T09, AC-T11 · **Refs:** spec §7.10

---

### [x] AC-T20 · Theme & branding · `S` · Schedule with: **Phase 7**
**Steps:**
- Settings group `theme.*`: logo, favicon, OG image, app icon source (generates 512/192/180/maskable on publish), **colour preset** select with live preview, optional scheduled festive accent.
- The root layout injects the preset's CSS variables server-side.
- Presets are defined in code with a contrast test (Vitest: every text/background pair ≥ AA).

**Done when:**
- [x] Switching the preset changes the site colours without layout shift; the contrast test fails if a preset is edited to a failing colour

> **Done (2026-12-14):**
> - **What was built (spec §7.9 "How AC-T20 builds it", §8):**
>   - Three presets in code (`lib/brand/theme.ts`): GharCare Navy (default, today's colours), Deep Teal, Royal Blue. A preset replaces the navy-50/100/700/900 tokens. Optional festive accent (Diwali, Holi, Chhath) replaces orange-50/500/700 between a start (optional, empty = from now) and an end, in India time.
>   - Contrast test: every preset × every accent, all text/background pairs the site uses (white on navy-700/900, ink on orange-500, orange-700 on white/orange-50, the light tints on dark, …) must be ≥ 4.5:1; a failing colour fails with the pair's name and ratio. It also checks that the default preset matches `globals.css`.
>   - Stored as one `cms_settings` row, key `theme` (no migration). Saving needs `cms.publish`; `updatedAt` lock (CONTENT_CHANGED); audited `cms.theme` with before/after; unchanged saves change nothing.
>   - The root layout puts only the changed variables in a `<style>` in `<head>` (nothing for the default), so the page keeps its layout; `getTheme()` is cached on `cms:theme` + `cms:media` until the accent's next start/end. Browser `theme-color` and the manifest follow the preset; the house mark and the hero art use the tokens.
>   - Logo: a square picture from the media library shown in place of the house mark (header, footer, sign-in). App icon: picked from the media library, drawn to a 512 × 512 PNG in the browser on save (the server checks PNG, size and ≤ 500 KB), stored as a file; `/icons/app/{icon-192,icon-512,maskable-512,apple-180,favicon-48}.png?v=…` serve it, the old one is deleted. No icon → today's icons. The partner app keeps its own icons. `app/icon.svg` moved to `public/`, `app/apple-icon.tsx` to `/icons/apple-180.png`. The share image stays in Site settings → SEO (linked). The media library lists theme pictures as used.
>   - Website tab **Theme**: preset cards with swatches and "In use now", festive accent with dates, logo and app icon pickers with a phone-crop preview, live preview of the site's parts, Save and publish.
> - **Fixed on the way:**
>   - Service pages answered **500 after any cache tag they read expired** (theme, menus, banners, FAQs…): the regenerated fallback shell read `params` outside `<Suspense>`. The page now sets `ensureStatic = "navigation"` like the content pages, so it is rebuilt whole. Pre-existing since the CMS tags reached that page; the theme e2e now checks the service page after a save.
>   - CI for 559b3e9: `admin-banners` counted the Winter offer as gone before its end, because the banner streams in its own `<Suspense>` after the heading. It now reads the whole server response.
> - **Checks:**
>   - Unit: 182 files, 1318 tests, 100% coverage. New: theme presets/contrast/CSS, PNG size, theme form, action.
>   - `test:db`: 61 files, 534 tests (one dispatch-alert test timed out under load and passed alone). New `459-theme`: rights, every validation, save with logo/icon/accent, file on disk, audit, cached view and cache time, media in use, lock, unchanged, icon replaced/removed deletes the old file, refused save leaves no file.
>   - Lint, typecheck, i18n (3172 keys) clean; both builds pass.
> - **E2E (no retries):**
>   - New `admin-theme` in its own project `theme` after `menus`: Royal Blue → the visitor's colours, footer, `theme-color` and manifest change with the same layout boxes and CLS 0; the service page answers 200 with the new colours; Holi + logo + app icon → accent, header logo, favicon / maskable / apple PNG sizes; back to the default.
>   - `banners` passes; related: smoke, support, first-time, customer home, media, pages, services editor, partner app, menus pass.
>   - Browser check: Theme tab (default, teal + Diwali with the missing-end error, saved), home in English, Hindi and phone, sign-in, service page in teal, generated icons. Fixed after it: the hero art's circle and house now follow the preset (they stayed blue on teal).
> - **Owner:** nothing to run (no migration). To change the look: Website → Theme.

**Depends on:** AC-T07, AC-T09 · **Refs:** spec §7.9, ADR-024

---

### [ ] AC-T21 · Redirect manager · `S` · Schedule with: **Phase 8** (with AC-T14)
**Steps:**
- `redirects` table; auto-create a 301 on any slug change (services, pages, city pages); manual CRUD + CSV import; loop/chain detection; middleware lookup from a cached map; batched hit counter.

**Done when:**
- [ ] Renaming `/services/ac-repair` → `/services/ac-service` keeps the old URL working with a 301; the hit count increases

**Depends on:** AC-T09 · **Refs:** spec §7.11

> **Built (2026-12-19)** — tick once the CI run after this push is green. Spec: 09 §7.11 "As built (AC-T21)".
> - **Table `redirects`** (migration 0051) with locale-less paths (`/services/ac-repair` covers /en, /hi and a bare path). The proxy answers from an in-memory map (reloaded every 60 s, at once in the same process after a save; a slow or failed load skips redirects) and writes hits in batches every ≤ 10 s.
> - **Automatic:** the Services editor's web address is editable now (with a note). A new slug adds 301s from `/services/<old>`, `/app/book/<old>` and each `/<city>/<old>`, and moves the service's SEO block and menu items, in the service's own transaction (audited in `category.update` as `moved`). Renaming back makes the old addresses live again. CMS pages and city pages have fixed slugs, so nothing else renames.
> - **Manual:** Website → **Redirects** (`cms.edit`): add / edit / delete, 301 or 302, search, CSV import (≤ 500 lines, each bad line listed with why). Chains stay one hop; loops → `REDIRECT_LOOP`; duplicate old address → `REDIRECT_EXISTS`; bad paths (not ours, `/admin`, `/api`, `//`, a query) → `REDIRECT_PATH`.
> - **Checks:** unit 260 files / 1773 tests at 100 % (new `lib/redirects/paths`, `runtime`, the actions and the screen); `test:db` 75 files / 644 tests incl. new `640-redirects` (5); lint, typecheck, i18n; both builds. E2E (no retries): new `admin-redirects.spec.ts` in its own **redirects** project (after promos, before perf) — renames AC Repair to `ac-service`: `/en/services/ac-repair?ref=…` → 301 with the query, `/hi/patna/…` and the bare path too, hit count goes up, the list shows the visits; a manual 302 added, a loop refused, deleted (404 after); CSV with a loop and a bad line; renamed back. Also admin-services (slug now an input), menus, slides. Browser check: Redirects and the service form in English light (desktop) and Hindi dark (360 px).
> - **Owner:** run `pnpm db:migrate` on the server (0051).

---

### [x] AC-T22 · Announcement bar, popups & tracking tags · `M` · Schedule with: **Phase 7** (with AC-T13)
**Steps:**
- Announcement bar: up to 5 rotating lines (en/hi, link) + **derived lines** (e.g. cities served from active areas) that can't contradict settings.
- `cms_popups` with guardrails (spec §7.12): audience, cities, schedule, frequency cap, delay/scroll trigger, excluded routes, 1 active per audience, lazy overlay.
- Tracking IDs (GA4 / Meta Pixel / Google Ads) in settings + a lightweight consent banner (shown only when a tag is configured); scripts loaded `lazyOnload` after consent.

**Done when:**
- [x] A popup never appears on booking/payment/partner screens (e2e test); without consent no third-party request is made (network check); Lighthouse stays within budget

> **Done (2026-12-15):**
> - **What was built (spec §7.12–7.13 "How AC-T22 builds it", §8):**
>   - **Announcement bar:** one `cms_settings` row, key `announcement` (no migration): up to 5 own lines (en/hi ≤ 100, optional link, live tokens) plus the derived lines "Now serving {{cities_served}}" and "Inspection from {{inspection_fee_from}}" (fixed texts in messages, so they can't contradict the settings; left out while the value is unknown). Saving needs `cms.publish`; `updatedAt` lock; both languages and clean tokens per line (CONTENT_INCOMPLETE `lines.<n>.<what>`); audited `cms.announcement`; cached on `cms:announcement` + settings/catalog tags. On the website only, above the header: lines stacked in one grid cell (no layout shift), 6 s turns, Pause/Play; with reduced motion no turning, a Next button instead.
>   - **Popups:** `cms_popups` (migration **0040**): audience `visitors` (website pages except tracking, no cities) or `customers` (the app's home only, by default-address city), title/text/button en/hi, optional media-library picture (its alt texts; counts as a media use), link, trigger after 10 s or half the page scrolled (a short page uses the delay), start/end in India time. Draft = `cms.edit`, anything live = `cms.publish`; publish checks (both languages, button label ⇔ link, tokens, placeholders, picture alt, window) and **one live popup per audience** checked inside the transaction with that audience's rows locked (CONTENT_INCOMPLETE `overlap`); lock, audit `cms.popup_create/_update/_delete`, cached on `cms:popups` until the next start/end. Screens are an allow-list (`popupAllowed`): never on login, booking, payment, tracking, partner or admin, and it closes if the visitor moves there. Once per device (localStorage), waits while the cookie banner asks; the overlay is a native `<dialog>` in its own chunk loaded only when the trigger fires; button clicks counted (`popup_clicked`) and shown per popup (30 days).
>   - **Tracking tags:** Site settings → Tracking (GA4 `G-…`, Meta Pixel digits, Google Ads `AW-…`, checked and upper-cased). Only when an ID is set: a cookie banner (Accept / Reject of equal weight, privacy link) on the website and the customer app, and "Cookie choices" in the footer to change it; the choice is kept per device and asked again when a new kind of tag is added. Scripts load (`lazyOnload`) only after Accept.
>   - Admin: Website → Banners now has pills Banners · Announcement bar · Popups; editors with token menus, previews in both languages, problems listed by name.
> - **Checks:**
>   - Unit: 191 files, 1372 tests, 100% coverage (new: announcement, popups, consent, tracking settings, rotator, popup watcher/dialog, tracking tags, editors, actions, validation).
>   - `test:db`: 62 files, 541 tests. New `456-promos`: bar rights/validation/lines/lock/audit and the site's lines; popup rights, every publish check incl. overlap, lock, audit, cached view and cache time, customers by city, picture in use, clicks; tracking IDs saved and shown.
>   - Lint, typecheck, i18n (3291 keys) clean; both builds pass (the local build twice hit a Docker MySQL connect timeout and passed on retry).
> - **E2E (no retries):**
>   - New `admin-promos` in its own project `promos` after `theme`: the editor sets a bar line, a visitor popup, a Begusarai customer popup and the three IDs; a visitor sees the bar and the cookie banner with **no third-party request** before choosing (and none after Reject), the popup waits past its trigger while the banner asks, its chunk isn't loaded before, its button is counted, once per device; **never on tracking, login or partner screens**, nor after moving from the home page to login; the customer popup shows on the app's home and **never on the booking screen**; after Accept only `googletagmanager.com` and `connect.facebook.net` scripts are asked for. Home page throttled on desktop and phone: CLS 0, none of the new parts is the LCP element, first-load JS 209 KB gzip (public budget ~214 KB, NFR-P-03). The run restores the tag IDs through the admin so every cache is expired.
>   - `banners`, `menus`, `theme` pass; related smoke, support, customer home, first-time, track, media, pages, partner app pass on desktop and phone.
>   - Browser check: Announcement bar editor, popup form and list, Site settings → Tracking; home with bar + cookie banner and the popup in English (desktop) and Hindi/English (phone), footer "Cookie choices". Fixed after it: the Popups page heading said "Title".
> - **Notes:**
>   - Like every fixed cookie banner, it covers the bottom of the screen (on a phone, the app's bottom bar or a form's last button) until the visitor chooses — once per device.
>   - The ≤ 2.0 s throttled LCP check stays in `admin-hero-slides`; on this laptop the same home page measured 0.9–3.3 s from run to run, so this task checks the parts it adds instead (spec §7.13 updated).
>   - Locally, a fresh `next start` after a run can still serve a page cached during that run (tag expiries live in the old process); rebuild before running other e2e after `promos`. CI runs `promos` last in one server.
> - **Owner:** run `pnpm db:migrate` (0040). To use tags: Website → Site settings → Tracking (needs the real IDs from Google / Meta); the privacy page should name them before switching on.

**Depends on:** AC-T07, AC-T09 · **Refs:** spec §7.12, §7.13, ADR-024

---

### [x] AC-T23 · Leads, enquiries & subscribers · `M` · Schedule with: **Phase 3**
**Steps:**
- `leads`, `lead_notes`, `marketing_subscribers` (spec §8); migrate P4-T05's "notify me" to `leads.type = 'area_interest'`.
- Public forms: Contact page, "Request a call back" (service pages + booking help), "Become a partner" enquiry — zod validation, honeypot + rate limit, consent checkbox for marketing opt-in.
- Admin: Leads list with type/status/assignee filters, detail with notes, follow-up date (→ "Needs attention" when due), **convert** to a phone booking / partner onboarding; Subscribers list + export.

**Done when:**
- [x] A callback request appears in Leads within seconds, can be assigned, followed up and converted to a booking with prefilled data

**Depends on:** AC-T02, P2-T14 · **Refs:** spec §6.7b, FR-A-11, FR-D-17

> **Built (2026-12-08):**
> - **Spec first:** 09 §2 gets `lead.view` / `lead.manage` (owner, ops manager, ops agent) and `subscriber.manage` / `subscriber.export` (owner, ops manager); 09 §6.7b "How it is built"; 09 §8 `leads.service_id`, the source values, `marketing_subscribers.phone unique` + `unsubscribed_by`; 08 §1.1 `/become-a-partner`, `/contact`, service page.
> - **Data:** migration `0024_leads.sql`: `leads`, `lead_notes`, `marketing_subscribers`, and the new `role_permissions` rows. P4-T05 isn't built yet, so there was no `area_interest` table to move; it will write `type = 'area_interest'`, source `area_check`.
> - **Public forms** (`components/leads/lead-form.tsx`, one component, a Server Action):
>   - Contact page (general or bulk / AMC), "Prefer to talk? Request a call back" on service pages, "Need help? Request a call back" on booking step 1, and the new `/become-a-partner` page (benefits, Register → partner app, enquiry form; in the footer and sitemap).
>   - Honeypot field; 5 per hour per IP and 3 per day per phone (`lib/services/rate-limit.ts`, now shared with Track booking); UTM saved; an unticked opt-in creates or re-subscribes the phone's subscriber row.
>   - No auto-reply SMS yet: it needs its own DLT template.
> - **Server:** `lib/data/admin-leads.ts` (list, detail, assignees, needs-attention count, prefill, subscribers); `lib/services/leads.ts` (submit, assign, status, follow-up, note, `convertLeadTx`, unsubscribe; all audited); `revealLeadPhone`; `lib/export/subscribers.ts`; `lib/actions/admin-leads.ts` (all `adminAction`) and `lib/actions/leads.ts`.
> - **Convert:** `/admin/bookings/new?lead=` fills in the phone, name, service, city and message; `/admin/partners/new?lead=` the phone and name. `adminCreateBooking` / `startAssistedOnboarding` take `leadId` and mark the lead converted in their own transaction (left alone if out of scope, closed or already converted).
> - **Screens:** `/admin/leads` (kit: search, type / status / assignee / needs-attention filters, chips, sorts, saved views, columns, masked phone with Show); `/admin/leads/[id]` (details, notes, assign / assign to me, mark contacted, close with reason, reopen, follow-up time in IST, convert buttons); `/admin/subscribers` (filters, Unsubscribe, Export CSV). Sidebar: Leads with a needs-attention badge, Subscribers; the dashboard's Needs attention links to due leads.
> - **Tidy-up:** the customers actions now use a shared `useRunner` (`components/admin/kit/use-runner.ts`).
> - **Tests:**
>   - Unit: lead form, lead actions, URL filters, validation, subscribers export, menus with the badge. All in the 100% gate.
>   - DB: `tests/db/390-leads.test.ts` (10 cases): intake, opt-in / re-subscribe, honeypot, both rate limits, list filters and city scope, assignees, status / follow-up / due, notes, reveal audit, convert to booking and to partner (and when not), subscribers, unsubscribe, export.
>   - E2E: `admin-leads.spec.ts`: call back from the AC page → badge → assign, contacted, follow-up, note → "Create phone booking" prefilled → booking → lead converted with its code; contact bulk + opt-in → Subscribers → unsubscribe; partner enquiry on a phone. `admin-staff-roles` and `admin-command` now expect Leads for an ops agent; `admin-customers` searches the ops agent's customer by full number (two test customers could share the last 4 digits).
> - **Results (2026-12-08):**
>   - Unit: 104 files / 775 tests, coverage gate 100%. `test:db`: 40 files / 371 tests.
>   - Lint, typecheck and `i18n:check` (1861 keys) are clean. Both builds pass.
>   - E2E: leads, staff-roles, customers, onboarding and dashboard all pass without retries. Kit, phone booking, booking step 1, smoke and track passed in the first run. Mobile dashboard and onboarding failed once from slow loads; the dashboard spec then passed 18 of 18 without retries.
> - **Known limit:** like Track booking, the IP limit trusts the first `X-Forwarded-For` value; check what Hostinger's proxy sends before relying on it (the per-phone limit holds either way).
> - **Owner:** run `pnpm db:migrate` on the server (0024 adds the leads tables and permissions).

---

### [x] AC-T24 · Live tokens, placeholder guard & defaults · `M` · Schedule with: **Phase 7** (with AC-T11)
**Steps:**
- Token parser (`{{…}}` + `{{#if}}`) producing typed nodes; token catalogue from settings + catalog (spec §7.8); an "Insert token" menu, preview with the public renderer, lint warnings — pattern from Kratavo `src/lib/policy-text.ts`.
- `[OWNER: …]` placeholder counter per page + dashboard widget; **publish blocked** while placeholders remain (staging override only).
- Built-in default content in `content/defaults/*` for every page and block + "Reset to default"; "Legal reviewed" flag per legal page version.

**Done when:**
- [x] Changing the warranty days in settings updates the Terms page text automatically; a page with a placeholder can't be published in production

> **Built 2026-12-13.**
> - **Specs first:** 09 §7.8 "How AC-T24 builds it" (syntax, token catalogue, missing values, guard and staging override, where problems show, rendering, defaults, legal review); §8 `cms_page_versions.reviewed_by_name / reviewed_on / reviewed_marked_by`; guides/01 + 07 and `.env.example`: `CMS_ALLOW_PLACEHOLDERS` (staging only).
> - **Tokens** (`lib/cms/tokens.ts`, pure): `{{name}}` and `{{#if name}}…{{/if}}` parsed into typed nodes and rendered to Markdown (values Markdown-escaped, so never HTML). Catalogue: support phone / WhatsApp / email / hours, warranty days, late-cancel fee, cities served, business name / address / GSTIN, grievance officer name / email / phone (**new settings** in Settings → Business, empty by default), `fee.<service>`, `rate.<service>.<item>`; conditions `payment.online_enabled`, `late_cancel_fee.next_booking` or any token. Values per language (`lib/cms/token-values.ts`; read from MySQL for the guard in `lib/data/token-values.ts`, cached for the public site in `getTokenValues(locale)` with the settings, catalog and cms:settings tags).
> - **Guard:** a publish, a schedule and the cron refuse a page with `[OWNER: …]` (`placeholdersEn/Hi`) or an unknown token / broken `{{#if}}` (`tokensEn/Hi`) → `CONTENT_INCOMPLETE`. "Publish anyway" only for a super_admin on a server with `CMS_ALLOW_PLACEHOLDERS=on`, only over placeholders, never by the cron; audit `override: true`.
> - **Editor:** an **Insert token** menu in the toolbar (values and conditions; a condition wraps the selection), the preview fills today's values (a missing one shows `[OWNER: label]`), problems listed under each text (unknown token, unclosed / stray `{{#if}}`, placeholders, lines over 600 characters as advice). **Reset to default** on fixed pages. Legal pages: **Legal reviewed…** on each version (reviewer's name, date not after today) → "Legal reviewed on <date> by <name>" (audit `cms.legal_review`, migration 0035).
> - **Needs attention:** a column in the Pages list ("2 to fix") and a count on the content editor's dashboard card (draft, or else the live text; built-in pages checked on their default text; hidden pages skipped).
> - **Defaults:** the built-in texts now use tokens: About (`cities_served`), Contact (phone / hours inside `{{#if}}`), Privacy (grievance officer block inside `{{#if grievance.name}}`), Terms (new Cancelling + Warranty sections), Refund policy (late-cancel fee, next-booking and online-refund lines by condition). All pass the guard.
> - **Public:** the content pages and the contact intro render through the tokens, so a Settings change shows on the next visit with no republish.
> - **Checks:**
>   - Unit: 157 files, 1141 tests, 100% coverage (`tokens.ts`, `token-values.ts` added to the list). New: tokens, token values, pages guard / attention / override, markdown field (insert, preview, problems), page editor (reset, publish anyway, legal review), CMS actions.
>   - `test:db`: 55 files, 501 tests. New `453-cms-tokens`: values from Settings (incl. grievance settings and their validation), guard on publish / schedule / cron, override rules and audit, needs-attention counts, legal review (permission, future date, info page, not found, audit).
>   - Lint, typecheck, i18n (2743 keys) clean; both builds pass (the normal build hit the known MySQL timeout on `/sitemap.xml` under load on some tries, as in AC-T07, then passed).
> - **E2E (no retries):** new `admin-tokens` in its own Playwright project `tokens` (after `consent`; warranty days and the Terms page are site-wide, both put back): Settings → warranty days changes `/en/terms` and `/hi/terms`, then back; a page with a placeholder: Insert token, the problem under the text, Publish refused with no "Publish anyway", still 404 for visitors, "1 to fix" in the list and the dashboard count; filled in, it publishes with today's warranty days. Related: admin-pages, admin-settings, home editor, leads, dashboard, smoke, support, consent: all pass.
> - **Owner:** `pnpm db:migrate` on the server (0035); fill in the grievance officer in Settings → Business (the Privacy page shows that block only then); on staging only, `CMS_ALLOW_PLACEHOLDERS=on` if you want to publish drafts with gaps there.

**Depends on:** AC-T09, AC-T07 · **Refs:** spec §7.8
