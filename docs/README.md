# GharCare — Project Documentation

> **Your Home, Our Responsibility**
> Home-appliance repair marketplace for Bihar (Begusarai, Patna, Samastipur, Khagaria, Muzaffarpur, Darbhanga) — one codebase that works as a **website** and as an installable **PWA mobile app**.

This folder is the **single source of truth** for building GharCare. We follow **spec-driven development**:

1. **Specs** say *what* we build and *why* (`specs/`).
2. **Guides** say *how* we build it — standards, design system, setup (`guides/`).
3. **Tasks** break the work into small, testable pieces, phase by phase (`tasks/`).

Code is written only against a task. If a task needs something the spec doesn't cover, **update the spec first**, then code.

---

## Folder map

```
docs/
├── README.md                     ← you are here
├── specs/                        ← WHAT & WHY
│   ├── 00-overview.md            vision, users, scope, success metrics, glossary
│   ├── 01-requirements.md        functional + non-functional requirements (with IDs)
│   ├── 02-architecture.md        tech stack, system diagram, folder structure, data flows, hosting limits
│   ├── 03-data-model.md          MySQL tables, enums, service functions, access rules
│   ├── 04-roadmap.md             phases, milestones, dependencies
│   ├── 05-external-services.md   3rd-party services: purpose, pricing, limits, fallbacks
│   ├── 06-module-booking.md      booking lifecycle, state machine, dispatch, OTP, estimates
│   ├── 07-module-live-tracking.md live location tracking design
│   ├── 08-screens-and-flows.md   every screen + user flows + wireframes
│   ├── 09-module-admin-console.md admin dashboard, staff roles, website CMS, back-office modules
│   ├── 10-discovery-findings.md  (created in P0-T00 after user interviews)
│   ├── 11-cost-estimate.md       one-time + monthly budget (tech, legal, store, technicians)
│   ├── DECISIONS.md              architecture decision records (ADR log)
│   └── PARKING-LOT.md            ideas for later + open questions
├── guides/                       ← HOW
│   ├── 01-getting-started.md     local setup, env vars, scripts
│   ├── 02-coding-standards.md    conventions, folder rules, git workflow
│   ├── 03-ui-design-system.md    colors, typography, components, UX rules
│   ├── 04-performance-budget.md  "lightweight & fast" rules and limits
│   ├── 05-security-privacy.md    server-side permission checks, secrets, DPDP Act, data retention
│   ├── 06-testing.md             unit, e2e, database integration (permission) tests
│   ├── 07-deployment.md          environments, Hostinger (Node.js app + MySQL, cron), release checklist
│   ├── 08-play-store.md          Play Store apps (TWA): build, sign, asset links, listing, tracks
│   └── 09-ops-runbook.md         monitoring & alerts setup, drills, what to do when an alert fires
├── store/
│   └── play-listing.md           Play listing texts (en/hi), Data safety and content rating answers
└── tasks/                        ← DO (small pieces)
    ├── phase-0.md  Foundation & project setup
    ├── phase-1.md  Login (phone OTP), profiles, addresses
    ├── phase-2.md  Services catalog + customer booking (manual assignment)
    ├── phase-3.md  Mechanic registration + partner app job flow
    ├── phase-4.md  Maps, address pin, nearby search, auto-dispatch
    ├── phase-5.md  Live location tracking
    ├── phase-6.md  Notifications + ratings & reviews
    ├── phase-7.md  Online payments, invoices, mechanic earnings
    ├── phase-8.md  Launch hardening (legal, security, performance, SEO)
    ├── phase-9.md  Post-launch: native partner app, WhatsApp, growth features
    └── admin-console.md  Parallel track (AC-T01…T24): admin console + website CMS,
                          each task scheduled inside a phase
```

## How to use these docs (workflow)

1. Open the current phase file in `tasks/`.
2. Pick the first task whose status is `[ ]` and whose dependencies are done.
3. Read the spec sections it links to.
4. Build it, following `guides/`.
5. Check every item under **Done when**. Then mark the task `[x]`.
6. If you made a non-obvious choice, add an entry to `specs/DECISIONS.md`.
7. If you had an idea that is out of scope, add it to `specs/PARKING-LOT.md`. Don't build it now.

## Status legend (used in task files)

| Mark | Meaning |
|---|---|
| `[ ]` | Not started |
| `[~]` | In progress |
| `[x]` | Done (all "Done when" checks pass) |
| `[!]` | Blocked (write the reason next to it) |

Task size: **S** = up to half a day · **M** = 1–2 days · **L** = should be split further.

---

## Hinglish mein samjho (quick guide)

- **specs/** batata hai *kya* banana hai aur *kyun*. Development se pehle yahan sab clear hona chahiye.
- **guides/** batata hai *kaise* banana hai: code ke rules, colors, design, setup, security.
- **tasks/** mein poora kaam **chhote chhote tukdon** mein baanta gaya hai. Har phase ki ek file hai. Har task mein likha hai ki kya karna hai, aur kab maana jaayega ki kaam "done" hai.
- Kaam hamesha **phase-0 se shuru** karo, aur order mein aage badho.
- Koi naya idea aaye to use turant mat banao. Use **PARKING-LOT.md** mein likh do.
- Koi bada faisla lo (jaise "Google Maps ki jagah Ola Maps"), to wo **DECISIONS.md** mein likho.
- **admin-console.md** alag track hai. Har task par likha hai ki wo kis phase ke saath karna hai. Is track ka maqsad hai ki website ka content, prices, banners, FAQ aur staff sab admin dashboard se bina code ke update ho sakein.

## Current status

| Item | Value |
|---|---|
| Docs version | v1.0 — 2026-12-02 |
| Current phase | Phase 0 (not started) |
| Existing code | Static HTML/JS prototype in repo root (`index.html`, `app.js`, …). It will move to `legacy-prototype/` in task P0-T01 |
| Owner decisions made | Payments: cash + online at pilot (ADR-010) · Default language: English (ADR-009) · Maps: Ola first, Google later (ADR-006) · Pilot hosting: everything on Hostinger Business — Next.js + MySQL; Supabase later (ADR-030) |
| Owner decisions pending | See "Open questions" in `specs/PARKING-LOT.md` (Q4–Q17) |
