# Phase 8 — Launch Hardening (→ Public Launch)

**Goal:** make GharCare safe, legal, fast, discoverable and observable for the public launch across all 6 cities.
**Milestone:** M4 — Launch-ready · **Estimate:** 8–10 days
**Specs:** FR-A-05, FR-C-21, FR-D-10 · all NFRs · `guides/05`, `guides/04`, `guides/07`

> ⚠️ **L1–L3 must be done before the pilot** (they are checked in P7-T10). Draft them in **Phase 1–2**, because Razorpay KYC needs the policy pages to be live. The rest happens before the public launch.

---

### [ ] P8-L1 · Privacy policy (hi/en) · `S` (+ lawyer review)
- Covers: data collected, purposes, location use (only during jobs/online), retention table, sharing (mechanic ↔ customer, payment processor, SMS provider), rights & how to exercise them, grievance officer, breach process, children (18+).
- `/privacy` page with a version number; bump `consent_version` on changes.
- *2026-12-22: full draft written from the specs (en + hi) as the page's code default (`cmsPages.privacy` in messages); business name/address, contacts and the grievance officer come from Settings tokens and are hidden while empty. Left for the owner: fill Settings → Business (legal name, address, GSTIN, grievance officer), lawyer review (liability, data outside India), then publish from Admin → Website → Pages (that bumps `consent_version`).*
- *2026-12-27 (P8-T19): the policy gives no period for complaint photos, reviews and complaints, in-app notifications (all kept until the account is deleted) and website enquiries (kept until an account with that number is deleted, else for good). Owner / lawyer: decide how long and add the lines.*

### [ ] P8-L2 · Terms of service + cancellation & refund policy (hi/en) · `S` (+ lawyer review)
- Inspection fee, estimate approval, cancellation fees, warranty (Q8), liability limits, payment terms, dispute process.
- *2026-12-22: Terms (with a scrap-pickup section) and the Refund & cancellation policy drafted in en + hi as the code defaults (`cmsPages.terms`, `cmsPages.refundPolicy`); fees, warranty days and cities come from tokens. Left: lawyer review, owner publishes.*

### [ ] P8-L3 · Partner agreement + grievance officer details · `S` (+ lawyer review)
- Mechanic responsibilities, conduct, commission, payouts, document verification, suspension rules, data use. Accepted in-app during onboarding (stored with version + timestamp).
- Assisted onboarding (P3-T14): staff read it out and tick "accepted in person, by <admin>" on the review step (stored with version, timestamp and the admin).
- *2026-12-22: Partner agreement drafted in en + hi (`cmsPages.partnerTerms`: relationship, joining, verification, location, offers, conduct, commission and payouts, scrap margin, data, quality, suspension, ending). Grievance officer is shown on every legal page from Settings → Business once filled. Left: owner fills the officer's details, lawyer review (tax, independent-contractor wording), publish.*

---

### [x] P8-T01 · Consent versioning & re-consent · `S`
**Steps:**
- When `consent_version` changes, show a re-consent sheet on next login. Separate opt-ins: marketing messages, notifications.
- *AC-T11 already built the sheet and the version bump from the CMS (09 §7.3 "How AC-T11 builds it"); this task adds the separate opt-ins and stores the choices.*

**Done when:**
- [x] Bumping the version prompts all users once; choices are stored

**Depends on:** L1 · **Refs:** guides/05 §5 (new §5.2)

> Done 2026-12-15 (code; the final privacy text is still L1). Spec: guides/05 §5.2 (which choices, who, where stored, where asked, rules), §5 consent row, §5.1 delete withdraws both; 03-data-model `profiles.whatsapp_opt_in_at`; 08-screens `/login/profile`, `/app/profile`, `/partner/profile`; 09 §6.7b Subscribers source `app`, §7.3 re-consent sheet; phase-9 P9-E2 sends WhatsApp only to opted-in users.
> - Two optional choices, unticked unless already given:
>   - **Offers and tips** on WhatsApp / SMS (customers only) → the phone's `marketing_subscribers` row (source `app`). A row from a website form counts as ticked.
>   - **Updates on WhatsApp** (customers: bookings, partners: jobs) → `profiles.whatsapp_opt_in_at` (migration `0042_message_choices`).
> - Saving them: `saveMessageChoices` (`lib/services/message-choices.ts`):
>   - Customers and partners only (`FORBIDDEN` for staff); a deleted account gets `ACCOUNT_DELETED`.
>   - Profile row locked. The state becomes exactly the boxes; an unchanged choice keeps its consent time.
>   - Unticking offers unsubscribes the row (by the user); ticking again re-subscribes with a new time.
>   - Partners' offers box is ignored.
>   - Pure rules in `lib/privacy/message-choices.ts`; reads in `lib/data/message-choices.ts`.
> - Asked in three places (shared `MessageChoiceFields`):
>   - **Sign-up step**: saved before the name and version, so a failure keeps the step; the boxes survive a validation error.
>   - **Re-consent sheet** (AC-T11): **I agree** saves the choices first, then the version. Every customer or partner is asked once per version (unchanged from AC-T11).
>   - **Profile → Messages from GharCare** with **Save choices** (customer and partner profile).
> - Account deletion now also turns WhatsApp updates off and unsubscribes the phone's website-form row; anonymisation clears the column.
> - Staff:
>   - The customer page's Privacy card and the partner page show "Offers and tips: on since … / off" and "Updates on WhatsApp: …".
>   - The data export includes `whatsappOptInAt`.
> - E2E:
>   - The sign-up step has more checkboxes now, so `completeProfile` and five specs tick the privacy box by name (`PRIVACY_CONSENT`).
>   - New `message-choices.spec.ts`; `consent.spec.ts` ticks offers on the sheet.
> - Tests: unit `lib/privacy/message-choices.test.ts`, `consent-sheet.test.tsx` (choices sent, partner variant); `test:db` `530-message-choices` (7 cases), `452-cms-pages` updated.

---

### [x] P8-T02 · Account deletion & data export · `M`
**Steps:**
- Profile → "Delete my account" (explains the consequences, blocks if there is an active booking) → `deleted_at` + sign out.
- Hostinger cron → `/api/cron/anonymise-deleted-users` (after 30 days: name → "Deleted user", phone hashed, addresses removed; bookings/payments kept anonymised).
- Admin tool: export a user's data as JSON (DPDP access request).

**Done when:**
- [x] The deletion flow works end to end; `test:db` for the anonymisation

**Depends on:** — · **Refs:** FR-A-05, guides/05 §5–6 (new §5.1)

> Done 2026-12-15. Spec: guides/05 §5.1 (who, blocks, what is erased / kept, restore, export, web link), §6 documents row, 03-data-model (`profiles.anonymised_at`, phone varchar(64), cron row), 08-screens (`/delete-account`, `/account-deleted`, `/login/restore`, `/app/profile/delete`, `/partner/delete-account`), guides/07 cron list, guides/08 + `docs/store/play-listing.md` (Delete account URL `/en/delete-account`, data kept).
> - Migration `0041_account_deletion`: `profiles.anonymised_at`, `profiles.phone` widened to 64 (the HMAC after erasure).
> - `lib/services/account-deletion.ts`:
>   - `deleteOwnAccount` (customers and partners only; profile row locked; `ACTIVE_BOOKING` for an unfinished booking / assigned job, `BALANCE_OPEN` for a partner ledger ≠ 0; sets `deleted_at`, partner offline + location gone, push subscriptions deleted, marketing opt-ins unsubscribed, every session deleted; repeat → same erase date).
>   - `restoreOwnAccount` (refused once erased).
>   - `anonymiseDeletedUsers` (daily cron `/api/cron/anonymise-deleted-users`, 50 per run, one transaction each, skips an account that has an unfinished booking / open balance again; Better Auth user: "Deleted user", no phone, placeholder email, sessions + provider links gone; profile: "Deleted user", phone = HMAC-SHA256 with `BETTER_AUTH_SECRET`, avatar, tags, block reason, verbal consent cleared; addresses and kept bookings keep only city + PIN; issue notes, pins and review comments cleared; notifications, customer notes, opt-ins and same-phone leads deleted; partner bio, UPI and bank details cleared, documents deleted; avatar / document files and cached invoice PDFs removed after commit).
>   - Pure rules in `lib/privacy/erasure.ts`.
> - Login router: a deleted profile → `/login/restore` (`postLoginPath`, `requireRole`); `requireSession` answers `ACCOUNT_DELETED`.
> - Deleted partners can't be assigned or offered a job (`adminAssign`, `adminOffer`, both pickers).
> - Screens:
>   - Shared `DeleteAccountScreen`: what happens, then the block with a link (booking / job / contact) or the form (tick + red button; plain form post; clears saved start codes and bookings like sign-out).
>   - Red "Delete my account" link under Sign out on both profiles, the partner status screen and the wizard's review step (not when staff fill it in).
>   - Public `/delete-account` page for Play: steps, what is erased and kept, sign-in buttons with `next`.
>   - `/account-deleted` page.
>   - `/login/restore` page with the erase date, Restore and Sign out.
> - Admin:
>   - A deleted customer's page still opens by link (the list and search keep hiding them), with a **Deleted** / **Erased** chip and no New phone booking.
>   - Customer and partner pages show "Deleted … erased on …" / "Erased on …", and hide the phone once it is erased.
>   - **Download data (JSON)** for staff with `privacy.requests`: `exportUserDataAction`. Rows come from `lib/data/user-data.ts`: account, addresses, bookings with payments / refunds / invoice numbers, reviews given, notifications, opt-ins, enquiries; partners also application, skills, documents (type and status only) and ledger. Shaped in `lib/export/user-data.ts` and audited as `privacy.export`.
> - New error codes and en/hi texts (`account.*`, `admin.privacy.*`, `errors.ACTIVE_BOOKING / BALANCE_OPEN / ACCOUNT_DELETED`). `delete-account` and `account-deleted` are reserved CMS slugs.
> - Tests:
>   - Unit: erasure rules, the export shaper, the restore route in `postLoginPath`.
>   - `test:db` 520 (13 tests): blocks, delete / restore, 30-day and re-blocked skips, everything the anonymiser erases and keeps (incl. files on disk), deleted partner can't be assigned, partner export, the export's permission and audit.
>   - e2e `account-deletion.spec.ts`: customer blocked → delete → signed out → sign in → restore → delete again → cron after 31 days erases → the number signs up afresh; partner delete; the public page; staff JSON download.
> - Also fixes e1ba7fd's CI failure (`[tokens] admin-tokens.spec.ts:112`): the page editor's fields were editable before hydration, so text typed right after opening was lost. They now sit in a `<fieldset disabled>` until hydrated, and the test waits for the field to be enabled.
> - The privacy request queue with an SLA timer stays AC-T16.

---

### [x] P8-T03 · Complaints · `M`
**Steps:**
- Migration `complaints`; customer "Report a problem" on the booking (within 7 days of completion; categories: quality, behaviour, overcharge, damage, other; photos); admin queue `/admin/complaints` with statuses and resolution notes; notifications to the customer.

**Done when:**
- [x] A complaint can be raised, worked and resolved, with a timeline

**Depends on:** P6-T03 · **Refs:** FR-C-21, FR-D-10, 06 §15

**Done (2026-12-16):** migration `0043_complaints`: `complaints` (one per booking, `city` from the booking, null = every scope; photo ids as JSON) and `complaint_events` (timeline), file kind `complaint_photo`. Customer: completed booking → "Report a problem" card → `/app/bookings/[id]/report` (category, 10–1000 characters, ≤ 3 photos compressed in the browser; not completed / older than 7 days / already sent shows why); the booking then shows "Your complaint" with Received · We're working on it · Resolved and the resolution note (internal notes and reopen reasons never). `raiseComplaint` locks the booking, writes the files after the checks and removes them if the transaction fails; notifications `complaint_received` / `complaint_in_progress` / `complaint_resolved`. Staff (`complaint.manage`, their cities; else NOT_FOUND): `/admin/complaints` (Active by default, status / category / Only mine, `customer` / `mechanic` from the people pages) and `/admin/complaints/[id]` (details, photos, links, Start, Resolve with a note for the customer, Reopen with a reason, internal notes, timeline), audited `complaint.start/note/resolve/reopen`; nav item with the open count, dashboard "N open complaints", the admin booking page's complaint link, "Complaints: N" on customer and partner pages. Photos readable by the customer and staff in the city, never the technician. Complaint rate (complaints ÷ completed, 30 days) on the Quality list and partner performance, sortable. Erasure empties the text and deletes the photos; the data export lists complaints raised. Tests: unit (rules, filters, report form, card, staff actions, nav, performance, export; coverage 100%), test:db 540 (20 cases), e2e `complaints.spec.ts`.

---

### [x] P8-T04 · Admin MFA · `S`
**Steps:**
- Better Auth two-factor (TOTP) plugin: enrolment for admins; `requireRole('admin')` requires a session that passed TOTP; backup codes + recovery procedure documented.

**Done when:**
- [x] An admin without MFA can't open `/admin`

**Depends on:** P2-T09 · **Refs:** guides/05 §4

**Done (2026-12-16):** Better Auth `twoFactor` plugin (TOTP, issuer "GharCare Admin", 10 backup codes stored encrypted, passwordless) plus GharCare's own after-hook on `/phone-number/verify` (`lib/auth/staff-mfa.ts`): the plugin only covers password sign-ins, so for an account with the step on the new session is removed and the plugin's own 10-minute challenge (cookie + verification rows, 5 attempts per challenge, 15-minute lockout after 10 wrong codes) replaces it; the browser goes to `/login/two-factor` (app code or **Use a backup code**; an ended challenge leaves only **Sign in again**). Migration `0044_admin_mfa`: `user.two_factor_enabled`, `two_factor`, `session.mfa_verified_at`, set by the session-create hook only for sessions made by `verify-totp` / `verify-backup-code`. `getSession` gives `mfa` (`passed` / `enrol` / `relogin`) and loads the staff role only for a passed session, so without it no permission, action or admin read works; `requireRole` and `/login/continue` send such staff to `/login/two-factor/setup` (key in groups of four + `otpauth://` link, backup codes shown once with copy and "I have saved these", first code turns it on, other sessions end, audited `staff.mfa_enrolled`; already enrolled → sign out and in again). The plugin's enable / disable / URI / backup-code / email-OTP endpoints are closed (`disabledPaths`); enrolment runs in server actions. Recovery: `pnpm staff:mfa-reset --phone 98xxxxxxxx` (staff only, signs out everywhere, audited `staff.mfa_reset`); runbook in guides/05 §4.1 and guides/07. No QR code yet (needs a package — asked). E2e: `loginWithTestOtp` gives existing staff a fixed e2e key and answers the code step. Tests: unit (rules, client API, code step, setup; coverage 100%), test:db 550 (9 cases incl. the plugin reading the e2e key), e2e `staff-mfa.spec.ts`.

---

### [x] P8-T05 · Security review & fixes · `M`
**Steps:**
- Go through `guides/05 §2 & §4` line by line. Check that every `lib/data`/`lib/services` function has a permission check and a `test:db` test; run `EXPLAIN` on the main list queries and add missing indexes.
- CSP and security headers verified (securityheaders.com).
- `pnpm audit`; secret scan; check that no `DATABASE_URL`, `lib/db` or other server secret reaches the client bundle (grep `.next/static`).
- Manual abuse tests: ID tampering on every route handler / Server Action, OTP brute force, oversized uploads, webhook replay.

**Done when:**
- [x] All findings fixed or written up with an accepted risk in DECISIONS.md

**Depends on:** — · **Refs:** guides/05

**Done (2026-12-17):** reviewed every `lib/data` reader (191), `lib/services` function (~150), Server Action (~128) and route handler (27) against guides/05 §2 / §4, plus `pnpm audit`, a secret scan of the repo and its git history (only test fixtures and the local Docker URL), the client bundle (no server env value or DB code in `.next/static`) and `EXPLAIN` on the main lists. **Fixed:** the FAQ page's JSON-LD let CMS text close the `<script>` (stored XSS — now `jsonLdHtml()`, `lib/utils/json-ld.ts`); a Content-Security-Policy on every page (`lib/security/csp.ts`, no nonces — ADR-036; 0 violations on public, customer, partner and admin pages); per-IP limits keyed on the client-chosen left end of `x-forwarded-for` (now `clientIp()`, right-most hop); sign-in codes limited per phone number (5/h, 10/day, `lib/auth/otp-limit.ts`); route handlers and the Razorpay webhook read bodies with a byte cap (`readTextCapped`, also chunked); the in-memory limiter refuses new keys instead of resetting when flooded; deleted accounts can no longer use customer / partner actions or routes (`getActiveSession()`) and auto-dispatch skips deleted profiles; the assisted-booking phone lookup shows only addresses / bookings in the agent's cities and none for technician / staff numbers; a partner's data export keeps only city + PIN of their jobs (no customer address, notes, cancel reasons, refunds); masked roles get masked numbers in the assign list; assisted onboarding answers NOT_FOUND for another city's applicant; invoice ids must be UUIDs; sign-out ends website preview; unscoped `getProfile` / `listProfiles` removed; index `payments(created_at, id)` (migration `0045_security_review`). Accepted risks and the owner question about old job addresses (Q19) in ADR-036; `.github/dependabot.yml` weekly; first-deploy checks (securityheaders.com, `x-forwarded-for`) in guides/07 §5. Also fixed P8-T15's CI failure: the admin header was wider than a phone (dark-mode switch now in the Menu panel below 640 px, Sign out shows its icon only, the Menu panel scrolls so its last items aren't under the bottom bar). Tests: unit (json-ld, request, rate-limit, CSP, export; coverage 100%), test:db 560 (+ deleted partner in 250-dispatch), e2e (payments, webhook, tracking, leads, analytics, notifications, location, invoice, account deletion, admin flows, complaints, MFA, push, offline, consent; admin dashboard / onboarding on phones).

---

### [x] P8-T06 · Performance audit & fixes · `M`
**Steps:**
- Lighthouse on every key route (home, service page, login, app home, booking steps, booking detail, partner home, job detail); bundle analyzer; a real low-end device run.
- Fix regressions until the budgets in `guides/04` are met.

**Done when:**
- [x] All routes are within budget; results table added to the PR

**Done (2026-12-17):** `pnpm perf:audit` (Playwright project `perf`, `tests/perf/lighthouse.spec.ts` + `budgets.ts`, `lighthouse` devDependency) signs in a customer and a partner through the UI, gives Lighthouse their cookies and audits the 8 routes in a fresh Chrome per run (median of 3 per metric; report in `test-results/perf/report.md` and the CI job summary); it runs in the CI e2e job. Baseline: public 84–85, app pages 53–73 (LCP ~5 s, CLS 0.12–0.16), booking detail accessibility 89, +45 KB JS and 3 font files on public pages. Fixes: zod kept out of the browser (limits moved to zod-free modules), the ₹ sign from a local font (Inter latin-ext no longer downloaded), Devanagari font not preloaded, booking step 1 form server-rendered (no skeleton swap), push card last on app home / booking detail / partner home (no layout shift), parallel queries in the booking and job readers and the booking wizard gate, dl markup and `text-ink-muted` contrast fixes. App-page lab LCP stays ~3.5 s because of React's 300 ms streamed reveal plus Lighthouse's simulation (observed LCP 0.5–0.7 s): budget 4.5 s lab + 1.5 s observed, ADR-037. Results (local laptop, median of 3):

| Route | Perf | A11y | LCP s (lab / observed) | CLS | TBT ms | JS KB (vs framework) | Page KB | Fonts |
|---|---|---|---|---|---|---|---|---|
| Home | 92 | 100 | 1.06 / 0.36 | 0 | 349 | 200 (+14) | 303 | 1 |
| Service page | 98 | 100 | 1.09 / 0.30 | 0 | 166 | 200 (+14) | 298 | 1 |
| Login | 93 | 100 | 1.03 / 0.28 | 0 | 308 | 179 (−7) | 264 | 1 |
| App home | 86 | 100 | 3.65 / 0.54 | 0 | 202 | 204 (+18) | 347 | 1 |
| Booking step 1 | 83 | 100 | 3.60 / 0.71 | 0 | 317 | 206 (+20) | 325 | 1 |
| Booking detail | 87 | 100 | 3.52 / 0.53 | 0 | 211 | 214 (+28) | 330 | 1 |
| Partner home | 88 | 100 | 3.40 / 0.46 | 0 | 227 | 208 (+22) | 329 | 1 |
| Job detail | 85 | 100 | 3.65 / 0.56 | 0 | 244 | 208 (+22) | 329 | 1 |

The real low-end phone run (guides/04 §3) is an owner step on staging. Also in this task: Q19 (technician job addresses, ADR-036 item 8) and the P1-T02 OTP SMS code.

**Depends on:** — · **Refs:** guides/04, NFR-P-*

---

### [~] P8-T07 · Local SEO · `M`
**Steps:**
- SSG pages `/[locale]/[city]/[service]` for 6 cities × 6 services (unique, useful copy: local areas served, fees, FAQs).
- JSON-LD (`LocalBusiness`, `Service`, `FAQPage`), sitemap with hreflang hi/en, canonical tags, OG images (generated).
- Owner: create/verify a **Google Business Profile** and add the site to Google Search Console.

**Done when:**
- [ ] Rich-results test passes; sitemap is submitted; pages are within the performance budget

**Depends on:** P0-T08 · **Refs:** 08-screens §1.1

> **Code done (2026-12-18), with AC-T14** — spec 09 §7.3 "How P8-T07 + AC-T14 build it". Left for the owner after the first deploy: Google Business Profile, Search Console + submit `/sitemap.xml`, Rich Results test on a live city page.
> - **City pages** `/[locale]/[city]/[service]` (route `(marketing)/[slug]/[service]`, city key in `slug`; 6 × 6 × en/hi prerendered, `ensureStatic`): h1 "{Service} in {City}", local intro and areas from the CMS (else a code default), common problems, rate card, FAQs (local cost question + the service's), the service page's side card (fee, booking-soon note, call-back form), links to the other services in the city and the service in the other cities. Unknown city or service → 404.
> - **Search:** canonical + hreflang en / hi / x-default on every public page (`lib/seo/alternates.ts`; the layout-wide languages removed); city pages `noindex, follow` until their CMS content is published; JSON-LD `@graph` LocalBusiness + Service + BreadcrumbList (+ FAQPage) on service and city pages (`lib/seo/structured-data.ts`, through `jsonLdHtml`); share image `opengraph-image` (1200 × 630, English only: Satori can't shape Devanagari), made on request.
> - **Sitemap:** x-default per URL, published city pages only (active services). Made per request (`connection()`): prerendered at build time its city-page read stalled the build worker's MySQL connection on every build.
> - **Service pages:** search title / description / share image from the `seo` block (else name / description), JSON-LD, "AC Repair in your city" links to the six city pages. Menus accept `/<city>/<service>` addresses.
> - **Checks:** unit (coverage 100%), test:db 594 (new 570-city-pages), both builds, e2e `city-pages` (desktop + mobile) + smoke, admin home editor / pages / media / menus / FAQs, customer home, support. Lighthouse city page: perf 87–92 on a busy laptop (service page 82–98 in the same runs), a11y 100, LCP 1.1 s, CLS 0, JS +14 KB; added to `pnpm perf:audit`. Browser check: city page en/hi, light/dark, phone/desktop; admin grid and editor; OG image.

---

### [ ] P8-T08 · Monitoring & alerts · `S`
**Steps:**
- Sentry alert rules (new issue, spike) → ops; uptime monitor on `/api/health`; hPanel resource-usage checks (processes, RAM, DB size); usage alerts (Maps, MSG91, Razorpay).
- Ops runbook page `docs/guides/09-ops-runbook.md` (common incidents and what to do; `08` is the Play Store guide).

**Done when:**
- [ ] A simulated outage triggers an alert to the ops phone

**Depends on:** P0-T10 · **Refs:** guides/07 §6, guides/09

> **Built (2026-12-20)** — the code and the runbook are done; the "Done when" needs the live staging site and the owner's accounts (drills in guides/09 §3). Owner chose **no Sentry SDK** (no new package, no client JS).
> - **`/api/health`** now checks the database (`SELECT 1`, 2 s): 200 `{ ok, db: "up" }`, 503 `db: "down"`; `no-store`. (P0-T10's "DB reachable" item.)
> - **`/api/health/checks?key=`** (`HEALTH_CHECK_KEY`, ≥ 24 chars, its own secret): 503 with only the count while anything on Integrations health is red — the uptime monitor's second URL, so a stopped cron still alerts. 404 without the key set up.
> - **Cron `ops-watch`** (every 15 min): red lines → `ops_alert` push ("Something needs attention", count + names, opens `/admin/health`) to active staff with `settings.edit`; the same list again after 6 h at most, a new one at once.
> - **Errors → Sentry without the SDK:** `instrumentation.ts` `onRequestError` (server; Next's redirect / notFound skipped) and a tiny `ErrorReporter` + the error boundary beaconing to `POST /api/client-errors` (same-origin only, ≤ 8 KB, 20/min per IP). `lib/monitoring/sentry.ts` builds the event and posts Sentry's envelope; `scrub.ts` masks phone numbers, e-mails, coordinates, 6-digit numbers, long tokens and personal keys, and drops query strings. ≤ 20 events/min per process, the same error once per 5 min. Nothing is sent without `SENTRY_DSN`. CSP unchanged.
> - **Docs:** new `guides/09-ops-runbook.md` (what watches what, one-time setup, drills with a log, what to do per alert, weekly / monthly checks); guides/07 §2 + §6, guides/01 env, guides/05 (masking ticked), 05 §7, 03 §7 cron, 06 §13.
> - **Owner:** Sentry project + `SENTRY_DSN` (+ `SENTRY_ENVIRONMENT=staging` on staging) and its two alert rules; UptimeRobot (free) with both monitors + its phone app; `HEALTH_CHECK_KEY`; hPanel cron `ops-watch` every 15 min; vendor usage alerts; then the three drills in guides/09 §3 — tick when the site-down drill alerts the ops phone.

---

### [ ] P8-T09 · Backups & restore drill · `S`
**Steps:**
- Weekly own export: Hostinger cron `db-backup` (`mysqldump`, gzip, 4-week retention) + a copy pulled off the server; Hostinger backups confirmed (P0-T13).
- Restore drill: restore the latest backup into a temporary MySQL database (hPanel or local Docker) and verify row counts. Document the time it took.

> **Built (2026-12-20)** — `mysqldump` isn't confirmed on Hostinger (P0-T13 not done), so the export is the app-level one the step allows: cron `db-backup` (weekly) writes one consistent-snapshot SQL file into `BACKUP_DIR`, 4-week retention, newest always kept; `pnpm db:backup` by hand; `pnpm db:restore-drill` loads a backup into an empty database and checks every table's row count (guides/07 §7, guides/09 §7). Off-server copy = the owner's weekly download to an encrypted computer (no server login stored in GitHub). Local rehearsal on the dev database logged in guides/09 §6 (68 tables, 110 714 rows, restore 53 s, all counts and checksums equal). **Left for the owner (on staging):** set `BACKUP_DIR` + the weekly cron, run it once, download the file, do the drill in guides/09 §7.2 and log it, and confirm Hostinger's backups in hPanel. Tick then.

**Done when:**
- [ ] The drill is documented with the date and duration

**Depends on:** — · **Refs:** guides/07 §7

---

### [ ] P8-T10 · Production cutover · `M`
**Steps:**
- Prod MySQL database + Node.js app on Hostinger per `guides/07 §2`; `pnpm db:migrate` applied; seed only reference data (services, areas, settings, the first admin); cron jobs set up.
- Production env vars in hPanel, domain + `www` + HTTPS, Razorpay **live** keys + webhook, MSG91 live, Ola/Google keys restricted to the domain, VAPID prod keys.
- Smoke test (`guides/07 §5`) on production.

**Done when:**
- [ ] All smoke tests pass on production

> **Built (2026-12-20), the developer's part:** guides/07 §2a is the cutover in order (owner / dev steps). `pnpm env:check --target production|staging [--file values.env]` (`lib/ops/env-check.ts`) checks a deployed app's env vars — test OTP or placeholders on production, Razorpay test key on production or live key on staging, short secrets, same cron / health key, one maps key for both, root DB user, staging URL or database, missing folders, MSG91, VAPID, Sentry, TWA — printing names and reasons only, never values. `pnpm smoke https://<domain>` (`lib/ops/smoke.ts`) is the read-only automatic half of §5: both languages, no `[OWNER: …]`, security headers, http → https, health + Integrations health (with `HEALTH_CHECK_KEY`), cron / webhook routes locked, robots + sitemap on the domain, asset links, manifest, service worker. Tried on a local production build: it caught the unset `CRON_SECRET` and the sitemap still on `localhost:3000`. **Left (owner):** the cutover itself (§2a steps 1–13) — needs MSG91 DLT, Razorpay live KYC, the domain and hPanel; tick when `pnpm smoke` and the manual §5 pass on production.

**Depends on:** all phase-8 tasks · **Refs:** guides/07

---

### [ ] P8-T11 · Accessibility audit · `S`
**Steps:**
- axe DevTools on key screens; keyboard-only run; screen reader spot check (TalkBack); 200% zoom.

> **Built (2026-12-20)** — `tests/e2e/a11y.spec.ts` runs axe (the copy Lighthouse installs; owner chose no extra package) on ~50 key screens of the website, customer, partner and admin apps, phone + desktop, plus Hindi + dark, and checks the skip link, `lang`, a focus ring on everything Tab reaches, keyboard-only login and 200 % zoom — all pass, in every CI run. The first audit (73 screens) found 3 serious rules, now fixed: `red-600` text 4.4:1 on its tint → `#c81e1e` (the theme's contrast pairs now include the light status colours), footer legal links 15 px tall, the Alerts tab's name not starting with its visible text; plus heading order, a duplicate landmark and the admin KPI strip not reachable by keyboard. Text inputs lost their focus ring to `focus:outline-none` (74 places) — removed. Touch targets: NFR-U-02 refined (48 px primary / 44 px compact / 24 px footer links); compact controls raised to 44 px. **Left:** the TalkBack spot check on a real phone (guides/06 §5, ~10 min). Tick then.

**Done when:**
- [ ] No critical/serious axe issues; checklist `guides/03 §10` passed

**Depends on:** — · **Refs:** NFR-U-*

---

### [x] P8-T13 · Warranty re-visit · `M`
**Steps:**
- Migration: `bookings.parent_booking_id`, `is_warranty_revisit`; services `requestWarrantyRevisit`, `reviewWarrantyRevisit`; dispatch offers the original mechanic first; fee 0 and no commission.
- Customer: a "Same problem again? Request free re-visit" button within the warranty window. Admin: a re-visit queue + approve/reject. The invoice shows the warranty period.

**Done when:**
- [x] `test:db` for eligibility (window, one per booking, only repaired bookings); the end-to-end flow works

**Done (2026-12-20):** the request is a new ₹0 booking (`parent_booking_id`, `is_warranty_revisit`, the parent's address) flagged `warranty_review`: no dispatch, no auto-offers, not in the dispatch queue or the "needs staff" alerts until staff approve under Warranty re-visits (`/admin/revisits`, nav badge) or on the booking page; approve dispatches with the original technician offered first, reject cancels with a reason the customer sees. One re-visit per repair (a customer-cancelled one before a technician doesn't count), only completed repairs with an approved estimate, inside `warranty_days`. Labour on a re-visit estimate is refused, commission is 0, cancelled re-visits don't count in the quality re-visit rate. Customer card / form / banners, partner job + estimate banners, SMS `revisit_approved` (06 §12, 05). Tests: `tests/db/670-warranty-revisit.test.ts`, `tests/e2e/warranty-revisit.spec.ts`. **Owner:** register the DLT template `REVISIT_APPROVED` (text in 05) and set `MSG91_TEMPLATE_REVISIT_APPROVED`.

**Depends on:** P4-T07 · **Refs:** FR-C-25, FR-D-16, 06-module-booking §12

---

### [x] P8-T14 · Admin analytics: funnel & ops reports · `M`
**Steps:**
- `/admin/reports/funnel`: steps from `analytics_events` with conversion % and drop-off per step, filters (date, city, service, source, locale).
- `/admin/reports/ops`: bookings by source/city/service/status, average assignment time, on-time arrival %, cancellation reasons, map lookup failure rate (ADR-006 trigger), SMS count.
- SQL views/materialised views refreshed every 15 min by cron; lightweight SVG charts (admin budget).

**Done when:**
- [x] Numbers match manual SQL checks for a sample week

**Done (2026-12-20):** sidebar **Reports** (`reports.view`) → `/admin/reports/funnel` and `/admin/reports/ops` (+ `booking.view`), plain GET filters, CSS bars, no new package (09 §6.7). Funnel = visitor-days per service, cumulative stages, from the `funnel_daily` summary (migration 0052 with `report_rollups`) rebuilt by cron `report-rollup` every 15 min (today, yesterday, + 30 missing days newest first). Operations read live: bookings by status / channel / city / service and per day, time to assign, on-time %, cancellation reasons, SMS by status / message, maps pins per city and week with ADR-006 trigger 1 in red. MySQL has no materialised views, so the summary table stands in; ops stays live until it gets slow. Sample-week check: `tests/db/680-reports.test.ts` (hand-worked numbers for 2–8 March 2020, IST day edges, a plain SQL count of the raw events); e2e `admin-reports.spec.ts`. **Owner:** add the Hostinger cron `report-rollup` (every 15 min, guides/07). Also: analytics e2e now waits out the 300/min per-IP events limit (P8-T13's CI failure: every browser in CI shares 127.0.0.1).

**Depends on:** P2-T15, P0-T12 · **Refs:** FR-D-15, ADR-018, 09-module-admin-console

---

### [x] P8-T15 · Dark mode · `M`
**Steps:**
- Owner asked for it (2026-12-16, moved from the parking lot). Light / dark switch on every surface, kept on the device, following the phone by default; dark values for every token and every brand preset / accent, contrast-checked; fix components whose colours change role in dark.

**Done when:**
- [x] Website, customer app, partner app, admin and sign-in readable in both modes, no flash of the wrong mode, every dark text / background pair ≥ 4.5 : 1

**Depends on:** AC-T20 · **Refs:** guides/03 §2.1

**Done (2026-12-16):** `ColorModeToggle` (moon / sun, `aria-pressed`) in every header: customer and partner top bars, admin, sign-in, and the website header from 640 px up; on phones the website has it in the footer (the header did not fit 360 px). The choice is kept on the device (`localStorage` `gharcare.colorMode`); with no choice the site follows the phone, live. `COLOR_MODE_SCRIPT` in `<head>` sets `html.dark` before paint (no flash); `<meta name="theme-color">` has a light and a dark value. Tokens: `:root.dark` in `globals.css` (navy-900 stays dark for the footer / sidebar / hero; navy-700 turns light blue), new `on-strong` (text on navy-700 / green-700 / red-600 / blue-600 buttons) and `on-accent` (text on orange) used across components instead of `text-white` / `text-ink`. Brand presets and festive accents get dark values (`DARK_PRESETS`, `DARK_BASE_ACCENT`, `DARK_FESTIVE_ACCENTS`, written as `html:root.dark`); `contrastFailures(…, "dark")` checks every dark pair for every preset × accent (all ≥ 4.5 : 1). The admin theme preview always shows the light site. Fixed in the browser check: website header and sign-in header overflowed at 360 px (also the logo tagline, which was there before — now hidden below 640 px), cancelled status chip, selected segmented tab, theme preview, modal backdrops, and the profile name field, which was 25 px tall on phones (`flex-1` in a column; was there before). Tests: unit (`color-mode`, toggle, dark contrast and globals ↔ theme.ts sync; coverage 100%), e2e header 360 px checks.

---

### [ ] P8-T16 · Sign-in screen redesign + WhatsApp / e-mail / Google sign-in · `M`
**Steps:**
- Owner asked for it (2026-12-21) with the Stitch mock "Auth 2: Split Navy Trust Panel": split sign-in layout for every `/login` step, a **Back to home** button, and sign-in by e-mail, Google and WhatsApp (ADR-038; 08 §1.2; 05 §3.2, §11, §12; guides/05 §4).
- E-mail OTP (Resend), Google (Better Auth provider) and WhatsApp OTP (MSG91 template); each hidden until set up. `/login/phone` attaches an e-mail / Google identity to the account of a verified number; never to staff; staff sessions only from phone OTP + two-factor. Per-address e-mail limit; ASCII / length check; identity-only users purged after 7 days.

**Done when:**
- [x] Layout matches the mock on desktop, tablet and phone, light and dark, English and Hindi; no sideways scroll at 360 / 768 / 1024 px; the first step fits a 1366×633 browser window without scrolling (owner, 2026-12-21)
- [x] Test-OTP e2e: sign in by e-mail → add a number → lands in the app; the same e-mail again opens the same account; WhatsApp OTP signs in; the Google button leads to Google's consent page
- [x] Unit + `test:db`: identity attach (new number, existing number, staff number), staff session refusal, e-mail limits and validation, Resend / WhatsApp senders, the purge
- [ ] Owner: Resend domain verified + real e-mail received; Google client set up + a real Google sign-in; WhatsApp template approved + a real WhatsApp code received (and `MSG91_WHATSAPP_OTP_BUTTON` set right)

> 2026-12-21: built and checked (unit 100%, test:db 690, e2e `sign-in-methods.spec.ts`, screenshots at 1920 / 1536 / 1366×633 / 1280×600 / 1024 / 768 / 360 px, EN + HI, light + dark; no page scroll from 1024 px wide). Open: the owner's real-service checks (last item).

**Depends on:** P1-T03, P8-T04, P8-T05 · **Refs:** ADR-038

---

### [ ] P8-T17 · All-services page + plumber, electrician, carpenter · `M`
**Steps:**
- Owner asked for it (2026-12-21) with the Stitch mock "Services 2: Filterable Directory & Booking Summary" and "add plumber, kude wala etc." (ADR-039; 08 §1.1 `/services`).
- `/services`: search, city picker, service cards, sticky booking summary; header "Services" link and the service page's back link go there; in the sitemap.
- Seed Plumber, Electrician, Carpenter (draft fees and rate cards, both languages, common issues) with new duotone icons; the admin icon picker offers them.

**Done when:**
- [x] `/services` matches the mock on desktop, tablet and phone, light and dark, English and Hindi; no sideways scroll at 360 / 768 / 1024 px
- [x] Search (English or Hindi words) and the city picker work; Continue goes to booking in a live city, else to the city page
- [ ] The three new services appear on `/services`, the home rate card, their own pages and city pages; a partner can pick them as skills and a booking for one is dispatched
- [x] Unit + e2e for the page; seed test for the new categories
- [ ] Owner: visit fees and rate cards confirmed in Admin → Services; `pnpm db:seed` run on production after deploy

> 2026-12-21: page and services built and checked (unit 100%, catalogue test:db, e2e `services-directory.spec.ts`, screenshots at 1366 / 1024 / 768 / 360 px, EN + HI, light + dark). Open: a real partner with the new skills taking a booking, and the owner's fee check + `pnpm db:seed` on production.

**Depends on:** P2-T04, P8-T07 · **Refs:** ADR-039

---

### [ ] P8-T18 · Scrap (kabadi) pickup · `M`
**Steps:**
- Owner chose it (2026-12-21) as the "kude wala" service: the customer books a pickup, the partner weighs the scrap and pays the customer at the published per-kg rates (ADR-039).
- Spec first: a `kind` on service categories (`repair` | `scrap`), a buying-rate list instead of the rate card, the partner's "weigh & pay" step instead of estimate → repair, a receipt for the customer, and how GharCare earns (owner decides: per-kg margin or a fee from the scrap partner) — then data model, services, screens.
- Owner decided (2026-12-21): **per-kg margin** (06 §16). Also asked for a **waste (kachra) pickup** service — an ordinary paid category (`waste-pickup`, DRAFT ₹49 visit fee, ADR-039).

**Done when:**
- [ ] Owner has decided the earning model and the first buying rates — *model decided (per-kg margin); the seeded rates and margins are DRAFT: owner sets real ones in Admin → Services, then switches the service on*
- [x] Spec (06, 08, 03) updated; booking → weigh & pay → receipt works end to end with tests (*DB `700-scrap-pickup`, e2e `partner-scrap`, unit tests; browser-checked 2026-12-22*)
- [x] Shown on `/services` and the home page only when switched on (*seeded off*)

**Depends on:** P8-T17 · **Refs:** ADR-039

---

### [x] P8-T19 · Old data deleted as the privacy policy says · `M`
**Why:** the privacy policy says how long we keep each kind of data. Checked against the code on 2026-12-27: nothing deleted booking photos (90 days), visit statistics (180 days), technicians' distance from the customer's pin (1 year) or the record of staff actions (3 years). It also says the statistics hold no personal data, but `analytics_events` stored the signed-in user's id, which no report used. And it says a deleted account's mobile number is erased, but the counters that limit sign-in codes (`rate_limit`) kept every number that ever asked for a code, for good; expired sign-ins kept their IP address and browser the same way.

**Steps:**
- Cron `data-retention`, daily (03 §7): `deleteOldData` (`lib/services/retention.ts`) does the six deletions (the four above, expired sign-ins, request counters older than a day) one after the other, each with its own time limit; one that fails is logged and doesn't stop the others.
- Visit statistics without a user id: `/api/events` no longer reads the session, `analytics_events.user_id` is dropped.
- The policy (en + hi) and guides/05 §6 say what the code does: photos also go 90 days after a **cancelled** booking; the distance is saved when a job is offered and at arrival (not when the job starts); sign-ins hold an IP address and the browser (90 days after the last use); the counters (up to 2 days).
- Staff see on an old booking that its photos were deleted (they still see "Photos added" in the timeline).

**Done when:**
- [x] DB tests: just before and just after each limit, for completed and cancelled bookings; a booking or a step that fails doesn't stop the rest and the job ends in error; a second run finds nothing
- [x] No statistic is stored with a user id (DB + e2e); a number that asked for a sign-in code is gone from the counters after a day (DB)
- [x] e2e: 90 days after the job the cron deletes the photo — gone from the customer's page, its link answers 404, and staff see why; browser-checked

Done 2026-12-27: migration `0065_data_retention` (`booking_offers.distance_m` may be null, `analytics_events.user_id` dropped). `deleteOldData` (`lib/services/retention.ts`) + cron `/api/cron/data-retention` (daily 21:00 UTC = 2:30 IST); `cleanEndedBookings` (`lib/services/ended-bookings.ts`) walks the ended bookings for it and for `chat-cleanup`. The distance no longer goes into the customer's "technician arrived" notification (it would have come out in their data export) nor into the audit row of a staff offer. Staff & roles says "Not signed in" instead of "Never" for someone without a sign-in: expired sign-ins are deleted now. The Play data-safety answers (docs/store/play-listing.md §3) said the customer app collects no location and no e-mail for sign-in; corrected.
Not covered, because the policy gives no period: see P8-L1 (complaint photos, reviews and complaints, in-app notifications, website enquiries).
Tests: `tests/db/820-data-retention` (new), `070-analytics`, `310-notify`, `400-dispatch-queue`, `tests/e2e/data-retention.spec.ts` (new), `booking-funnel.spec.ts`.
Owner, with the next deploy: `pnpm db:migrate`; the hPanel cron; and if the Privacy page is published from the CMS, copy its changed lines there (draft legal text: the lawyer reads it with P8-L1).

**Depends on:** P8-T02, P9-T13 · **Refs:** guides/05 §6, 03 §7

---

### [ ] P8-T12 · 🚀 Public launch gate · `S`
- [ ] M4 criteria met (`04-roadmap.md`)
- [ ] **Zero `[OWNER: …]` placeholders** on any published page; business, GSTIN (if registered) and grievance officer details filled (AC-T24)
- [ ] No placeholder images or test data visible on the public site (dashboard counter = 0)
- [ ] All 6 cities configured with enough approved mechanics per service
- [ ] Support hours and escalation contacts defined
- [ ] Launch announcement ready (owner)
