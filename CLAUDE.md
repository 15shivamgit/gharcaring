# GharCare — notes for AI assistants

Home-appliance repair marketplace (Bihar). Website + customer PWA + partner PWA + admin console in one Next.js app, backed by MySQL; everything runs on one Hostinger Business web-hosting plan (ADR-030). Supabase is a later upgrade, not used now.

**Before writing code:** read `docs/README.md`, then the current task in `docs/tasks/phase-N.md` and the spec sections it links. Work one task at a time; mark it `[x]` only when every "Done when" item passes. If a spec is wrong or missing, update the spec first.

## Layout
- `web/` — Next.js 16.4 app. Read `web/AGENTS.md`: this Next.js version differs from training data (e.g. `proxy.ts` not middleware, `next/root-params`, `cacheComponents` on). Check `web/node_modules/next/dist/docs/` before using an API.
- Database: Drizzle schema in `web/lib/db/schema/`, migrations in `web/db/migrations/` (`pnpm db:generate` → `pnpm db:migrate`). Local MySQL via root `docker-compose.yml` (`pnpm db:up`).
- `balmukund/` — old static prototype, reference only.

## Commands (run in `web/`)
`pnpm dev` · `pnpm build` · `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm test:coverage` · `pnpm test:db` · `pnpm i18n:check` · `pnpm db:up` · `pnpm db:migrate`

## Rules that matter
- Every UI string goes in both `web/messages/en.json` and `hi.json` (default locale: English).
- Money = integer paise; times stored UTC, shown IST (`lib/utils/money.ts`, `dates.ts`).
- Colours only from the tokens in `web/app/globals.css` (contrast-checked; orange buttons use dark text).
- The browser never touches the DB. Reads go through `web/lib/data/*` (session/role/ownership checks); core state changes only through transactional service functions in `web/lib/services/*`.
- Hostinger limits: no inbound WebSockets (live tracking = polling), no background workers (use `/api/cron/<job>`), 120 s per request.
- Keep client JS small: Server Components by default, lazy-load heavy things (maps, charts).
