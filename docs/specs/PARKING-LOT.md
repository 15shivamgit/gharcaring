# PARKING LOT — Ideas for later & open questions

Anything that is **not in the current scope** goes here instead of into the code. Review this list at the end of every phase.

---

## ❓ Open questions (owner must answer — they block or shape specific tasks)

| # | Question | Needed by | Default if not answered |
|---|---|---|---|
| ~~Q1~~ | ✅ **Answered 2026-12-02:** cash **and** online both at pilot | — | ADR-010 |
| ~~Q2~~ | ✅ **Answered 2026-12-02:** default language **English** (Hindi toggle) | — | ADR-009 |
| ~~Q3~~ | ✅ **Answered 2026-12-02:** **Ola Maps first, Google Maps later** | — | ADR-006 |
| Q4 | Final inspection fees per service and commission % | Phase 2 / 7 | Prototype fees; 20% commission |
| Q5 | Late-cancellation fee amount (default ₹49)? | Phase 2 | ₹49 |
| Q6 | Business entity name, GST registration status, support phone/WhatsApp number, domain name | Phase 0–2 | — (needed for DLT, Razorpay, legal pages) |
| Q7 | Which slots? (9–12, 12–3, 3–6, 6–8 PM?) | Phase 2 | 9–12, 12–3, 3–6 |
| Q8 | Warranty on repairs (e.g. 30 days on labour)? | Phase 8 | 30-day labour warranty shown on invoice |
| Q9 | Mechanic payout cycle (weekly? daily?) | Phase 7 | Weekly, every Monday |
| Q10 | Do mechanics need a minimum app version / Android version? | Phase 3 | Android 9+, Chrome latest |
| Q11 | **GST:** does GharCare need GST registration? Is GST payable by GharCare as an e-commerce operator on services by unregistered mechanics (GST Sec 9(5) covers some home services)? **Ask a CA** | Phase 0 (before Razorpay KYC) / Phase 7 (invoices) | — must be confirmed by a CA |
| Q12 | **Brand name check:** is "GharCare" free to use (trademark search on IP India, domain, Play Store, Instagram)? | Phase 0 | — |
| ~~Q13~~ | ✅ **Answered 2026-12-02:** yes — the partner app shows a language picker on first launch (FR-M-17) | — | — |
| Q14 | **Pilot season & services:** in which month will the pilot start, and which 2–3 services will it launch with? (Winter → Geyser, RO, Washing machine · Summer → AC, Fridge, RO) | Phase 6 | Choose by season + where we have ≥ 2 verified mechanics per service |
| Q15 | **Warranty days** for re-visits (default 30) and what's covered (labour only?) | Phase 8 | 30 days, labour only |
| ~~Q16~~ | ✅ **Answered 2026-12-02:** ~~company VPS~~ not allowed. The pilot runs **fully on Hostinger Business** web hosting: Next.js as a Node.js app + MySQL on the same plan; Supabase later when the business grows | — | ADR-030 |
| Q17 | **Hostinger facts not stated on the plan page** — confirm in spike **P0-T13**: (a) MySQL or MariaDB, and which version (`SELECT VERSION()`); (b) automatic backup frequency, retention and how to restore; (c) cron minimum interval (drives offer-expiry sweeps, `06-module-booking.md §4`); (d) India data-centre availability for the Business plan. **2026-12-27, from their help pages:** (a) MariaDB; (b) daily kept 7 days or weekly kept 7 weeks; (c) one minute. Left: the version, our plan's backups, (d) | Phase 0 (P0-T13) | Write SQL portable between MySQL 8 and MariaDB 10.11+; don't rely on Hostinger backups alone — add our own weekly export via cron; assume a 1-minute cron interval at best |
| Q18 | **Play review sign-in (P7-T11):** Play reviewers must reach the signed-in screens, but login is an SMS OTP to an Indian number and the test OTP is never enabled on production. Options: (a) an ADR allowing one review-only number with a fixed OTP on production (one number, no bookings dispatched, audited); (b) "instructions + a screen recording" in App access (Play may reject); (c) the owner shares an OTP live during review (not practical). | Before the first Play submission | (a) with an ADR, if the owner agrees — today's rule forbids it |
| ~~Q19~~ | ✅ **Answered 2026-12-17:** yes — 7 days after a job is completed or cancelled the technician no longer sees its street line, landmark or map pin; area, city and PIN stay (`streetVisible`, `lib/bookings/job-rules.ts`). Job lists never carry the street line | — | ADR-036 |

## 💡 Feature ideas (not scheduled)

### High value — likely Phase 9
- **Native partner app (Capacitor)** with background location — scheduled in Phase 9.
- ✅ **WhatsApp notifications** (MSG91): built in P9-E2, switched off until the owner's templates are approved. (WhatsApp OTP: P8-T16, ADR-038.)
- **Masked calling** (e.g. Exotel / Knowlarity) — customer and mechanic don't see each other's real numbers. Scheduled as P9-E3.
- ✅ **AMC / subscription plans**: built in P9-E4.
- ✅ **Referral program** and **coupons**: built in P9-E5 (referrals switched off).
- ✅ **Mechanic weekly availability schedule** (FR-M-16) and **slot capacity** per city: built in P9-E6 (capacity switched off).

### Medium
- ✅ In-app chat (customer ↔ mechanic): built in P9-E9 with polling (ADR-042). Instant delivery still needs the move to Supabase Realtime (ADR-030).
- Spare-parts price list per service (transparent parts pricing).
- Before/after photos required for completion.
- Mechanic training videos & quiz inside the partner app.
- Hindi voice note for problem description.
- Book for someone else (different contact person at the address).
- Multiple services in one booking.
- Customer wallet / credits for refunds.
- TWA (Trusted Web Activity) Play Store listing of both PWAs — code done in P7-T11, the owner's steps are left.
- **Blog / "Tips & guides"** in the CMS (e.g. "AC service before summer: 5 checks") — strong for local SEO. Planned as an extra content type on top of the CMS foundation.
- **UI copy overrides** — let staff change app button/label texts from admin (overrides on top of `messages/*.json`).
- **Shared cache** if the app ever runs as multiple self-hosted instances (Kratavo is limited to one PM2 instance because its cache is per-process; GharCare on Hostinger Business also runs a single instance, ADR-030).

### Later / big
- AI issue diagnosis from photo or voice ("AC se paani gir raha hai" → likely cause + estimate range).
- Multi-city franchise model with city managers (role: `city_admin`).
- Business accounts (shops, offices, PGs) with monthly billing.
- Insurance / extended warranty partnerships.
- iOS App Store listing.
- **Move to Supabase** (Postgres + Realtime) when an ADR-030 trigger is hit — plan in `02-architecture.md §10` (~2–4 weeks, ~$25/month). Self-host it later if costs grow.

## 🧹 Tech debt / improvements noticed during development

*(Add here with date and context.)*

| Date | Item | Context |
|---|---|---|
| — | — | — |
