# 01 — Getting Started (local development)

> Stack per ADR-030: Next.js (Node.js) + MySQL 8.4, accessed through Drizzle ORM. Locally MySQL runs in Docker; in production both run on Hostinger Business.

## 1. Prerequisites (Windows 11 / macOS / Linux)

| Tool | Version | Install |
|---|---|---|
| Git | latest | https://git-scm.com |
| Node.js | **24 LTS** | https://nodejs.org (or `nvm-windows` / `fnm`) |
| pnpm | 10+ | `corepack enable` then `corepack prepare pnpm@latest --activate` |
| Docker Desktop | latest (WSL 2 backend on Windows) | Runs local MySQL (`docker-compose.yml` at the repo root) |
| VS Code extensions | — | ESLint, Prettier, Tailwind CSS IntelliSense, a MySQL client (optional), i18n Ally (optional) |

## 2. First-time setup

```bash
git clone <repo-url> gharCare
cd gharCare/web
cp .env.example .env.local       # DATABASE_URL is already filled for local Docker
pnpm install
pnpm db:up                       # starts MySQL 8.4 in Docker (service `db`, host port 3307)
pnpm db:migrate                  # applies web/db/migrations/
pnpm db:seed --demo              # services, cities, settings + demo users (safe to re-run)
pnpm dev                         # http://localhost:3000
```

Local MySQL: database `gharcare`, user/password `gharcare`/`gharcare` (local only, never used anywhere else). `pnpm db:studio` opens Drizzle Studio to browse the data.

## 3. Environment variables (`web/.env.local`)

| Variable | Where it is used | Example / source |
|---|---|---|
| `DATABASE_URL` | **Server only** (`lib/db/client.ts`) | `mysql://gharcare:gharcare@localhost:3307/gharcare` — never prefix with `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_SITE_URL` | Links, manifest | `http://localhost:3000` |
| `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` | **Server only** — sessions (Phase 1) | random 32+ chars / the site URL |
| `UPLOADS_DIR` | **Server only** — private upload folder outside `public/` and outside the deploy folder. Required in production; defaults to `../.uploads` in dev | e.g. `../.uploads` locally (git-ignored) |
| `BACKUP_DIR` | **Server only** — where the weekly `db-backup` cron writes database backups (P8-T09, guides/07 §7). Outside `public/` and the deploy folder. Required in production; defaults to `../.backups` in dev | e.g. `~/gharcare-backups/<env>` on Hostinger |
| `NEXT_PUBLIC_OLA_MAPS_API_KEY` | Maps (Phase 4) | Ola Maps console — restrict to our domains (+ `localhost` for development) |
| `OLA_MAPS_API_KEY` | Server-only Ola key: `pnpm maps:baseline` (P4-T01), `/api/maps/*` and static maps (P4-T02) | Krutrim Cloud → Ola Maps → Maps Credentials: a **second key with no domain restriction** (a domain-restricted key answers 403 "Domain is not allowed" to server calls). Never in the browser (05-external-services §4) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web push (P6-T02) | `pnpm push:keys` prints a pair (one per environment; the private key is a secret); subject `mailto:support@<domain>`. Unset → push is simply off. Locally the service worker is off in `pnpm dev`, so test push with `pnpm build && pnpm start` |
| `AUTH_TEST_OTP` / `AUTH_TEST_PHONES` | **Server only** — fixed test OTP, no SMS (`lib/auth/test-otp.ts`) | `123456` locally. Production builds ignore it unless `AUTH_TEST_PHONES` (comma list; a trailing `*` matches a prefix — automated tests only) is set — staging before DLT only |
| `AUTH_RATE_LIMIT` | Server only | `off` disables Better Auth's rate limiter in a production build (Playwright only; never on staging/production) |
| `CRON_SECRET` | Header checked by `/api/cron/<job>` (Hostinger cron) | random 32+ chars |
| `MSG91_AUTH_KEY` / `MSG91_TEMPLATE_ID` | **Server only** — Better Auth `sendOTP` (Phase 1) | MSG91 dashboard; not needed locally (test OTP) |
| `MSG91_TEMPLATE_BOOKING_CONFIRMED`, `…_TECHNICIAN_ASSIGNED`, `…_ON_THE_WAY`, `…_JOB_COMPLETED`, `…_REVISIT_APPROVED` (P8-T13), `…_PARTNER_WELCOME` (each optionally `…_HI`) | **Server only** — status SMS (P6-T10, 05 §3.1) | MSG91's template ids for the DLT-approved templates. Unset → that SMS is off and the push goes instead. Leave empty locally: no SMS is sent without `MSG91_AUTH_KEY` |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | Payments (Phase 7): with both keys set, "Pay online" appears on completed, unpaid bookings (P7-T02). In the dashboard set **Payment capture → Automatic**. Try it with Razorpay's test UPI ID / test card (their "Test card details" page) | Razorpay dashboard, **test mode keys only** (`rzp_test_…`) locally and on staging |
| `RAZORPAY_LIVE` | `on` lets a live key work; set **only** on the production app (with `NODE_ENV=production`). Without it a `rzp_live_` key turns payments off | hPanel (production only) |
| `CMS_ALLOW_PLACEHOLDERS` | **Server only** — `on` lets a super_admin "Publish anyway" a page that still has `[OWNER: …]` placeholders (AC-T24, 09 §7.8). The cron never does | **Staging only**, never production. Empty locally |
| `SENTRY_DSN` | Monitoring (P8-T08): where errors go; empty = not sent | Sentry project → Client Keys (DSN) |
| `SENTRY_ENVIRONMENT` | `staging` on staging (default `production`) | — |
| `HEALTH_CHECK_KEY` | The uptime monitor's `?key=` for `/api/health/checks` (≥ 24 random characters; not the cron secret) | Make one: `openssl rand -hex 24` |

`.env.example` is committed with empty values (except the local `DATABASE_URL`). `.env.local` is git-ignored.

## 4. Logging in locally (no SMS)

In development, Better Auth's phone OTP plugin does not send SMS: every number accepts the fixed test OTP `123456` (set up in Phase 1). `pnpm db:seed --demo` creates these users (`web/db/seed/demo.ts`; refused when `NODE_ENV=production`):

| Phone | Role |
|---|---|
| `9999900001` | admin |
| `9999900002` | customer (Ravi Kumar) |
| `9999900007` | customer (Sita Devi) |
| `9999900003` | mechanic, approved — AC, fridge |
| `9999900004` | mechanic, approved — RO, geyser, induction, washing machine |
| `9999900005` | mechanic, pending review |
| `9999900006` | mechanic, draft |

Playwright's random numbers (`99999XXXXX`) skip `999990000x`, so tests never log in as a demo user.

Log in with `9999900002` and OTP `123456`.

## 5. Common scripts (`web/package.json`)

| Command | Does |
|---|---|
| `pnpm dev` | Dev server (Turbopack). The service worker is disabled in dev |
| `pnpm build && pnpm start` | Production build locally (service worker active — use this to test PWA/offline) |
| `pnpm lint` / `pnpm typecheck` | ESLint / `tsc --noEmit` |
| `pnpm test` | Vitest unit tests |
| `pnpm test:e2e` | Playwright (starts the app automatically) |
| `pnpm db:up` / `pnpm db:down` | Start / stop local MySQL (`docker compose up -d db` / `down`) |
| `pnpm db:generate` | `drizzle-kit generate` — writes a migration in `db/migrations/` from changes in `lib/db/schema/` |
| `pnpm db:migrate` | `drizzle-kit migrate` — applies pending migrations to `DATABASE_URL` |
| `pnpm db:seed` | `db/seed.ts` — inserts missing services (with draft rate cards), service areas and default settings; never overwrites existing rows. `--demo` adds the demo users above (not in production). `--admin 98765xxxxx [--name "…"]` creates or promotes an admin (allowed in production, see guides/07) |
| `pnpm db:studio` | Drizzle Studio (browse/edit local data) |
| `pnpm test:db` | Vitest DB integration tests (`tests/db/`) — needs `pnpm db:up` |

## 6. Testing on a real phone (same Wi-Fi)

1. `pnpm build && pnpm start -- -H 0.0.0.0`
2. Find your PC's IP (`ipconfig` → IPv4, e.g. `192.168.1.5`). Open `http://192.168.1.5:3000` on the phone.
3. ⚠️ Over plain `http://` on a LAN IP, the **service worker, install, geolocation and push are blocked**: browsers require HTTPS or localhost. For full PWA testing use either:
   - **USB port forwarding** (Android): `chrome://inspect` → Port forwarding `3000 → localhost:3000`, then open `http://localhost:3000` on the phone; or
   - **An HTTPS tunnel** (e.g. `cloudflared tunnel --url http://localhost:3000`); or
   - **The staging site** on Hostinger (`staging.<domain>`, see `07-deployment.md`).
4. With USB forwarding or a tunnel, the phone talks to your PC's Next.js server, which talks to local MySQL — nothing else to expose.

## 7. Troubleshooting

| Problem | Fix |
|---|---|
| `pnpm db:up` fails on Windows | Make sure Docker Desktop is running with the WSL 2 backend. Restart Docker. Run the terminal as a normal user (not admin) |
| Port 3307 in use | Stop the other MySQL, or change the host port in `docker-compose.yml` **and** `DATABASE_URL` |
| `ECONNREFUSED` / `ER_ACCESS_DENIED` from the app | `pnpm db:up` not run, or `DATABASE_URL` in `.env.local` doesn't match `docker-compose.yml` |
| Schema change not in the DB | `pnpm db:generate` then `pnpm db:migrate` |
| Want a clean local DB | `pnpm db:down`, remove the volume (`docker compose down -v` at the repo root), then `pnpm db:up && pnpm db:migrate && pnpm db:seed --demo` |
| PWA changes not showing | DevTools → Application → Service Workers → "Update on reload", or unregister. Remember the SW is only active in `pnpm start` |
| Geolocation not working on phone | Needs HTTPS/localhost (see §6) and location permission |
