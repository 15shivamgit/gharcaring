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

- [ ] Validate every input with zod (client + server) and again in the service function (state + permission guards); DB constraints (`NOT NULL`, unique, `CHECK`) as the last line
- [ ] No `dangerouslySetInnerHTML` with user content
- [ ] Security headers via `next.config` / `proxy.ts`: `Content-Security-Policy` (self + Ola + Razorpay + Sentry domains), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: geolocation=(self), camera=(self)`, `X-Frame-Options: DENY` (except Razorpay checkout needs)
- [ ] Webhooks and cron routes verify signatures/secrets (Razorpay HMAC, `CRON_SECRET` header) and are **idempotent**
- [ ] Rate limits (stored in MySQL): OTP send/verify limits; `createBooking` ≤ 5/day/customer; `verifyStartOtp` ≤ 5 attempts; Ola autocomplete debounced
- [ ] Admin accounts: **TOTP MFA required** for role `admin` (Better Auth two-factor plugin, enforced in `requireRole('admin')`) — Phase 8
- [ ] File uploads: allow only image MIME types, re-encoded client-side, random filenames. The server checks the type from the bytes and the per-kind size limit in `lib/files/limits.ts` (avatar 100 KB, photos and partner documents 400 KB). Certificates are photographed too; PDF upload is not supported (P3-T03)
- [ ] Sentry `beforeSend` removes phone numbers, addresses, OTPs and coordinates
- [ ] Dependencies: Dependabot / `pnpm audit` weekly; no abandoned packages

## 5. Privacy & DPDP Act compliance

The **DPDP Act 2023** and **DPDP Rules 2025** (notified 13 Nov 2025; most obligations apply from ~13 May 2027) make GharCare a *Data Fiduciary*. We build compliant from day 1.

| Obligation | How GharCare meets it | Phase |
|---|---|---|
| **Notice** in clear language (English + Hindi), before collecting data | Signup screen shows a short notice (what we collect, why, how long, your rights, grievance contact) + link to the full privacy policy. `profiles.consent_version/consent_at` recorded | 1 (screen) / 8 (final text) |
| **Consent** — free, specific, informed, unambiguous; withdrawable | Explicit checkbox at signup; separate opt-ins for marketing messages and notifications; "withdraw consent / delete account" in Profile | 1 / 8 |
| **Purpose limitation & minimisation** | Collect only: name, phone, addresses, booking data; mechanics also ID documents + payout info; location only during jobs/online | All |
| **Data principal rights** — access, correction, erasure, grievance | Profile edit; "Download my data" (JSON export via admin in v1); delete account → soft delete → anonymise after 30 days (financial records kept as legally required) | 8 |
| **Security safeguards** | This guide: server-side permission checks on every query, TLS, private file storage, access logging, backups (Hostinger + weekly own export) | All |
| **Breach notification** | Incident runbook (§7): inform the Data Protection Board and affected users without delay, per Rules | 8 |
| **Retention limits** | Table below + daily purge job | 4–8 |
| **Grievance officer** | Name/email/phone in the privacy policy and app | Before pilot |
| **Children's data** | Service is for adults (18+); terms state this | Before pilot |

> This guide is engineering guidance, not legal advice. A lawyer must review the privacy policy, terms and partner agreement before the pilot (roadmap items L1–L3).

## 6. Data retention

| Data | Retention | Then |
|---|---|---|
| Live GPS points | Latest point only (`booking_live_location`), overwritten every ~10 s | Deleted when the job ends |
| `mechanic_locations` (last known) | While online + 24 h | Deleted by the `stale-online-mechanics` job (P4-T06) |
| Distance-from-pin values in `booking_events` | 1 year | Payload field nulled |
| Booking photos | 90 days after completion | Deleted from storage |
| Mechanic ID documents | While account active + 90 days after closure (or as required by law) | Deleted |
| Bookings, payments (with the `webhook_events` log), invoices | 8 years (accounting/tax) | Anonymised customer fields after account deletion |
| Push subscriptions | Until unsubscribed or 410 Gone from the push service | Deleted |
| `analytics_events` (no personal data) | 180 days | Deleted (aggregates kept) |
| Admin audit log | 3 years | Archived |
| Verbal consent records (assisted bookings) | As long as the account exists | Deleted with the account |
| Server logs (Hostinger) | Platform defaults (short) | — |
| Deleted accounts | Soft delete → anonymised after 30 days | — |

## 7. Incident response (short runbook)

1. **Detect:** Sentry alert, user report, or anomaly in the Hostinger/app logs.
2. **Contain:** rotate the affected keys, disable the affected feature (feature flag in `app_settings`), revoke sessions if needed.
3. **Assess:** what data, how many users, since when. Preserve logs.
4. **Notify:** as required by the DPDP Rules — the Board and affected users, with what happened, the impact, and what we're doing about it.
5. **Fix & learn:** patch, add a test, write a post-mortem in `docs/` (no blame).
