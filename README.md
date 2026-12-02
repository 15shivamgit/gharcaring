# GharCare

> **Your Home, Our Responsibility** — home-appliance repair marketplace for Bihar.
> One codebase: website + installable PWA for customers, a separate PWA for technicians ("GharCare Partner"), and an admin console.

## Repository

| Folder | What |
|---|---|
| [`docs/`](docs/README.md) | **Start here.** Specs, guides and phase-by-phase tasks (spec-driven development) |
| [`web/`](web/README.md) | Next.js 16 app (TypeScript, Tailwind v4) |
| [`docker-compose.yml`](docker-compose.yml) | Local MySQL 8.4 for development (production DB is MySQL on Hostinger — ADR-030) |
| [`balmukund/`](balmukund/) | Original static HTML prototype — reference only |

## Quick start

Requirements: Node 24, pnpm, Docker Desktop.

```bash
cd web
cp .env.example .env.local  # DATABASE_URL already points at the local Docker MySQL
pnpm install
pnpm db:up                  # start MySQL (first run downloads the image)
pnpm db:migrate             # create tables
pnpm dev                    # http://localhost:3000
```

Full setup: [docs/guides/01-getting-started.md](docs/guides/01-getting-started.md).
Current work: [docs/tasks/](docs/tasks/) (Phase 0).
