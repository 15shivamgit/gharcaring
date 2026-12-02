# 04 — Roadmap

The work is split into **10 small phases**. Each phase ends with something that **works end-to-end and can be demoed**. Each phase has its own task file in `docs/tasks/`, with tasks of half a day to 2 days each.

```
P0 Foundation ─► P1 Login & profiles ─► P2 Booking (manual assign) ─► P3 Partner app & job flow
                                                                            │
     ┌──────────────────────────────────────────────────────────────────────┘
     ▼
P4 Maps & auto-dispatch ─► P5 Live tracking ─► P6 Notifications & reviews ─► P7 Online payments & earnings
                                                                                     │
                                                         ══► 🚀 PILOT (Begusarai) ◄──┘   (cash + online)
                                                                                     │
                                  P8 Launch hardening ══► 🚀 PUBLIC LAUNCH ─► P9 Post-launch growth
```

## Phases

| Phase | Name | Goal (demo at the end) | Key requirements | Est. effort* |
|---|---|---|---|---|
| **0** | Foundation | Empty but deployed app on Hostinger Business: Next.js (Node.js app) + MySQL via Drizzle + design system + i18n + PWA install works on a phone (ADR-030) | FR-A-06, NFR-M-* | 4–6 days |
| **1** | Login & profiles | Users log in with phone OTP, choose a role, edit profile, save addresses | FR-A-01…04, FR-C-02 | 5–7 days |
| **2** | Services & booking | Customer books a service; admin sees it and manually assigns a mechanic (seeded); statuses visible | FR-C-01, 05–12, 16–17, FR-D-01–03, 07, 12, FR-A-09 | 8–10 days |
| **3** | Partner app & job flow | Mechanic registers, admin approves, mechanic goes online, does the full job flow: journey → arrived → OTP → estimate → complete (cash) | FR-M-01…06, 08, 09, 12, 13, FR-C-13, 15, 18, FR-D-04, 05 | 10–12 days |
| **4** | Maps & auto-dispatch | Address pin on map + autocomplete; serviceability check; system auto-offers jobs to the nearest mechanics; navigate button | FR-C-03, 04, 09, FR-M-07, 10, FR-D-08, 09 | 8–10 days |
| **5** | Live tracking | Customer watches the mechanic approach live with ETA; admin live map | FR-C-14, FR-M-11, FR-D-06, NFR-S-04 | 6–8 days |
| **6** | Notifications & reviews | Push notifications for each key event, notification centre, ratings & reviews | FR-C-19, 22, FR-A-07, 08, FR-M-15 | 6–8 days |
| **7** | Payments & earnings | Razorpay online payment, PDF invoice, mechanic earnings & admin payouts report | FR-C-18 (online), 20, FR-M-14, FR-D-11 | 8–10 days |
| 🚀 | **Pilot launch** | Begusarai, invited customers + 5–10 verified mechanics, **cash + online payments** (ADR-010) | Phase 8 legal items **L1–L3** must be done before the pilot (also needed for Razorpay KYC) | — |
| **8** | Launch hardening | Legal pages, DPDP flows, complaints, security review, performance audit, SEO city pages, monitoring, backups | FR-A-05, FR-C-21, FR-D-10, NFR-* | 8–10 days |
| 🚀 | **Public launch** | All 6 cities, public sign-ups | — | — |
| **9** | Post-launch | Capacitor partner app with background GPS, WhatsApp notifications, masked calls, AMC plans, referrals | PARKING-LOT items | ongoing |

\*Effort assumes 1 full-time developer working with AI assistance. Treat it as a planning guide, not a promise.

### Parallel track: Admin Console & Website CMS (AC)
`tasks/admin-console.md` holds 24 back-office tasks:
- staff roles, admin UI kit, dispatch queue
- customers CRM, leads, partner quality
- typed settings & flags
- notification templates & broadcasts
- website CMS: home, hero slides, menus, pages, FAQs, testimonials, banners, popups, theme, redirects, live tokens
- finance views, audit & health

Each task is scheduled **inside** a phase:

| Phase | AC tasks |
|---|---|
| 2 | AC-T01 Staff roles · AC-T02 Admin UI kit (incl. exports) |
| 3 | AC-T05 Customers (CRM-lite) · AC-T23 Leads & subscribers |
| 4 | AC-T04 Dispatch queue · AC-T07 Typed settings & flags |
| 5 | AC-T03 Dashboard v2 |
| 6 | AC-T06 Partner quality · AC-T08 Templates & broadcasts · AC-T09 CMS foundation |
| 7 | AC-T10 Home editor · AC-T18 Hero slides · AC-T19 Menus · AC-T20 Theme · AC-T11 Pages/legal · AC-T24 Live tokens · AC-T12 FAQs & testimonials · AC-T13 Banners · AC-T22 Announcement bar, popups, tracking · AC-T15 Finance views |
| 8 | AC-T14 SEO & city pages · AC-T21 Redirects · AC-T16 Audit/privacy/health · AC-T17 Staff UI & admin E2E |

Extra effort ≈ **18–24 days** in total. Together with the 10 suggestions added on 2026-12-02, the realistic timeline is **≈ 4–4.5 months to pilot** and **≈ 5 months to public launch** for one developer.

## Milestones & exit criteria

| Milestone | Exit criteria |
|---|---|
| **M0 — Skeleton live** (end P0) | Production URL on HTTPS; installs as a PWA on Android; Lighthouse ≥ 90 on home; CI green |
| **M1 — Bookable** (end P2) | Real phone-OTP login; booking created and visible to admin; permission tests for `lib/data` + `lib/services` pass |
| **M2 — Full job loop** (end P3) | One complete booking from customer → mechanic → completed with OTP + estimate, on 2 real phones |
| **M3 — Pilot-ready** (end P7 + L1–L3) | Auto-dispatch + live tracking + push work on real devices in Begusarai; **online payment (Razorpay live) + cash both work**; privacy policy & terms published; support number active |
| **M4 — Launch-ready** (end P8) | Security checklist passed; monitoring + backups verified; all 6 cities configured |

## Dependencies & critical path

- **MSG91 DLT registration** (sender ID + OTP template) takes days to weeks. **Start it during Phase 0.** Until approved, use the fixed development test OTP (no SMS sent).
- **Hostinger Business plan** (the cheapest web plan that runs Node.js) + **spike P0-T13**: confirm the MySQL/MariaDB version, backup policy, cron minimum interval, and that a Next.js 16 build runs within the process limits. **Phase 0** (ADR-030, PARKING-LOT Q17).
- **Ola Maps API key** (and Google Maps key as a fallback): create during Phase 0, needed in Phase 4.
- **Razorpay account + KYC**: **start in Phase 0** (owner task P0-T11). Razorpay checks for a live website with privacy/terms/refund/contact pages, so publish the L1–L3 pages on staging/production early. Needed in Phase 7, before the pilot.
- **Business registration & bank account** (proprietorship/partnership + current account; GST status decided with a CA): needed for Razorpay KYC and DLT. **Start in Phase 0.**
- **Domain name + business support phone/WhatsApp**: needed by Phase 2 (help screen) and the pilot.
- **Legal documents** (privacy policy, terms, partner agreement, refund policy): draft during **Phase 1–2** (needed for Razorpay KYC), and have them reviewed by a lawyer before the pilot.
- **Real mechanics for the pilot**: onboarding drive in Begusarai during Phase 5–6.

## Pilot plan (Begusarai)

1. **Before coding (Phase 0): discovery interviews** with 10 mechanics + 20 households in Begusarai (P0-T00). Findings may change specs — update them before Phase 1.
2. **Season-based service mix:** launch the pilot with **2–3 services** that are in season and have ≥ 2 verified mechanics each (Q14):
   - **Winter (Nov–Feb):** Geyser, RO, Washing machine
   - **Summer (Mar–Jun):** AC service/repair, Fridge, RO
   - **Monsoon (Jul–Oct):** Washing machine, RO, Fridge
   Other services stay `is_active = false` and are switched on from the admin panel. Seasonal services are featured on the home screen (FR-C-24).
3. **Channels:** app bookings + **phone/WhatsApp bookings by ops** (FR-D-13) from day 1.
4. **Mechanic supply:** **assisted onboarding** by field staff (FR-D-14) before the pilot. Target 5–10 approved mechanics.
5. **Success check after 4 weeks:** metrics in `00-overview §6` + funnel drop-off (FR-D-15) → decide whether to go to the next city.

## What is deliberately *not* in v1

Background GPS with the screen off, in-app chat, masked calling, coupons, referrals, AMC subscriptions, spare-parts inventory, multi-city franchise accounting, dark mode, iOS App Store listing. All are listed in `PARKING-LOT.md`.
