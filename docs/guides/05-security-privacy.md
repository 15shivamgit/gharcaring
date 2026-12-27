# 05 — Security & Privacy

GharCare handles phone numbers, home addresses, live locations and ID documents. A leak would hurt real people. Treat this guide as mandatory.

---

## 1. Threat model (what we protect against)

| Threat | Example | Main control |
|---|---|---|
| Data leak via API | User A reads user B's bookings by changing an ID | **Every query through `lib/data` with session/ownership checks**, `test:db` permission tests |
| Privilege escalation | Customer makes themself admin; mechanic edits their rating | Role and rating changed only by service functions; admin services check role |
| Fake visits / fraud | Mechanic marks a job done without visiting | Start OTP from the customer + location check |
| Payment tampering | Client sends a lower amount | Amounts computed server-side; Razorpay signature + webhook verification |
| Location stalking | Someone tracks a mechanic or finds a customer's home | Location endpoints check booking party + status (`on_the_way`/`arrived`); latest point only, deleted when the job ends; address only after assignment |
| Document theft | Aadhaar images exposed | Private folder outside `public/`, served only via an authorised route (admin-only for IDs), retention limits |
| Account takeover | OTP brute force, SIM swap | Better Auth OTP rate limits (stored in DB), OTP expiry, admin MFA, session revocation |
| Secrets leak | `DATABASE_URL` or API secret in client bundle | Server-only modules (`import 'server-only'`), env var naming rules, CI secret scanning |
| XSS / SQL injection | Malicious text in issue note | React escaping, no `dangerouslySetInnerHTML`, Drizzle-parameterised queries (no string-built SQL), CSP |

## 2. Data access rules (non-negotiable — ADR-030)

There is no RLS on MySQL, so our own code is the only guard. One missed check = a data leak.

1. **The browser never reaches the database.** No DB credentials or DB URLs in client code. Every read and write goes through server code (Server Components, Server Actions, route handlers).
2. **Every query goes through `lib/data/*` or `lib/services/*`.** Those functions take the session and check role, city scope and ownership *before* touching rows (`requireSession()`, `requireRole('admin')`, `assertBookingParty(session, booking)`). Pages and components never import `lib/db` directly. A query without a permission check is a bug.
3. **Core tables** (`bookings`, `booking_offers`, `estimates`, `payments`, `mechanic_ledger`, `booking_otps`, role columns) are written **only** by service functions in `lib/services/*`. Each runs in a transaction with `SELECT … FOR UPDATE`, validates the state machine, and writes the audit/`booking_events` row in the same transaction.
4. **Scope by owner in the query itself** (`where customer_id = session.userId`), not by fetching and filtering afterwards. Return only the columns the caller may see (e.g. the customer's address only after assignment).
5. **No raw SQL string concatenation.** Drizzle's query builder and `sql` template tag parameterise values. Never interpolate user input into `sql.raw()`.
6. **Least-privilege DB user** where Hostinger allows it: the app user gets data rights only (`SELECT/INSERT/UPDATE/DELETE`); a separate user with DDL rights runs migrations. Confirm in P0-T13.
7. **Tests prove it.** Every permission rule has a `pnpm test:db` test showing: the owner can, another user can't, a signed-out request can't — e.g. "customer A can't read customer B's booking", "a mechanic can't see an unassigned booking's address".
8. **Files** live in a private folder on the hosting disk outside `public/`, served only through an authorised route handler that runs the same ownership check. ID documents are never public.

### Example pattern
```ts
// lib/data/bookings.ts
import 'server-only';
export async function getBookingForViewer(session: Session, code: string) {
  const [b] = await db.select(bookingViewCols).from(bookings)
    .where(and(eq(bookings.code, code), or(
      eq(bookings.customerId, session.userId),
      eq(bookings.mechanicId, session.userId),
    ))).limit(1);
  if (!b && !isAdmin(session)) throw new AppError('NOT_FOUND'); // admins use getBookingForAdmin
  return b;
}
```

## 3. Secrets

| Secret | Lives in | Never |
|---|---|---|
| `DATABASE_URL` (production DB user + password) | Hostinger hPanel env vars (server); GitHub Actions secret only if CI runs remote migrations | In client code, `NEXT_PUBLIC_*`, logs |
| `BETTER_AUTH_SECRET`, `CRON_SECRET` | Hostinger hPanel env vars (server) | In the repo |
| MSG91 auth key | Hostinger hPanel env vars (server) | In the repo |
| Razorpay key secret, webhook secret | Hostinger hPanel env vars (server) | In the client |
| VAPID private key | Hostinger hPanel env vars (server) | In the client |
| Ola Maps key | Public env, **restricted by HTTP referrer/domain** in the Ola console | Unrestricted |

- Enable GitHub secret scanning and push protection.
- Rotate keys if they might have leaked, and right after team-member changes.

## 4. Application security checklist

- [x] Validate every input with zod (client + server) and again in the service function (state + permission guards); DB constraints (`NOT NULL`, unique, `CHECK`) as the last line. Customer / partner actions and route handlers take the session from `getActiveSession()` (a deleted, not-restored account counts as signed out — P8-T05)
- [x] No `dangerouslySetInnerHTML` with user content. Inline JSON (JSON-LD) only through `jsonLdHtml()` (`lib/utils/json-ld.ts`), which escapes `<`, `>`, `&`, U+2028/2029 — CMS text can't end the script element (P8-T05)
- [x] Security headers via `next.config`: `Content-Security-Policy` (`lib/security/csp.ts`: self + Razorpay Checkout + the opt-in Google tag / Meta Pixel; no nonces, so `script-src` keeps `'unsafe-inline'` — ADR-036; `connect-src` adds `https://api.olamaps.io` for the map (P4-T03; MapLibre's worker is served from our origin, so `worker-src` stays `'self'`); error reports go to our own `/api/client-errors`, so Sentry needs no CSP entry — P8-T08), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(self), camera=(self), microphone=(), payment=(self)`, `X-Frame-Options: DENY` + `frame-ancestors 'none'`. Uploaded files are served with their own `sandbox` CSP. Check with securityheaders.com once the domain is live
- [x] Webhooks and cron routes verify signatures/secrets (Razorpay HMAC, `CRON_SECRET` header; constant-time, closed when the secret is unset) and are **idempotent** (webhook: one `webhook_events` row per event id + state checks; crons: re-checked under row locks). Bodies are read with a byte cap (`readTextCapped`), also when chunked
- [x] Rate limits (stored in MySQL): OTP send/verify per IP (Better Auth: 20 sends/h, 10 verifies/15 min; an `x-forwarded-for` with several addresses isn't trusted) **and per phone number** (5 codes/h, 10/day — `lib/auth/otp-limit.ts`); 5 wrong tries end a code, codes expire in 10 min, so at most ~25 guesses/hour per number against 1 000 000 codes; `createBooking` ≤ 5/day/customer; `verifyStartOtp` ≤ 5 attempts; track / lead forms per IP + per code / phone. Our own per-IP keys use the right-most `x-forwarded-for` hop (`clientIp()`, the one the proxy adds). In-memory limiters refuse new keys when full instead of resetting. Ola autocomplete debounced (when maps arrive)
- [ ] Other sign-in methods (P8-T16, ADR-038): WhatsApp OTP shares the phone code's record and limits; e-mail OTP is 6 digits, 10 min, 5 tries, **stored hashed**, limited per IP (Better Auth: 20 sends/h, 10 sign-ins/15 min) and per address (5/h, 10/day); addresses must be ASCII and ≤ 200 characters. Google links to an existing account only when both e-mails are verified. An e-mail / Google identity reaches no data until a mobile number is verified by OTP; it is then attached to that number's account (never to a staff account). Any session for a staff user that doesn't come from the phone OTP or the two-factor endpoints is refused. Identity-only users are deleted after 7 days
- [x] Admin accounts: **TOTP MFA required** for role `admin` (Better Auth two-factor plugin, enforced in `requireRole('admin')`) — P8-T04, see §4.1

### 4.1 Staff two-step sign-in (P8-T04)

- **Who:** every user with role `admin` (all staff roles). Customers and partners never get the step.
- **Enrolment:** the first sign-in with phone OTP opens `/login/two-factor/setup`: an authenticator app (Google Authenticator, Microsoft Authenticator, …) gets a key (typed in, or the `otpauth://` link on a phone), the 6-digit code confirms it, and **10 one-time backup codes** are shown once ("I have saved these" before the code can be sent). Confirming signs the account out everywhere else. Audited `staff.mfa_enrolled`.
- **Sign-in after enrolment:** phone OTP → no session yet; a short-lived (10 min) two-factor challenge → `/login/two-factor`: the 6-digit code, or **Use a backup code** (each works once). 5 wrong codes end the challenge (start again with a new OTP); 10 wrong codes in a row lock the account's second step for 15 minutes (Better Auth two-factor plugin). Device "trust" is not offered.
- **What counts as passed:** a session is marked `session.mfa_verified_at` only when the two-factor plugin created it (code or backup code). A staff session without the mark has no staff access at all: `getSession` loads no staff role, so every permission check, server action and admin API answers as for a non-staff user, and `requireRole('admin')` sends the person to the setup page (or, when the account is already enrolled, asks them to sign out and sign in again).
- **Closed endpoints:** the plugin's browser endpoints for enabling, disabling, the TOTP URI, viewing / regenerating backup codes and e-mail OTP are switched off (`disabledPaths`); enrolment runs only through GharCare's server actions.
- **Recovery** (lost phone and no backup code left): the owner runs `pnpm staff:mfa-reset --phone 98xxxxxxxx` on the server (guides/07). It removes the person's second step and signs them out everywhere; at the next sign-in they enrol again. Audited `staff.mfa_reset`. Before running it, confirm the person's identity by a call to their registered number **and** in person or by video. The Staff management screen (AC-T17) gets the same action for `super_admin`.
- [x] File uploads: allow only image MIME types, re-encoded client-side, random filenames. The server checks the type from the bytes and the per-kind size limit in `lib/files/limits.ts` (avatar 100 KB, photos and partner documents 400 KB). Certificates are photographed too; PDF upload is not supported (P3-T03)
- [x] Error reports (Sentry, P8-T08) are masked before they leave the server: phone numbers, e-mails, coordinates, 6-digit numbers (OTPs, PIN codes) and long tokens; values under personal keys dropped; no query strings (`lib/monitoring/scrub.ts`)
- [x] Dependencies: Dependabot weekly (`.github/dependabot.yml`; TypeScript major updates ignored until typescript-eslint supports TS 7 — the 7.0.2 bump crashed lint, reverted 2026-12-19) and `pnpm audit` (P8-T05: 2 moderate, build/dev tools only — ADR-036); no abandoned packages

## 5. Privacy & DPDP Act compliance

The **DPDP Act 2023** and **DPDP Rules 2025** (notified 13 Nov 2025; most obligations apply from ~13 May 2027) make GharCare a *Data Fiduciary*. We build compliant from day 1.

| Obligation | How GharCare meets it | Phase |
|---|---|---|
| **Notice** in clear language (English + Hindi), before collecting data | Signup screen shows a short notice (what we collect, why, how long, your rights, grievance contact) + link to the full privacy policy. `profiles.consent_version/consent_at` recorded | 1 (screen) / 8 (final text) |
| **Consent** — free, specific, informed, unambiguous; withdrawable | Explicit checkbox at signup; separate opt-ins for marketing messages and notifications (§5.2); "withdraw consent / delete account" in Profile | 1 / 8 |
| **Purpose limitation & minimisation** | Collect only: name, phone, addresses, booking data; mechanics also ID documents + payout info; location only during jobs/online | All |
| **Data principal rights** — access, correction, erasure, grievance | Profile edit; "Download my data" (JSON export via admin in v1); delete account → soft delete → anonymise after 30 days (financial records kept as legally required) | 8 |
| **Security safeguards** | This guide: server-side permission checks on every query, TLS, private file storage, access logging, backups (Hostinger + weekly own export) | All |
| **Breach notification** | Incident runbook (§7): inform the Data Protection Board and affected users without delay, per Rules | 8 |
| **Retention limits** | The table in §6, carried out by daily jobs | 4–8 |
| **Grievance officer** | Name/email/phone in the privacy policy and app | Before pilot |
| **Children's data** | Service is for adults (18+); terms state this | Before pilot |

> This guide is engineering guidance, not legal advice. A lawyer must review the privacy policy, terms and partner agreement before the pilot (roadmap items L1–L3).

### 5.1 Account deletion & data export (P8-T02, FR-A-05)

Customers and partners delete their own account in the app. Both Play Store apps need this, plus a web link for the Data safety form (guides/08). Staff accounts (`role = admin`) can't delete themselves; a super admin removes their staff access instead.

**Delete (soft delete).** Screens: `/app/profile/delete` (customer, linked from Profile) and `/partner/delete-account` (partner, linked from Profile, the application status screen and the wizard's review step; it opens in every application state). The service is `deleteOwnAccount` in `lib/services/account-deletion.ts`.
- The screen explains what happens:
  - You are signed out on every phone.
  - Your name, phone number, photo, addresses and (partners) bank details and documents are erased after **30 days**.
  - Bookings, payments and invoices stay for 8 years without your name (tax law).
  - Signing in again before then restores the account.
- It asks for one tick ("I understand") and a red **Delete my account** button. No second phone OTP: the session already proves who it is.
- **Blocked** (no button; the reason and a link instead):
  - Any booking of yours that isn't `completed` or `cancelled` (customer: your bookings; partner: jobs assigned to you) → `ACTIVE_BOOKING`.
  - A partner whose ledger balance isn't 0 → `BALANCE_OPEN` ("Settle your balance with GharCare first").
  - The service checks both again in its transaction, with the profile row locked.
- **What it does, in one transaction:**
  - `profiles.deleted_at = now`.
  - Partner: offline, and the `mechanic_locations` row deleted.
  - Every `push_subscriptions` row of the user deleted.
  - Marketing opt-ins marked unsubscribed and WhatsApp updates turned off (`whatsapp_opt_in_at` null): consent withdrawn (§5.2).
  - Every Better Auth `session` of the user deleted.
- The action then clears this browser's cookie and the phone's saved start codes and bookings (as sign-out does), and opens `/account-deleted`. That public page says what happens next.
- **Signing in again within 30 days:**
  - The login router (`postLoginPath`) sends a profile with `deleted_at` to `/login/restore`: "Your account is set to be erased on {date}", with **Restore my account** (`restoreOwnAccount` clears `deleted_at`) and **Sign out**.
  - Until it is restored, `requireRole` redirects there and `requireSession` answers `ACCOUNT_DELETED`, so no app screen or action works.
  - An anonymised account can't sign in: its phone number is gone, so the same number signs up as a new user.

**Anonymise (after 30 days).** The Hostinger cron runs daily: `/api/cron/anonymise-deleted-users` → `anonymiseDeletedUsers` (03-data-model §7). It picks profiles with `deleted_at` ≤ now − 30 days and `anonymised_at` null, 50 per run (120 s limit), one transaction each.

| Data | What happens |
|---|---|
| `user` (Better Auth) | `name` "Deleted user", `phone_number` null, `email` `deleted-<id>@deleted.invalid`, `image` null; `session` and `account` rows deleted |
| `profiles` | `full_name` "Deleted user"; `phone` = HMAC-SHA256 of the old number with `BETTER_AUTH_SECRET` (64 hex), so it stays unique and a returning number can still be matched for fraud, but can't be read back; avatar removed; `tags`, `blocked_reason`, `verbal_consent_at/by` cleared (the app consent version and time stay as the record); `anonymised_at` = now |
| `addresses` | `label`, `line1`, `area`, `landmark` emptied, `lat`/`lng` null, soft-deleted. City and PIN stay for reports. Rows stay because bookings reference them |
| `bookings` (as customer) | `address_snapshot` keeps only city and PIN; `issue_note`, `lat`, `lng` null. Status, amounts, events and payments stay |
| `reviews` (as customer) | `comment` null; the stars stay (partners' averages don't change) |
| `complaints` (raised by them, P8-T03) | `description` emptied, `photo_file_ids` [], the photo `files` rows deleted. Category, status, the resolution note and the staff timeline stay |
| `booking_messages` (sent by them, P9-T13, 06 §19.5) | `body` empty, photo and hide reason cleared, `deleted_at` = now; the other side sees "Message deleted". The chat notifications of those bookings (they quote the messages) and their `booking_chat_reads` are deleted |
| `chat_blocks` (P9-T14, 06 §19.6) | Deleted, whichever side they were on |
| `notifications`, `push_subscriptions`, `customer_notes` | Deleted |
| `marketing_subscribers` (user or same phone), `leads` with the same phone (+ their notes) | Deleted |
| `mechanics` (partner) | `bio`, `upi_id`, bank fields null; `mechanic_locations` deleted; `mechanic_documents` rows and their files deleted |
| Files | The avatar, document, complaint and chat photo files are removed from disk after the commit, along with every cached invoice PDF of the customer's bookings (`invoices/{booking_id}/`; a new PDF is made on request with "Deleted user") |
| Kept | `sms_messages` (no text stored), `payments`, `refunds`, `invoices`, `mechanic_ledger`, `booking_events`, `admin_audit_log` (3 years) |

**Data export (DPDP access request).**
- The server action `exportUserDataAction` needs `privacy.requests` and returns the JSON text, which the browser saves as `gharcare-data-<id>-<date>.json` (the export pattern of ADR-033). Rows come from `lib/data/user-data.ts`; `lib/export/user-data.ts` shapes the file and writes the `privacy.export` audit row.
- Contents:
  - account: phone, name, language, consent, created, deleted/anonymised times
  - addresses
  - bookings with their payments, refunds and invoice numbers
  - reviews given
  - complaints raised (category, what they wrote, status, resolution note, times; P8-T03)
  - chat messages they sent (booking code, time, text, photo yes / no, removed by staff or not; P9-T13)
  - whom they blocked in the chat, as booking code and time (P9-T14). Not that someone blocked them: that is the other person's data
  - notifications
  - marketing opt-ins
  - leads with the same phone
  - partners also: application, skills, documents (type and status, no files) and ledger
- Staff notes and the audit log are internal records and are left out.
- Buttons: **Download data (JSON)** on `/admin/customers/[id]` and `/admin/partners/[id]` for staff with `privacy.requests`. The request queue with an SLA timer is AC-T16.
- The profile pages also show the account's deleted / anonymised state.

**Web link for Play.** `/[locale]/delete-account` is a public page. It explains what is deleted and what is kept, with two buttons:
- "I use the GharCare app" → `/login?next=/app/profile/delete`
- "I'm a GharCare partner" → `/login?next=/partner/delete-account`

It also gives the support phone. Its URL goes in the Play Data safety form for both apps.

### 5.2 Message choices & re-consent (P8-T01)

Accepting the privacy notice covers the service itself: OTP, booking / job SMS, in-app notifications. Two more kinds of message need their own consent. Each is a separate, **unticked** checkbox, never a condition for using the app:

| Choice | Who | Text (en) | Stored in |
|---|---|---|---|
| **Offers and tips** (marketing) | Customers | "Send me offers and tips on WhatsApp and SMS" | `marketing_subscribers` row for the phone (`whatsapp`, `sms`; `consent_at`; source `app`), the same table as the website forms (09 §6.7b). Off → `unsubscribed_at` now, `unsubscribed_by` = the user |
| **Updates on WhatsApp** (notifications) | Customers and partners | "Also send my booking updates on WhatsApp" / partners: "Also send my job updates on WhatsApp" | `profiles.whatsapp_opt_in_at` (the time they opted in; null = off). Phase 9 WhatsApp messages (P9-E2) go only to these users; SMS and in-app stay as now |

App push notifications are not on this list: the phone itself asks for that permission, and it is switched per phone in Profile → Notifications (P6-T02).

**Where they are asked** (service `saveMessageChoices` in `lib/services/message-choices.ts`; customers and partners only, staff `FORBIDDEN`; partners never get the marketing box and the service ignores it for them):
- **Sign-up** (`/login/profile`): under the privacy checkbox, saved together with it.
- **Re-consent sheet** (09 §7.3): when the privacy notice or terms change, the sheet that asks the user to agree again also shows both boxes, ticked as they are now (a customer who joined from the contact form sees "Offers and tips" ticked). **I agree** saves the choices and the new version. Every customer and partner is asked once per new version.
- **Profile → Messages from GharCare** (customer and partner profile): the same boxes with **Save**, so consent is as easy to withdraw as to give.

Rules:
- Ticking again keeps the first consent time; unticking and ticking again records a new one.
- Staff unsubscribing a number in Subscribers (AC-T23) shows as unticked in the app.
- Deleting the account (§5.1) withdraws both; anonymisation removes them.
- Choices made by the user aren't written to the audit log (it records staff actions). The proof is the stored time, plus the source `app` on the subscriber row.
- The staff data export (§5.1) includes both. The admin customer page shows both and the partner page shows WhatsApp updates.

## 6. Data retention

| Data | Retention | Then |
|---|---|---|
| Live GPS points | Latest point only (`booking_live_location`), overwritten every ~10 s | Deleted when the job ends |
| `mechanic_locations` (last known) | While online + 24 h | Deleted by the `stale-online-mechanics` job (P4-T06) |
| How far a technician was from the customer's pin: when a job was offered (`booking_offers.distance_m`, `offer_sent`) and at arrival (`arrived`, `flagged`) | 1 year | Erased by the `data-retention` job (P8-T19): `distance_m` null, `distanceM` taken out of the `booking_events` payload (the offer and the event stay with the booking), the technician's `offer_sent` notification deleted. No other row holds it: not the customer's "technician arrived" notification, not the audit row of an offer made by staff |
| Booking photos | 90 days after the booking was completed or cancelled | Deleted by the `data-retention` job: the files on disk, then their rows. The booking page tells staff so |
| Chat messages and photos (P9-T13, 06 §19.5) | 180 days after the booking was completed or cancelled | Deleted by the `chat-cleanup` job, with their photos and notifications |
| Chat blocks: who blocked whom (P9-T14, 06 §19.6) | Until the one who blocked undoes it, or either account is erased | Deleted at once |
| Mechanic ID documents | While the account exists; a deleted account's are erased with it after 30 days (§5.1) | Deleted |
| Bookings, payments (with the `webhook_events` log), invoices | 8 years (accounting/tax) | Anonymised customer fields after account deletion |
| Push subscriptions | Until unsubscribed or 410 Gone from the push service | Deleted |
| `analytics_events` (no personal data: a random id made in the browser, never the user's id) | 180 days | Deleted by the `data-retention` job; the daily sums (`funnel_daily`) are kept |
| Admin audit log | 3 years | Deleted by the `data-retention` job |
| Verbal consent records (assisted bookings) | As long as the account exists | Deleted with the account |
| Server logs (Hostinger) | Platform defaults (short) | — |
| E-mail / Google sign-ins never linked to a mobile number (P8-T16) | 7 days | Deleted by the `purge-location-data` job |
| Sign-ins (`session`: IP address and browser) | Until sign-out, or 90 days after the last use (`expires_at`) | Expired ones deleted by the `data-retention` job (P8-T19); before it they stayed until the account was deleted |
| Sign-in codes (`verification`: mobile number or e-mail) | 10 minutes | Expired ones deleted by Better Auth itself whenever a code is looked up |
| Request counters (`rate_limit`: the key holds the mobile number, e-mail or IP address) | 1 day after the window began (no window is longer), so up to 2 days with a daily job | Deleted by the `data-retention` job (P8-T19). Before it they stayed for good: also the number of an erased account, and of people who never signed up |
| Deleted accounts | Soft delete → anonymised after 30 days | — |
| Database backups (our weekly file on the server and the owner's off-server copies, P8-T09) | 4 weeks, so a deleted account's data is gone from backups at most 4 weeks after it is anonymised | Deleted by the `db-backup` job (server) / by the owner (copies). Hostinger's own backups: its retention (P0-T13). After a restore, deletions made since the backup are done again (`09-ops-runbook.md §7.3`) |

## 7. Incident response (short runbook)

1. **Detect:** Sentry alert, user report, or anomaly in the Hostinger/app logs.
2. **Contain:** rotate the affected keys, disable the affected feature (feature flag in `app_settings`), revoke sessions if needed.
3. **Assess:** what data, how many users, since when. Preserve logs.
4. **Notify:** as required by the DPDP Rules — the Board and affected users, with what happened, the impact, and what we're doing about it.
5. **Fix & learn:** patch, add a test, write a post-mortem in `docs/` (no blame).
