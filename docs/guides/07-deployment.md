# 07 — Deployment & Environments

> Per ADR-030 the pilot runs entirely on **Hostinger Business** web hosting: the Next.js app as a Node.js app deployed from GitHub, MySQL on the same plan. Items marked **(P0-T13)** are confirmed by the Hostinger spike.

## 1. Environments

| Env | Web | Database | Branch | Who uses it |
|---|---|---|---|---|
| Local | `pnpm dev` | MySQL 8.4 in Docker (`pnpm db:up`) | any | Developer |
| Staging | Hostinger Node.js app on `staging.<domain>` | MySQL DB `gharcare_staging` (hPanel) | `main` | Developer, testers, pilot rehearsals |
| Production | Hostinger Node.js app on `<domain>` + `www` | MySQL DB `gharcare_prod` (hPanel) | `production` (until Phase 8 go-live, then `main` → prod after staging check) | Real users |

There are no per-PR preview deployments. Test locally (incl. phone via tunnel) and on staging.

## 2. One-time setup (hPanel)

### MySQL (for each of staging / prod)
1. hPanel → Databases → create the database + user. Save the password in a password manager.
2. If allowed, create two users: an **app user** (SELECT/INSERT/UPDATE/DELETE only) and a **migration user** (DDL). Otherwise one user. **(P0-T13)**
3. phpMyAdmin → SQL → `SELECT VERSION()`; record it. Web hosting runs **MariaDB** (11.8 in Hostinger's own example). CI tests on `mariadb:11.8` and `mysql:8.4`; change the first when the plan has another version. **(P0-T13)**
4. Remote access, for migrations: Databases → the database's **>** → **External connections** → **Allow IP** → the developer machine's address (not "Any IP address"). The host name (`srv….hstgr.io`) is shown there, port 3306. Remove the address again when done.

### Node.js app (for each of staging / prod)
1. hPanel → Websites → **Add website** → **Web app** → pick the domain (staging: the subdomain as a website of its own, or "temporary domain" for the first try) → **Import Git repository** → connect GitHub, giving Hostinger access to this repository only. Build settings: framework Next.js, root directory `web`, Node 24, package manager pnpm, build script **`build:hostinger`**, output `.next`. There is no start command: Hostinger starts Next.js itself.
   - **Not `pnpm build`:** from Next.js 16.3.3 on Hostinger's build servers can't run Turbopack, so the deployed app is built with webpack. The e2e tests in CI run against that same build.
   - Read the **first build log** for two things their pages don't say **(P0-T13)**: that dev dependencies are installed (TypeScript and Tailwind are needed to build), and that the build reaches the database at `localhost`. The build reads the catalog and the CMS from it; "connect ECONNREFUSED" means the build runs on another server, so use the remote host name in `DATABASE_URL`.
   - `NEXT_PUBLIC_…` values are fixed at build time: after changing one, redeploy. The live files are replaced on every deploy.
2. Branch: `main` for staging, `production` for prod. Auto-deploy on push.
3. Env vars in hPanel (see `01-getting-started.md §3`): `DATABASE_URL` (the hPanel DB, app user), `BETTER_AUTH_SECRET`/`BETTER_AUTH_URL`, `UPLOADS_DIR`, `BACKUP_DIR`, `CRON_SECRET`, MSG91 (auth key, OTP template, the status SMS template ids — 05 §3.1), Razorpay, VAPID, Sentry, and on production the Play apps' `TWA_CUSTOMER_SHA256` / `TWA_PARTNER_SHA256` (guides/08 §4). Production values differ from staging values. `CMS_ALLOW_PLACEHOLDERS=on` only on staging (lets the owner publish pages with `[OWNER: …]` gaps there); never on production.
   - Razorpay dashboard (per mode: test for staging, live for production): **Payment capture → Automatic**; **Webhooks → Add** URL `https://<domain>/api/webhooks/razorpay`, a long random secret (= `RAZORPAY_WEBHOOK_SECRET`), events `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed` (05 §6.3).
4. Domains: `<domain>` + `www` (prod), `staging.<domain>` (staging). Each domain runs its own process and counts against the 120-process limit **(P0-T13 measures this)**. HTTPS via the free SSL in hPanel.
5. Private upload folder outside `public/` (e.g. `~/gharcare-files/<env>/`), path set in `UPLOADS_DIR`. Not inside the deploy directory, so redeploys don't wipe it. The same for database backups: e.g. `~/gharcare-backups/<env>/` in `BACKUP_DIR` (§7).
6. Sentry: set `SENTRY_DSN` (and `SENTRY_ENVIRONMENT=staging` on staging). No SDK, no source-map upload (P8-T08). Alerts, uptime monitor and the rest: `09-ops-runbook.md §2`.

### Cron jobs (hPanel → Advanced → Cron Jobs)
- Each job calls `curl -fsS -H "x-cron-secret: $CRON_SECRET" https://<domain>/api/cron/<job>`.
- Jobs: `stale-online-mechanics` (every 5 min, P4-T06), `dispatch` (every minute or the minimum allowed, P4-T07), `unassigned-alert` (every 5 min, P4-T10), `dispatch-future` (daily at 02:30 UTC = 8:00 IST, P4-T10), `purge-location-data` (daily, P5-T01), `send-pending-push` (every 5 min, P6-T03), `booking-reminders` (every 5 min, P6-T05), `broadcasts` (every minute or the minimum allowed, AC-T08), `cms-publish` (every 5 min, AC-T11), `ops-watch` (every 15 min, P8-T08), `report-rollup` (every 15 min, P8-T14), `anonymise-deleted-users` (daily, P8-T02), `plan-reminders` (daily at 04:30 UTC = 10:00 IST, P9-T10), `chat-cleanup` (daily at 20:45 UTC = 2:15 IST, P9-T13), `data-retention` (daily at 21:00 UTC = 2:30 IST, P8-T19), `db-backup` (weekly, Saturday 21:30 UTC = Sunday 3:00 IST, P8-T09), others as tasks add them. The full list with intervals is in 03-data-model §7.
- Each run must finish well within **120 s**; jobs work in small batches. Hostinger's smallest interval is one minute.

### DNS & domain
- Point the apex and `www` to Hostinger (or use Hostinger nameservers). HTTPS is automatic once SSL is issued.
- Add SPF/DKIM if sending email later.

## 2b. Staging, step by step (P0-T13, P0-T10)

**Owner** = in hPanel with your login; **Dev** = from the repo. Nobody sends passwords or keys by chat or e-mail: they go from the password manager straight into hPanel.

1. **Owner:** the Hostinger plan with Node.js apps (India data centre if offered). Note the renewal price.
2. **Owner:** staging website: `staging.<domain>` as a website of its own, or a temporary domain until the domain is bought. Create the database for it (§2 MySQL) and read `SELECT VERSION()`.
3. **Owner:** allow the developer machine's address under External connections. **Dev:** with the remote `DATABASE_URL` set for that one terminal only: `pnpm db:migrate`, `pnpm db:seed`, then `pnpm db:seed --admin <owner's mobile> --name "<Owner>"`.
4. **Owner:** write the env values into a file outside the repo. **Needed:** `NEXT_PUBLIC_SITE_URL` and `BETTER_AUTH_URL` (both the staging https address), `DATABASE_URL` (host `localhost`), `BETTER_AUTH_SECRET`, `CRON_SECRET`, `HEALTH_CHECK_KEY` (§2a step 3 has the command), `UPLOADS_DIR`, `BACKUP_DIR`, both Ola keys, a VAPID pair (`pnpm push:keys`), `SENTRY_ENVIRONMENT=staging`. Razorpay: **test** keys only, or none. **Dev:** `pnpm env:check --target staging --file <that file>` prints key names and reasons, never values.
5. **Owner:** the Node.js app (§2) with those values; deploy. **Dev:** read the build log with the owner (§2 says for what).
6. **Dev:** `HEALTH_CHECK_KEY=… pnpm smoke https://<staging address>`; then §5 by hand on a phone.
7. **Owner:** the cron jobs (§2) with the staging `CRON_SECRET`; `dispatch` first, every minute.
8. **Dev:** record every P0-T13 check in `docs/tasks/phase-0.md` and ADR-030.

Signing in needs one real way to get the code: MSG91 (SMS), or e-mail through Resend (05 §11). Until one works, staging shows the public pages only.

## 2a. Production cutover — the order (P8-T10)

Do it once, on a quiet morning, with staging already passing §5. **Owner** = needs your accounts; **Dev** = can be done with you on a call.

1. **Accounts ready (Owner):** MSG91 with DLT approved (the OTP template and the status SMS templates in 05 §3.1, `REVISIT_APPROVED` too), Razorpay **live** mode activated (KYC done), Ola Maps keys, the domain, a Sentry project, an UptimeRobot account.
2. **Database (Owner in hPanel, §2):** create `gharcare_prod` + its user; note `SELECT VERSION()`.
3. **Env values (Owner + Dev):** write them into a file kept **outside the repo** (e.g. `~/prod.env`, or straight from the password manager). New secrets:
   - `BETTER_AUTH_SECRET`, `CRON_SECRET`, `HEALTH_CHECK_KEY`, `RAZORPAY_WEBHOOK_SECRET`: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`, one run each, all different.
   - VAPID: `pnpm push:keys` (a new pair for production, never the staging pair).
   - Razorpay **live** key id + secret, and `RAZORPAY_LIVE=on`.
   - No `AUTH_TEST_OTP`, no `AUTH_TEST_PHONES`, no `CMS_ALLOW_PLACEHOLDERS`, no `RAZORPAY_API_URL`.
4. **Check the values (Dev):** `pnpm env:check --target production --file ~/prod.env`. It prints key names and reasons only, never a value. **Fix every ERROR**; read the warnings (`scripts/env-check.ts`, `lib/ops/env-check.ts`).
5. **Node.js app (Owner in hPanel, §2):** branch `production`, root `web`, paste the env values, domain + `www`, free SSL.
6. **Migrate + seed (Dev, §3):** `pnpm db:migrate` against the prod database, then `pnpm db:seed` (reference data only: services, areas, settings — no `--demo`), `pnpm db:seed --admin <owner's mobile> --name "<Owner>"`, `--set support_phone=…`. Confirm the rate-card prices with the owner before the seed.
7. **Deploy:** fast-forward `production` to the tested `main` commit and push; wait for hPanel's build.
8. **Cron jobs (Owner in hPanel, §2):** every job in 03 §7 with the production `CRON_SECRET`.
9. **Keys locked to the domain (Owner):** Ola browser key → the domain + `www` only; Razorpay live webhook → `https://<domain>/api/webhooks/razorpay` with the same secret and the four events (§2 step 3); Play Console fingerprints into `TWA_*_SHA256` (guides/08).
10. **Automatic smoke test (Dev):** `HEALTH_CHECK_KEY=… pnpm smoke https://<domain>`. It only reads: pages in both languages, no `[OWNER: …]` placeholder, security headers, http → https, `/api/health` and Integrations health, cron and webhook routes locked (401 / 400, not 503), robots + sitemap on this domain, asset links, manifest and service worker (`scripts/smoke.ts`, `lib/ops/smoke.ts`). Every ✗ must be fixed; a – (skipped) needs a reason.
11. **Manual smoke test (Owner + Dev):** the rest of §5 with real phones — sign in with a real OTP, a real booking end to end with a real technician, a ₹1 live payment refunded from Payments, a push, the map. Then the first-deploy checks (securityheaders.com, `x-forwarded-for`).
12. **Monitoring on (Owner, guides/09 §2):** Sentry DSN, UptimeRobot on `/api/health` and `/api/health/checks?key=…`, the backup folder + first `db-backup` run.
13. Mark P8-T10 done when steps 10 and 11 pass on production. Then the launch gate, P8-T12.

## 3. Release process

1. Merge PRs into `main` → CI passes → Hostinger auto-deploys `main` to staging.
2. Database migrations, **before** the code that needs them:
   - Preferred: `pnpm db:migrate` with `DATABASE_URL` pointing at the staging/prod DB (migration user), from a GitHub Actions workflow (`deploy-db`, manual approval for prod) or the developer machine — needs remote MySQL access.
   - Running it over SSH is no fallback: Hostinger doesn't allow npm commands there.
   - First deploy only: `pnpm db:seed` (idempotent — inserts the catalog, areas and default settings if missing; existing rows are never changed). Confirm the draft rate-card prices with the owner first.
   - First deploy only: create the admin with `pnpm db:seed --admin 98765xxxxx --name "Owner Name"` (the owner's own mobile number). It is the only way to get an admin; the app never lets anyone choose that role. The admin logs in with that number by OTP and accepts the privacy notice once. Re-running it is safe (`Admin exists`). A customer number is promoted; a technician number is refused. At that first login the admin also sets up two-step sign-in (an authenticator app + 10 backup codes, guides/05 §4.1) — keep the backup codes offline (printed, in a safe place).
   - Staff member lost their phone and has no backup code left: after checking who they are (guides/05 §4.1), run `pnpm staff:mfa-reset --phone 98765xxxxx` with `DATABASE_URL` of that environment. They set up two-step sign-in again at their next login.
   - Staff roles (AC-T01, 09 §2): this admin is a `super_admin`, with every permission in every city. Migration 0021 made every admin that already existed a `super_admin` too.
     - Until the Staff page exists (AC-T17), give someone else a narrower role in phpMyAdmin.
     - First they log in once as a customer, so they have a profile. Then run:
       ```sql
       UPDATE profiles SET role = 'admin' WHERE phone = '+919876543210';
       INSERT INTO staff_members (user_id, staff_role, cities)
         SELECT id, 'ops_agent', JSON_ARRAY('Begusarai') FROM profiles WHERE phone = '+919876543210';
       ```
     - The roles are `ops_manager`, `ops_agent`, `field_agent`, `finance` and `content_editor`. `JSON_ARRAY()` with no cities means every city.
     - To turn someone off: `UPDATE staff_members SET is_active = 0 WHERE user_id = …`. This takes effect on their next page load.
   - Set the support number once it is known (PARKING-LOT Q6): `pnpm db:seed --set support_phone=+9198765xxxxx`. Add `--set support_whatsapp=+91…` only if WhatsApp uses a different number. Until a number is set, the help sheet offers only the FAQ and the website's WhatsApp button stays hidden. The site picks the new value up within an hour, or straight away after a restart.
3. Smoke-test staging (checklist §5).
4. Promote to production: fast-forward `production` to the tested `main` commit (prod DB migrated first).
5. Watch Sentry and the Web Vitals report for 30 min.

**Migration rule:** migrations must be **backward compatible** with the currently deployed web version (add columns as nullable first, backfill, then enforce in a later migration). This keeps deploys safe even though code and schema don't switch at the same instant.

## 4. Rollback

- **Web:** hPanel → redeploy the previous commit, or reset the `production` branch to the last good commit and push.
- **Database:** never "down-migrate" in production. Write a forward fix migration. For data disasters, restore a backup into a new database first, verify, then switch `DATABASE_URL`.
- **Service worker:** each build is versioned. If a bad SW ships, deploy a fix — Serwist's `skipWaiting` + `clientsClaim` update clients on the next load.

## 5. Smoke test checklist (staging and after each prod deploy)

First run the automatic part: `HEALTH_CHECK_KEY=… pnpm smoke https://<domain>` (§2a step 10). Then by hand:


- [ ] Home page loads; Lighthouse mobile ≥ 90
- [ ] Login with OTP (test number on staging, real number on prod)
- [ ] Create a booking → visible in admin
- [ ] Partner: go online / offline
- [ ] Push notification received (once Phase 6 is shipped)
- [ ] Map loads on the address picker (once Phase 4 is shipped)
- [ ] No new Sentry errors
- [ ] **First deploy only (P8-T05, ADR-036):** securityheaders.com on the domain shows CSP, nosniff, Referrer-Policy, Permissions-Policy and X-Frame-Options (grade A expected; the CSP note about `'unsafe-inline'` is accepted); the browser console shows no "Refused to …" CSP errors on home, login, booking and Pay online
- [ ] **First deploy only:** the proxy appends the visitor's address to `x-forwarded-for` (send a request with `X-Forwarded-For: 1.2.3.4` and check in a temporary log line that the right-most entry is your real IP) — the per-IP limits rely on it

## 6. Monitoring & alerts

Setup steps, drills and what to do per alert: `09-ops-runbook.md`.

| What | Tool | Alert to |
|---|---|---|
| App errors (server + browser, masked; no SDK — P8-T08) | Sentry (alert rules: new issue, error spike) | Email + phone (Sentry app) |
| Web Vitals regressions | `web-vitals` beacon → admin report | Weekly review |
| Plan limits (CPU, RAM, processes, entry processes, 503s) | hPanel resource usage | Weekly review; act at 80% (ADR-030 Supabase triggers) |
| DB size (3 GB limit), slow queries | hPanel / `information_schema` query in an admin report | Monthly review; alert at 2.4 GB |
| Unassigned bookings > 10 min | In-app admin alert + push to ops (from the `unassigned-alert` cron) | Ops phone |
| Technician not on the way 30 min into the slot | Push to admins + dashboard activity (from the `booking-reminders` cron) | Ops phone |
| Uptime | Free uptime monitor (e.g. UptimeRobot) on `/api/health` (503 when the database is down or slow) | Ops phone |
| Anything red on Integrations health (a cron stopped or failed, SMS stuck, Razorpay webhook secret, DB size, maps errors) | Cron `ops-watch` → `ops_alert` push to staff with `settings.edit`; and the uptime monitor's second check `/api/health/checks?key=…` (503 while anything is red — works even when crons stop) | Ops phone |
| Vendor usage (Ola Maps, MSG91 balance, Razorpay) | Each vendor's own alerts / budget e-mails (guides/09 §2) | Owner e-mail |

## 7. Backups & data safety

- **Hostinger's own backups** (daily, kept 7 days, or weekly, kept 7 weeks; check which our plan has **(P0-T13)**): hPanel → Files → Backups. They cover the files (the app, `UPLOADS_DIR`, `BACKUP_DIR`) and the databases. Confirm there that they exist and how far back they go, and keep the upload and backup folders inside the home folder they cover.
- **Our own weekly export** (P8-T09, as built): cron `db-backup` → `/api/cron/db-backup` (`lib/backup/*`). No `mysqldump` needed: the app reads every table inside one consistent snapshot (REPEATABLE READ, so the tables agree with each other while bookings keep coming in) and writes `gharcare-<UTC time>.sql.gz` into `BACKUP_DIR` (folder `0700`, file `0600`, written as `.part` and renamed when complete). Backups older than 4 weeks are deleted, except the newest. The run shows on Integrations health like every cron; a backup that is late (> 10.5 days) or failed goes red and `ops-watch` alerts (`09-ops-runbook.md`). The answer gives only the file name, size and counts, never the path.
  - **The file:** plain SQL — `SET` lines, then per table its `CREATE TABLE` and `INSERT`s of up to 500 rows (~256 KB), one statement per line; generated columns are left out (the database computes them again); views aren't included (there are none). It has **no `DROP` statements**: loading it into a database that already has the tables fails instead of wiping them. The last lines are `-- manifest {…}` (every table's row count) and `-- end`; a file without them is cut off.
  - **By hand:** `pnpm db:backup [--dir <folder>]` (SSH on the server, or locally against `DATABASE_URL`).
  - **Size:** the run must finish within 120 s. The dev database (3 MB gzip, 110 k rows) takes ~13 s locally. If Integrations health shows the job "slow" or it fails on time as the data grows, switch to a `mysqldump --single-transaction` cron over SSH if Hostinger allows it (P0-T13).
- **Off the server, weekly:** the owner downloads the newest backup (hPanel → File Manager → `BACKUP_DIR`, or SFTP) to a computer with disk encryption (BitLocker / FileVault), and keeps the last 4 there. The file holds personal data (names, phone numbers, addresses): never e-mail it, never put it in a shared or public folder, delete copies older than 4 weeks. Chosen over a GitHub Actions pull, which would need a server login stored in GitHub.
- **Restore drill** (before launch, then monthly): `09-ops-runbook.md §7`. `RESTORE_DATABASE_URL=… pnpm db:restore-drill [--file …]` loads a backup into a **new, empty** database (refuses one with tables, and the app's own `DATABASE_URL`), compares every table's row count with the manifest and prints the time it took and a line for the drill log.
- **Real restore** (data lost or damaged): `09-ops-runbook.md §7`.
- Uploaded files: mechanic documents are re-uploadable; booking photos are non-critical; invoice PDFs are made again on download. Hostinger's file backups cover `UPLOADS_DIR`.

## 8. Cost control

- One Hostinger Business plan covers app + DB. Usage alerts on for Ola Maps, MSG91, Razorpay.
- Restrict map API keys by domain and set daily quotas in the provider console.
- Review at the end of each month: plan resource usage, DB size, Maps calls, SMS count. If limits are close, see the "Moving to Supabase later" triggers in ADR-030.
