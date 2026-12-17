# Phase 1 — Login (Phone OTP), Profiles & Addresses

**Goal:** users log in with their mobile number and OTP, choose a role, complete their profile and save addresses.
**Estimate:** 5–7 days
**Specs:** FR-A-01…04, FR-C-02 (`01-requirements.md`) · `03-data-model.md` (profiles, addresses) · ADR-005, ADR-030 (Better Auth) · `guides/05` (consent, §2 data access)

---

### [x] P1-T01 · Profiles table, roles & helpers · `M`
**Steps:**
- Install **Better Auth** with the phone-number plugin and the Drizzle (MySQL) adapter; add its tables (`user`, `session`, `verification`, …) to `lib/db/schema/` (ADR-030).
- Migration `create_profiles`: `role` enum column, table `profiles` (see data model), `updated_at` (`ON UPDATE CURRENT_TIMESTAMP`).
- Better Auth `databaseHooks.user.create.after` → inserts `profiles(id, phone)`.
- `lib/auth/session.ts`: `getSession()`, `requireSession()`, `isAdmin(session)`, `currentRole(session)` (server-only).
- `lib/data/profiles.ts`: get/update own profile (excluding `role`, `phone`); admin list all.
- Service `setRole(session, role)` (`lib/services/profiles.ts`): allowed once, only `customer` or `mechanic`. When the role is `mechanic`, also create a `mechanics` row (status `draft`) — **the `mechanics` table comes in P2-T02, so add that part there**.
- `test:db` tests: self-access ok; other users denied; `setRole` twice fails; `setRole('admin')` fails.

**Done when:**
- [x] Migration applies cleanly; `pnpm test:db` passes

> Done 2026-12-02. Migration `0001_auth_profiles` (Better Auth tables + `profiles`). `pnpm test:db`: 17 tests, including the real Better Auth flow (send OTP → verify test OTP → user + session + profile created by the hook), wrong OTP / non-Indian number rejected, own vs other vs staff access, `.strict()` profile updates (no `role`/`phone`), `setRole` once / never admin / parallel calls → exactly one wins. Also checked over HTTP: `/api/auth/phone-number/send-otp` + `/verify` set the `gharcare.session_token` cookie. Code: `lib/auth/{config,session,actor,phone,test-otp}.ts`, `lib/data/profiles.ts`, `lib/services/profiles.ts`, `app/api/auth/[...all]/route.ts`. Test OTP rules: `AUTH_TEST_OTP` (dev), production only with `AUTH_TEST_PHONES`.

**Depends on:** P0-T04 · **Refs:** 03-data-model §3 profiles, guides/05 §2

---

### [~] P1-T02 · Phone OTP sending → MSG91 (Better Auth `sendOTP`) · `M`
**Steps:**
- Better Auth phone plugin `sendOTP({ phoneNumber, code })` → `lib/sms` `sendOtp(phone, otp)` interface → MSG91 OTP/flow API with the DLT template ID (server-only).
- Env vars (hPanel / `.env.local`): `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`.
- OTP settings: 6 digits, 10 min expiry, max verify attempts; send/verify rate limits per phone and IP stored in MySQL.
- The DLT SMS template must end with the WebOTP line `@<domain> #<code>` (e.g. `@gharcare.in #123456`) so Android Chrome can fill the OTP automatically (the verify screen already listens via the WebOTP API, P1-T03).
- Development uses a fixed test OTP (`123456`) and never calls MSG91. Staging uses MSG91 once DLT is approved (until then, the test OTP on staging too, behind an env flag).

**Done when:**
- [x] Unit test for the MSG91 request building and error handling; `test:db` test for the rate limit
- [!] On staging with real credentials: a real phone receives the OTP within 10 s *(may be blocked on DLT approval — mark `[!]` if so and continue)* — **blocked: no MSG91 account / DLT yet (owner, budget)**

> **Code done (2026-12-17, with P8-T06):** `sendOtpSms` (`lib/sms/index.ts`) sends the sign-in code through MSG91's Flow API with the DLT OTP template (`MSG91_AUTH_KEY` + `MSG91_TEMPLATE_ID`, variable `otp`, read at request time by `readOtpSmsConfig`), reusing the status-SMS client (`lib/sms/msg91.ts`, 10 s timeout). It runs after the per-number limit (5 / hour, 10 / day, P8-T05, `test:db` 560) on top of Better Auth's per-IP limit. Not set up or refused by MSG91 → 503 with `SMS_NOT_CONFIGURED` / `SMS_SEND_FAILED`, shown as "We couldn't send the OTP"; the log never holds the number or the code. Unit tests: `lib/sms/index.test.ts`, `config.test.ts`. **Owner, when there's budget:** MSG91 account → DLT entity, header and the OTP template (05 §3, with the WebOTP last line) → put the two values in hPanel → on staging, sign in with a real phone (this item). Until then real numbers can't sign in; development and e2e use the test OTP.

**Depends on:** P0-T10, P0-T11 (DLT) · **Refs:** 05-external-services §3

---

### [x] P1-T03 · Login screens: phone → OTP · `M`
**Steps:**
- `/[locale]/login`: `+91` prefix, 10-digit input (zod: `^[6-9]\d{9}$`), "Send OTP" button (loading state).
- `/[locale]/login/verify`: `OtpInput` (6 boxes, paste, `autocomplete="one-time-code"`, WebOTP API on Android Chrome), resend after a 30 s countdown, "Change number".
- Error states: invalid number, wrong/expired OTP, too many requests (translated).
- `?next=` param to return the user to where they came from (e.g. a booking page).

**Done when:**
- [x] Login works with test numbers locally; errors are shown for wrong OTP and rate limits
- [x] Keyboard-accessible; works at 360 px; hi + en

> Done 2026-12-02. `/[locale]/login`, `/login/verify`, `/login/continue` (post-login router: role → profile → safe `?next=` or the role's home; role/profile pages come in P1-T04). The number is kept in `sessionStorage`, never in the URL. OTP = one real input drawn as 6 boxes (`one-time-code` autofill, paste, screen readers) + WebOTP. Plain `fetch` to Better Auth (no auth SDK in the bundle); errors mapped to translated messages incl. 429 with `X-Retry-After`. Header got a Login link. Playwright `tests/e2e/login.spec.ts` (10/10, mobile + desktop): invalid number, wrong OTP, test OTP login keeps `?next=`, httpOnly session cookie, Hindi keyboard-only flow, change number, 360 px. The e2e server runs with `AUTH_TEST_PHONES=+9199999*` and `AUTH_RATE_LIMIT=off`.

**Depends on:** P1-T01, P0-T06 · **Refs:** 08-screens §1.2, guides/03 §9

---

### [x] P1-T04 · Role select & profile completion (with consent) · `M`
**Steps:**
- `/login/role` (first login only): two big cards → `setRole`. If the user came from a booking link, the role is set to customer automatically.
- `/login/profile`: full name + consent checkbox (short notice text hi/en + link to the privacy page placeholder). Saves `consent_version` and `consent_at`.
- Post-login router: no role → role page; no name → profile page; customer → `/app`; mechanic → `/partner/onboarding` or `/partner`; admin → `/admin`.

**Done when:**
- [x] A new user can't reach `/app` or `/partner` without a role, name and consent
- [x] Returning users skip these steps

> Done 2026-12-02. `/login/role` (two submit-button cards → `chooseRoleAction` → `setRole`), `/login/profile` (name + consent → `saveProfileAction`, stores `CONSENT_VERSION` from `lib/legal/consent.ts` + `consent_at`), placeholder `/privacy` page. Coming from `/services/*` or `/app/*` sets the role to customer automatically in the continue router (`isCustomerIntent`). Server actions return the submitted values so React 19's post-action form reset doesn't wipe the typed name (bug found by e2e). To meet "can't reach /app or /partner", the P1-T05 guard was built here: `requireRole(role, locale)` + `<RoleGate>` inside `<Suspense>` in the app/partner/admin layouts, and the `proxy.ts` cookie-presence redirect with `?next=`. Playwright `onboarding.spec.ts` + updated smoke/login specs: 32/32 (workers limited to 2 — more caused timeouts on this machine).

**Depends on:** P1-T03 · **Refs:** FR-A-02, guides/05 §5

---

### [x] P1-T05 · Route protection & session handling · `S`
**Steps:**
- Implement `requireRole(role)` (server): reads the session + profile; redirects to login or the correct home.
- Use it in the customer, partner and admin layouts.
- Sign out (clears the session, goes to home). Better Auth session cookie is checked server-side; `proxy.ts` only does a cheap cookie-presence redirect (real checks stay in `requireRole`).

**Done when:**
- [x] A customer visiting `/admin` is redirected; a logged-out user is sent to login with `?next=` *(built in P1-T04)*
- [x] Playwright test covers the redirects *(smoke + onboarding specs)*
- [x] Sign out (clears the session, goes to home)

> Done 2026-12-02. `signOutAction` (`lib/actions/auth.ts`) calls Better Auth `signOut` (session row deleted, cookies cleared via `nextCookies()`) and redirects to `/{locale}`. `<SignOutButton>` is a plain form (works without JS): on the customer/partner profile and in the admin header. Playwright `profile.spec.ts` checks the cookie is gone and `/app` redirects to login afterwards.

**Depends on:** P1-T04 · **Refs:** 02-architecture §5

---

### [x] P1-T06 · Customer profile screen · `M`
**Steps:**
- `/app/profile`: name (edit), phone (read-only), avatar upload (crop to square, compress to WebP, stored in the private upload folder, served via `/api/files/[id]` (03-data-model §6); only the owner can replace it), language preference (saved to `profiles.preferred_locale` + cookie), links (help, privacy, terms), sign out.
- The same component is reused later for the partner profile basics.

**Done when:**
- [x] Avatar upload works and is under 100 KB; language preference persists across devices after login

> Done 2026-12-02. Migration `0002_files` (`files` table + FK `profiles.avatar_file_id` → `files`, on delete set null). Browser centre-crops to 512 px and steps WebP quality down until ≤ 100 KB (`lib/files/compress.ts`; JPEG fallback for Safari, which can't encode WebP). `setAvatar` (`lib/services/files.ts`) checks type from the bytes + size, writes to `UPLOADS_DIR` first, then moves the pointer under a row lock and deletes the old row/file. `GET /api/files/[id]` applies per-kind read rules (`lib/data/files.ts`): avatars public + `immutable`, other kinds owner/staff only with `private, no-store`, unknown or forbidden → 404. Language: profile buttons save `preferred_locale` + cookie; the top-bar toggle in the signed-in apps also saves it; onboarding stores the language used; after login an onboarded user lands in their saved language (`postLoginPath`). Placeholder `/terms` and `/contact` (help) pages. `ProfileSettings` is already reused on `/partner/profile`. Tests: `test:db` 26, unit 45, Playwright 38/38 (worst-case noisy 1600×1200 photo → 85.6 KB WebP).

**Depends on:** P1-T05 · **Refs:** FR-A-03, FR-A-04

---

### [x] P1-T07 · Addresses table · `S`
**Steps:**
- Migration `create_addresses` (the `lat`/`lng` `DECIMAL(9,6)` columns exist but are nullable until Phase 4), with a single default per user (enforced in `lib/data/addresses.ts`: setting a default clears the old one in the same transaction).
- `lib/data/addresses.ts`: owner CRUD; admin read. `test:db` tests (another user can't read/edit).

**Done when:**
- [x] `pnpm test:db` passes

> Done 2026-12-03. Migration `0003_addresses` (soft delete via `deleted_at`, since bookings will point at addresses). `lib/data/addresses.ts`: `listOwnAddresses`, `getAddress` (owner or staff; others get NOT_FOUND), `getDefaultAddress`, `listAddressesForUser` (staff), `createAddress` (first one = default, optional `makeDefault`), `updateAddress`, `setDefaultAddress`, `deleteAddress` (default passes to the newest remaining). Each write locks the owner's profile row. Shared zod schema `lib/validation/address.ts` (+ field → error-key mapping for the P1-T08 form). Tests: unit 54, `test:db` 37 (incl. parallel set-default, 20-address limit, other user / staff cases).

**Depends on:** P1-T01 · **Refs:** 03-data-model §3 addresses

---

### [x] P1-T08 · Address list & form (no map yet) · `M`
**Steps:**
- `/app/addresses`: list cards (label, line1, area, city), set default, edit, delete (confirm dialog).
- `/app/addresses/new` and `/[id]/edit`: label chips (Home / Office / Other + custom), line1, area, landmark, city (select from service cities + Other), pincode (6 digits). Shared zod schema.
- Reusable `AddressPicker` sheet (for the booking flow in Phase 2).

**Done when:**
- [x] Create/edit/delete/default work with validation messages in hi/en
- [x] Empty state shows "Add your first address"

> Done 2026-12-03. `/app/addresses` (cards: label + Default badge, line1, area · landmark, city + PIN; set default, edit, delete with a confirm sheet), `/app/addresses/new` (`?next=` returns to the caller, for the booking flow) and `/[id]/edit` (someone else's id → not found). Form: label chips Home / Office / Other + custom name, city select from `CITIES` + "Other city" (stored as the English name, shown in the page language — `lib/address/display.ts`), PIN accepts spaces; server-side validation with the shared zod schema, one hi/en message per field, typed values kept after an error. Linked from the profile ("Saved addresses"); the Profile tab stays active on address pages. `AddressPicker` (`components/address/address-picker.tsx`): chosen address + "Change" → sheet of radio cards + "Add new address", submits a hidden `addressId` (component tests). `components/ui/sheet.tsx` = native `<dialog>` bottom sheet. Build fix: with an unknown route param (`[id]`), `usePathname()` is request data, so `LanguageToggle` and `BottomNav` now read it inside `<Suspense>` (prerendered fallback without the path). Tests: unit 61, `test:db` 37, Playwright 42/42 (note: Next keeps recently visited pages mounted but hidden, so e2e locators filter `visible: true`).

**Depends on:** P1-T07, P1-T05 · **Refs:** FR-C-02, 08-screens §1.3

---

### [x] P1-T09 · E2E: login → role → profile → address · `S`
**Done when:**
- [x] A Playwright test covers the full first-time flow with a test number and runs in CI *(first CI `e2e` run green on `c389ef3`, 3 min)*

> `tests/e2e/first-time.spec.ts`: home → Login → phone → test OTP → role → name + consent → app → Profile tab → Saved addresses → first address (default) → fresh browser login lands straight in `/app` with the address kept. CI: new `e2e` job in `.github/workflows/ci.yml` (MySQL service → migrate → build → Chromium → `pnpm test:e2e`, traces on failure).
> Bug found by the first CI run (flaky "Hindi, keyboard only" test): pressing Enter on the phone step before hydration submitted the form natively as `GET /login?phone=…`, putting the number in the URL (history, server logs). Fix: the Send OTP button is disabled until hydrated (`lib/hooks/use-hydrated.ts`; a disabled default button also blocks Enter) and the input has no `name`. Regression test runs with JavaScript disabled. Playwright 46/46.

**Depends on:** P1-T08 · **Refs:** guides/06 §2
