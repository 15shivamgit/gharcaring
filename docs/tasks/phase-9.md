# Phase 9 — Post-launch Growth (backlog)

**Goal:** remove the PWA's limits for mechanics and add growth features. Each epic below is **broken into small tasks (like Phases 0–8) at the start of the phase**, based on pilot feedback and data. The order is a suggestion; re-prioritise using real usage.

Source: `specs/PARKING-LOT.md`

---

### [ ] P9-E1 · Native partner app with background location (Capacitor) · `L`
**Why:** a PWA can't share location with the screen off or while Google Maps is open (`07-module-live-tracking §5`).
**Outline:**
- Capacitor Android project wrapping `/partner` (remote URL or static export).
- Background-geolocation plugin with a foreground-service notification; POST positions to the same `/api/bookings/[id]/location` endpoint (native HTTP keeps working in the background).
- Native push (FCM) for offers, with a loud alert sound.
- Google Play listing: background-location permission declaration + demo video, privacy policy, data-safety form.

**Exit:** a mechanic can navigate in Google Maps while the customer still sees live movement.

### [ ] P9-E2 · WhatsApp notifications · `M`
- WhatsApp OTP came earlier, in P8-T16 (ADR-038).
- Meta-approved templates (booking confirmed, technician assigned, on the way, invoice) through MSG91 or the Meta Cloud API; only to users who opted in (`profiles.whatsapp_opt_in_at`, P8-T01, guides/05 §5.2); fallback order WhatsApp → push → SMS.

### [ ] P9-E3 · Masked calling · `M`
- A virtual number bridge (e.g. Exotel) so the customer and mechanic don't see each other's real numbers. Active only during the booking window.

### [ ] P9-E4 · AMC / subscription plans · `L`
- Plans (e.g. "AC care: 2 services/year"), purchase via Razorpay subscriptions or one-time payment, auto-created bookings and reminders, plan management in admin.

### [ ] P9-E5 · Referrals & coupons · `M`
- Referral codes, first-booking discount, coupon engine (flat/percent, limits, expiry), abuse checks (one per phone/device).
- Owner chose it as the first Phase 9 feature (2026-12-23). Broken into tasks; spec 06 §17, ADR-040.

#### [x] P9-T01 · Coupons · `M`
**Steps:**
- Spec first (06 §17.1, 03 `coupons` + booking columns + `discount_credit`, 08, 09 permission `coupon.manage`, ADR-040).
- Migration; `lib/coupons/rules` (code rules, discount math); `checkCoupon` + apply inside `createBooking`; recompute on estimate approve / reject; release on cancel.
- Ledger `discount_credit` and commission on paid + discount; invoice "Discount" line.
- Wizard code field; discount on the customer's booking, receipt, estimate total, partner job page, admin booking; Admin → Coupons list + form.

**Done when:**
- [x] A customer applies a flat and a percent coupon, the bill and invoice show the discount, the partner's balance equals the no-coupon case; every check of 06 §17.1 fails with its error
- [x] Unit (100 %), DB and e2e tests; browser-checked on phone and desktop

_Done 2026-12-23: Admin → Coupons (`coupon.manage`: super admin, ops manager), wizard code box, discount on the booking, estimate, receipt, partner job, admin booking, invoice and GST export (`discount_inr`). A percent discount is whole rupees; "Pay online" is hidden below ₹1 due. Owner: run `pnpm db:migrate` (0054) on production, then add coupons in Admin → Coupons._

#### [x] P9-T02 · Referrals · `M`
**Steps:**
- Settings (`referral_*`), `profiles.referral_code`, `referrals`; `/app/refer` page with WhatsApp share; referral code in the wizard field; reward coupon when the referee's booking is paid; monthly cap; release on cancel.

**Done when:**
- [x] Friend A's code gives B ₹X off B's first booking; when it's paid A gets a reward coupon that works once; own code, a second referral and a non-first booking are refused; the cap stops rewards
- [x] Unit (100 %), DB and e2e tests; browser-checked

**Depends on:** P9-T01

> Done 2026-12-23: Profile → Refer a friend (`/app/refer`, REF code, Copy, WhatsApp share, rewards list); a REF code in the wizard's coupon field gives a flat snapshot and a pending `referrals` row; when the booking is paid the friend gets a one-use RW coupon (past the monthly cap the row is `capped`); a cancel deletes the pending row. Switched OFF by default and the amounts are DRAFT. Owner: run `pnpm db:migrate` on prod (0055), set the real amounts, then switch it on in Admin → Settings → Referrals. Local full `test:db` once timed out in `670-warranty-revisit` (local DB has 650+ old e2e bookings); it passes alone.

### [ ] P9-E6 · Mechanic weekly schedule & slot capacity · `M`
- Mechanics set working days/hours; slots show availability per city based on capacity; dispatch respects schedules (FR-M-16).

### ~~P9-E7 · Customer app on Play Store (TWA)~~ → moved before the pilot as **P7-T11** (ADR-029)

### [ ] P9-E8 · Automated payouts · `M`
- RazorpayX UPI payouts or Razorpay Route linked accounts for weekly mechanic settlements, with reconciliation reports.

### [ ] P9-E9 · In-app chat · `M`
- Customer ↔ mechanic chat per booking (polling on Hostinger; instant realtime is one of the triggers for the Supabase move in ADR-030), with photo sharing, available only during the booking window, and moderation tools.

### [ ] P9-E10 · Google Maps provider · `M`
- Add `lib/maps/google.ts` behind the existing provider interface (ADR-006): Places Autocomplete (New), Geocoding, Routes, and optionally Map Tiles.
- A config switch per capability, e.g. Ola tiles + Google autocomplete.
- Pull this earlier if the ADR-006 switch triggers fire (`maps_lookup_failed` > 15%, complaints).

---

**How to start this phase:** review pilot metrics (`00-overview §6`), support tickets and mechanic feedback. Pick the top 2 epics, write their module specs (`specs/09-module-*.md`), then create `tasks/phase-9.md` sub-tasks in the same format as earlier phases.
