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
