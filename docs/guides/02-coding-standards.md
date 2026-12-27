# 02 — Coding Standards

## 1. General

- **TypeScript strict** (`"strict": true`, `"noUncheckedIndexedAccess": true`). No `any`. Use `unknown` + zod parsing at boundaries.
- **Small files.** A component over ~200 lines, or a function over ~50 lines, should be split.
- **Names:**

  | Kind | Convention | Example |
  |---|---|---|
  | Components | PascalCase file + export | `BookingTimeline.tsx` |
  | Hooks | `useX` camelCase | `useLiveLocation.ts` |
  | Utils | camelCase | `formatINR.ts` |
  | Route folders | kebab-case | `live-map/` |
  | DB tables/columns | snake_case, plural tables | `booking_events.created_at` |
  | Service functions | camelCase verbs | `verifyStartOtp` |
  | Translation keys | dot.path camelCase | `booking.status.onTheWay` |

- **No magic numbers.** Use constants in `lib/constants.ts`, or `app_settings` for business values the admin can change.
- **Comments explain *why*, not *what*.** Reference spec IDs where useful: `// FR-C-16: free cancel before journey`.

## 2. Folder rules (see `specs/02-architecture.md §4`)

- `app/` holds **routing only**: pages, layouts, loading/error files. Put logic in `components/` and `lib/`.
- `components/ui/` holds shadcn primitives. Don't put business logic there.
- `components/{customer,partner,admin}/` are surface-specific. A component used by two surfaces moves to `components/shared/`.
- Database code is server-only (ADR-030): `lib/db/` (pool, Drizzle client, schema), `lib/data/` (permission-checked reads/writes), `lib/services/` (transactional state changes). These modules start with `import 'server-only'`; **never import them in a client component.** The browser has no database credentials at all.
- Vendor code stays behind interfaces: `lib/maps`, `lib/sms`, `lib/payments`, `lib/push`.

## 3. Data access patterns

- **Reads:** Server Components (or route handlers) call a function in `lib/data/*`, e.g. `getMyBooking(session, code)`. It checks session, role, city scope and ownership, then queries with Drizzle. Types come from the Drizzle schema (`typeof bookings.$inferSelect`). Never call `db` directly from a page or component.
- **Writes:** Server Actions call `lib/data/*` for simple owned rows, and **`lib/services/*`** for core state changes (booking transitions, dispatch, OTP checks, money). A service runs in one transaction with `SELECT … FOR UPDATE`, validates the state machine, and writes the `booking_events`/audit row in the same transaction. Nothing else updates those tables.
- **No raw SQL strings built by concatenation.** Use the Drizzle query builder or the `sql` template tag (both parameterise values).
- **Validation:** one zod schema per input in `lib/validation/`. Use it in the form (react-hook-form resolver) **and** in the server action. The service validates state and permissions again (defense in depth).
- **Errors:** services throw an `AppError` with a code (`new AppError('OTP_INVALID')`). `lib/errors.ts` maps codes to translation keys. Show users a translated message; log details to Sentry.
- **Server Action shape:**
  ```ts
  type ActionResult<T> = { ok: true; data: T } | { ok: false; code: ErrorCode };
  ```

## 4. React / Next.js

- Default to Server Components. `"use client"` only at leaves (see the performance guide).
- Pages read params and call data functions. Rendering detail lives in components.
- Every route segment with data has `loading.tsx` (skeleton) and `error.tsx`.
- Use the `next/link` / `next/image` / `next/font` / `next/dynamic` primitives.
- Client state: local `useState` first. Use TanStack Query for server data in client components. No global state library unless an ADR approves it.
- Accessibility is part of "done" (`guides/03-ui-design-system.md §10`).

## 5. i18n

- **No hard-coded UI strings.** Use `useTranslations()` (client) / `getTranslations()` (server).
- Add every key to **both** `hi.json` and `en.json` in the same PR. A CI script (`pnpm i18n:check`) fails on missing keys.
- Use ICU plurals and params: `"jobsToday": "{count, plural, =0 {Aaj koi job nahi} one {# job aaj} other {# jobs aaj}}"`.
- Format money and dates with helpers (`formatINR`, `formatDateIST`) that respect the locale.

## 6. Database & migrations

- **Every schema change is a migration.** Edit the TypeScript schema in `lib/db/schema/`, run `pnpm db:generate --name <verb_noun>` (e.g. `create_bookings`), review the generated SQL in `db/migrations/` like code, and commit both. Never edit an applied migration; write a new one.
- Every table that holds user data gets matching access functions in `lib/data/` **in the same PR** (with their permission checks).
- Schema style: snake_case table/column names, `DATETIME`/`TIMESTAMP` in UTC (the connection sets `+00:00`), money as integer paise, `lat`/`lng` as `DECIMAL(9,6)`, an index for every filter and sort used in lists.
- Keep SQL valid on MySQL 8 (local) and MariaDB 11.8 (Hostinger); CI runs `pnpm test:db` on both. In e2e SQL too: no `CAST(… AS JSON)`, pass the JSON text.
- State a server process must share (a cache another route clears, a pool) goes on `globalThis`, not in a module variable: the deployed webpack build can load a module more than once.
- Add a `pnpm test:db` test (`tests/db/`) for each new service function and each permission rule (e.g. "a customer can't read another customer's booking").

## 7. Git workflow

- Branch from `main`: `feat/P2-T04-booking-wizard`, `fix/otp-resend-timer`, `docs/update-roadmap`.
- **Conventional Commits:** `feat(booking): add slot picker (P2-T05)`, `fix(auth): handle expired OTP`, `docs: …`, `chore: …`, `test: …`, `refactor: …`.
- One task per PR where possible. The PR description links the task ID and spec IDs and includes screenshots (mobile) for UI.
- `main` is always deployable. Hostinger deploys `main` from GitHub to staging; production follows after Phase 8 (`07-deployment.md`). There are no per-PR preview URLs — test locally or on staging.
- Husky pre-commit: lint-staged (eslint --fix, prettier) + `typecheck`.

## 8. PR checklist

- [ ] Linked task ID; all "Done when" items are satisfied
- [ ] Lint, typecheck, unit, DB (`test:db`) tests and build pass in CI
- [ ] UI: screenshots at 360 px width, hi + en, loading/empty/error states
- [ ] No hard-coded strings; both translation files updated
- [ ] Performance checklist (`04-performance-budget.md §4`)
- [ ] Security: no secrets, every query goes through `lib/data`/`lib/services` with permission checks, inputs validated
- [ ] Spec/decision docs updated if behaviour or architecture changed

## 9. Working with AI assistants (Claude Code etc.)

- Start each session by pointing the assistant at `docs/README.md`, the current task (e.g. `docs/tasks/phase-2.md#p2-t04`), and the linked spec sections.
- Ask for **one task at a time**. Review the diff before accepting.
- The assistant must follow these guides. If it proposes something that conflicts with a spec, update the spec (or reject the change) before writing code.
- Keep `CLAUDE.md` (created in Phase 0) short: project summary, commands, and pointers to these docs.
