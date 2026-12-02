# GharCare — web app

Next.js 16 app (website + customer PWA + partner PWA + admin) for GharCare.
Project docs live in [`../docs`](../docs/README.md) — read them before changing behaviour.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Dev server on http://localhost:3000 (service worker off) |
| `pnpm build && pnpm start` | Production build + server (service worker on — use this to test PWA/offline) |
| `pnpm lint` · `pnpm typecheck` | ESLint · TypeScript |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm i18n:check` | `messages/en.json` and `messages/hi.json` have the same keys |

## Notes for this Next.js version

- `proxy.ts` replaces `middleware.ts` (locale redirect lives there).
- Locale comes from the `[locale]` root segment via `next/root-params` — see `lib/i18n/dictionaries.ts`.
- `cacheComponents` is on: anything reading cookies/headers or uncached data must sit inside `<Suspense>`.
- Bundled docs: `node_modules/next/dist/docs/` (see `AGENTS.md`).
