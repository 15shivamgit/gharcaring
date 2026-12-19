# 09 · Ops runbook

What watches the live site, how to set the alerts up once, and what to do when one fires. For whoever runs GharCare day to day (the owner or an ops manager). Deployment itself is in `07-deployment.md`; a data breach is handled as in `05-security-privacy.md` (incident response).

## 1. What watches what

| Watch | What it catches | Where the alert goes |
|---|---|---|
| **Uptime monitor → `/api/health`** (every 5 min) | The site is down, or the database is down or slow (the check answers 503 after 2 s) | Ops phone (monitor's app) |
| **Uptime monitor → `/api/health/checks?key=…`** (every 15 min) | Anything red on **Admin → Integrations health**: a cron job that stopped, failed or got stuck; SMS stuck or failing; Razorpay without its webhook secret; database over the size limit; many map errors. Works even when the cron jobs themselves have stopped | Ops phone |
| **Cron `ops-watch`** (every 15 min) | The same red lines, as a push (`ops_alert`, "Something needs attention") to every active staff member with `settings.edit`. Opens Integrations health. The same list again after 6 hours at most; a new problem at once | Staff phones with notifications on |
| **Sentry** | App errors on the server and in browsers, masked (no phone numbers, addresses, OTPs or locations) | Sentry app + e-mail |
| **Unassigned bookings, technician not started** | Booking alerts (P4-T10, P6-T05) | Admin push |
| **Vendors' own alerts** | Ola Maps spending, MSG91 balance, Razorpay issues | Owner e-mail |
| **hPanel resource usage** | Plan limits: CPU, RAM, processes, entry processes, 503s; disk | Weekly look (§5) |
| **Cron `db-backup`** (weekly, P8-T09) | Its own run: a backup that is late or failed turns its line on Integrations health red, so `ops-watch` and monitor 2 alert | Ops phone; restore drills in §7 |

## 2. One-time setup (per environment: staging first, then production)

1. **Sentry** (free plan is enough): create an organisation and a project (platform "JavaScript / Next.js"). Copy the **DSN** (Settings → Client Keys) into hPanel env `SENTRY_DSN`; on staging also `SENTRY_ENVIRONMENT=staging`. Restart the app.
   - Alerts → Create alert → **Issues**: "A new issue is created" → notify by e-mail and mobile push. Second rule: "Number of events in an issue is more than 50 in 1 hour" (a spike).
   - Install the Sentry app on the ops phone and sign in.
   - Check: open `https://<domain>/en/this-page-does-not-exist` does **not** alert (a 404 isn't an error). A real test error is in §3.
2. **Uptime monitor** (UptimeRobot free, or Better Stack free):
   - Monitor 1: HTTP(s), `https://<domain>/api/health`, every 5 min, alert when it isn't 200.
   - Make a key: `openssl rand -hex 24` (or any 48 random letters and digits) → hPanel env `HEALTH_CHECK_KEY`. Never reuse `CRON_SECRET`.
   - Monitor 2: HTTP(s), `https://<domain>/api/health/checks?key=<that key>`, every 15 min, alert when it isn't 200.
   - Alert contact: the monitor's mobile app (push) on the ops phone, plus e-mail. (SMS alerts usually cost money; the app push is free.)
3. **Cron `ops-watch`** in hPanel → Cron Jobs, every 15 minutes, like the other jobs (`07-deployment.md`):
   `curl -fsS -H "x-cron-secret: $CRON_SECRET" https://<domain>/api/cron/ops-watch`
   And **`db-backup`** once a week (Saturday 21:30 UTC = Sunday 3:00 IST), after setting `BACKUP_DIR` (e.g. `~/gharcare-backups/<env>`) in hPanel env:
   `curl -fsS -H "x-cron-secret: $CRON_SECRET" https://<domain>/api/cron/db-backup`
   Run it once by hand: it answers the file name, size, table and row counts.
4. **Push on the ops phone:** sign in to the admin console on that phone as a super admin (or a role with Settings), and allow notifications when asked.
5. **Vendor alerts:**
   - Ola Maps console: set a monthly budget / usage alert e-mail.
   - MSG91: turn on the low-balance e-mail (when MSG91 is bought).
   - Razorpay: Dashboard → Settings → Webhooks: the webhook's "alert e-mail on failure" is on; account e-mail checked.
   - Hostinger: the account e-mail gets plan / renewal / abuse notices — keep it read.

## 3. Drills (the "Done when" of P8-T08 — do on staging, write down the date)

1. **Site down:** in hPanel stop the staging Node.js app (or change `DATABASE_URL` to a wrong password and restart). Within ~5 minutes the uptime monitor should alert the ops phone. Start it again / put the value back; the monitor sends "up". Note the time between stopping and the alert.
2. **Something red:** in hPanel pause the staging `cms-publish` cron. After ~10 minutes Integrations health shows it red ("late"); within the next 15 minutes the ops phone gets the `ops_alert` push and monitor 2 alerts. Turn the cron back on.
3. **Sentry:** in the browser console on any staging page run `setTimeout(() => { throw new Error("Sentry drill") })`. The error shows in Sentry within a minute (environment "staging") and the "new issue" alert arrives.
4. Record each drill (date, how long until the alert) at the end of this file.

## 4. When an alert fires

| Alert | First look | What to do |
|---|---|---|
| `/api/health` down, body says `"db":"down"` | hPanel → Databases: is MySQL up? Resource usage: CPU / entry processes at the limit? | Wait 2–3 minutes (Hostinger restarts). Still down: restart the Node.js app in hPanel. Database down for > 15 min: Hostinger support chat. Tell customers on WhatsApp if bookings are affected. |
| `/api/health` down, no answer at all | hPanel → Node.js app status, resource usage (processes 120 limit, RAM) | Restart the app. If it keeps stopping: check the app log in hPanel for the error, and Sentry. A deploy just went out → roll back (`07-deployment.md` §4). |
| Many **503**s / slow site | hPanel resource usage: entry processes, CPU | Usually a traffic spike or a stuck job. Restart the app. Repeated weekly → time to look at the upgrade triggers (ADR-030). |
| `ops_alert`: **cron <job>** late / never | hPanel → Cron Jobs: is the job there, enabled, with the right secret? Its last output | Run it once by hand with the curl line; fix the schedule. `dispatch` late means offers aren't going out — assign bookings by hand in Dispatch until fixed. |
| `ops_alert`: **cron <job>** failed / stuck | Integrations health shows the last error | Note the error, run the job once by hand. Keeps failing → Sentry for the stack, then a developer. |
| `ops_alert`: **SMS** | Integrations health: failures in 24 h, oldest waiting | MSG91 balance and DLT templates; MSG91 dashboard for the error. While SMS is down, call customers for urgent updates. |
| `ops_alert`: **Razorpay** | Keys / webhook secret set? Last webhook time | Put the webhook secret in hPanel env and restart. Payments made meanwhile are fetched when the customer opens the booking. |
| `ops_alert`: **database** size | Integrations health size; hPanel database size (3 GB limit) | Ask a developer to check the biggest tables (analytics events, location points are purged by cron — is `purge-location-data` running?). Near the limit → ADR-030 upgrade trigger. |
| `ops_alert`: **maps** errors | Ola Maps console: key valid, quota, billing | Fix the key / billing. Address search falls back to typing; bookings still work. |
| **Sentry**: new issue | Which page, how many users, when it started | Right after a deploy → roll back. One user, odd browser → note it and move on. Personal data is masked; never paste a customer's details into Sentry comments. |
| **Push alerts not arriving** | Phone notification settings; the staff member signed in on that phone | Turn notifications on again in the admin console (the bell). `send-pending-push` cron running? |

After any outage longer than 30 minutes: write two lines here (what happened, what fixed it), and tell affected customers/technicians.

## 5. Regular checks

- **Weekly (Monday):** copy the newest backup off the server (§7.1); Integrations health all green; hPanel resource usage (CPU, RAM, processes, entry processes, 503 count) — act at 80 % of any limit (ADR-030); Sentry issues of the week (resolve or assign); Web Vitals report.
- **Monthly:** database size (alert at 2.4 GB of 3 GB); a restore drill (§7.2) and Hostinger's backups still listed in hPanel; vendor bills match usage; staff list (Admin → Staff & roles) — remove people who left.

## 6. Drill log

For a restore drill, "Alert after" is the time the restore took (`pnpm db:restore-drill` prints the whole line).

| Date | Environment | Drill | Alert after | Notes |
|---|---|---|---|---|
| 2026-12-20 | local (dev database, rehearsal) | restore of the 2026-12-19 backup | 53.1 s | 68 tables, 110714 rows, counts match; `CHECKSUM TABLE` equal on all 68 tables. Backup: 3.1 MB, 12.9 s. Not yet a staging/production backup |

## 7. Backups & restore (P8-T09)

How backups are made is in `07-deployment.md §7`. Two kinds exist: **Hostinger's own** (hPanel → Files → Backups) and **ours**, a weekly `gharcare-<time>.sql.gz` in `BACKUP_DIR` kept for 4 weeks. Both hold personal data: treat a backup file like the database itself.

### 7.1 Weekly copy off the server (Monday)
1. hPanel → File Manager → the `BACKUP_DIR` folder (or SFTP). Download the newest `gharcare-….sql.gz`.
2. Keep it on a computer with disk encryption on (Windows BitLocker / macOS FileVault), in one folder. Keep the last 4, delete older ones. Never e-mail it or put it in a shared or public folder.
3. No new file this week? Integrations health shows why (`db-backup` late or failed); run the job once by hand (§2 step 3).

### 7.2 Restore drill (monthly, and once before launch)
On the developer machine with Docker (no risk to the live site):
1. Download the newest backup (7.1). Start the local database: in `web/`, `pnpm db:up`.
2. Make an empty database:
   `docker exec gharcare-mysql mysql -uroot -pgharcare-root -e "CREATE DATABASE gharcare_restore; GRANT ALL ON gharcare_restore.* TO 'gharcare'@'%';"`
3. Load and check it, in `web/` (Git Bash):
   `RESTORE_DATABASE_URL=mysql://gharcare:gharcare@localhost:3307/gharcare_restore pnpm db:restore-drill --file <the file> --env staging`
   PowerShell: `$env:RESTORE_DATABASE_URL="mysql://gharcare:gharcare@localhost:3307/gharcare_restore"; pnpm db:restore-drill --file <the file> --env staging`
4. It must end with "All row counts match the backup". Copy the drill-log line it prints into §6.
5. Clean up: `docker exec gharcare-mysql mysql -uroot -pgharcare-root -e "DROP DATABASE gharcare_restore;"`.

Without Docker: create a temporary database and user in hPanel → Databases, run step 3 over SSH in the app folder with `RESTORE_DATABASE_URL` pointing at it, then delete that database. Also once: in hPanel → Backups, check that Hostinger offers a database restore and how old its newest backup is; write it in §6.

### 7.3 Real restore (data lost or damaged)
1. **Stop further damage:** stop the Node.js app in hPanel and pause the cron jobs. Keep the damaged database (don't delete it): it shows what happened and may hold rows newer than the backup.
2. **Pick the backup:** Hostinger's newest database backup if it is newer than ours (less is lost), else our newest file.
3. **Load it into a new database:** create one in hPanel (new name), then either restore Hostinger's backup into it from hPanel, or run `pnpm db:restore-drill --file …` with `RESTORE_DATABASE_URL` pointing at it (SSH, or locally with remote MySQL access). It must say the counts match.
4. **Switch:** put the new database in `DATABASE_URL` (hPanel env), run `pnpm db:migrate` (only migrations newer than the backup run), start the app, resume the cron jobs, and run the smoke test (`07-deployment.md §5`).
5. **Make up the gap** between the backup's time and the incident: payments in the Razorpay dashboard that have no booking now (call the customer; refund or re-create by hand), bookings customers mention, technician sign-ups. Accounts deleted after the backup's date (in the kept damaged database: `profiles.deleted_at` after that time; and Admin → Privacy requests): delete them again — the restored database doesn't know about them, so the daily anonymise job won't either.
6. Tell affected customers and technicians. If the cause was an attack or a leak, follow the incident response in `05-security-privacy.md`. Write two lines in §4's note.
