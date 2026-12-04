# 06 — Module: Booking, Dispatch, Start-OTP & Estimates

The heart of GharCare. All rules here are enforced in **server-side service functions** (`web/lib/services/*`, ADR-030; list in `03-data-model.md`). Each runs in one MySQL transaction: lock the booking row (`SELECT … FOR UPDATE`), check the state machine and the caller's permission, make the change, and insert the `booking_events` row. The UI only shows what the services allow.

Function names are TypeScript camelCase (the earlier SQL function names map one-to-one, e.g. `create_booking` → `createBooking`).

---

## 1. Booking state machine

```
                    ┌──────────── cancel (customer free / admin) ────────────┐
                    │                                                        ▼
  create ──► [pending] ──accept/assign──► [assigned] ──startJourney───► [on_the_way]
                ▲   │                        │   ▲                          │
                │   └─ no mechanic found ──► admin alert                    │ markArrived
                └──── unassign / mechanic drops ─┘                          ▼
                                                                       [arrived]
                                                                            │ verifyStartOtp ✓
                                                                            ▼
                                                                      [inspecting]
                                                                            │ submitEstimate
                                                                            ▼
                                                    reject ┌──────── [estimate_sent]
                                                           │                │ approve
                                                           ▼                ▼
                                                     [completed] ◄──── [in_repair]
                                                    (inspection fee)  completeJob

  [cancelled] is reachable from pending / assigned / on_the_way (customer, policy applies)
              and from any non-final state by an admin.
  Final states: completed, cancelled.
```

## 2. Transition table

| From | To | Function | Who | Guards / side effects |
|---|---|---|---|---|
| — | pending | `createBooking` | customer | Address inside active area; date/slot per §3 (today..+14 days, same-day slot must end ≥ 2 h from now, slot enabled); ≤ 5 self-made bookings per IST day (cancelled ones count); fee snapshot; OTP generated; dispatch started |
| pending | assigned | `respondOffer(accept)` | mechanic | Offer still `offered` and not expired; mechanic approved + online + has skill + no other active job overlapping the slot; `SELECT … FOR UPDATE` on booking |
| pending | assigned | `adminAssign` | admin | Mechanic approved; skill + no other active booking in the same date/slot (`MECHANIC_NO_SKILL` / `MECHANIC_BUSY`). Staff can override those two with a reason (kept in the event + audit). Reassign while `assigned` swaps the mechanic (event `reassigned`) |
| assigned | pending | `adminUnassign` / mechanic "can't make it" | admin / mechanic | Mechanic drop counts against their reliability; dispatch restarts |
| assigned | on_the_way | `startJourney` | mechanic | Allowed from 2 h before slot start; location sharing begins |
| on_the_way | arrived | `markArrived` | mechanic | Records distance to the pin. If > 300 m, show a warning but allow it |
| arrived | inspecting | `verifyStartOtp` | mechanic | OTP matches; ≤ 5 attempts (then admin must help); sets `started_at`; location sharing stops and the `booking_live_location` row is deleted |
| inspecting | estimate_sent | `submitEstimate` | mechanic | ≥ 1 item; each amount 0–₹50,000; total computed server-side |
| estimate_sent | in_repair | `respondEstimate(approve)` | customer | Sets `approved_estimate_paise`, `total_due = fee + estimate` |
| estimate_sent | completed | `respondEstimate(reject)` | customer | `total_due = inspection fee`; mechanic must still collect the fee |
| estimate_sent | inspecting | mechanic "revise estimate" | mechanic | Old estimate → `rejected` (superseded) |
| in_repair | completed | `completeJob` | mechanic | Payment method + amount recorded (cash/UPI must equal total_due, or admin adjusts) |
| pending / assigned | cancelled | `cancelBooking` | customer | Free |
| pending / assigned | (same) | `rescheduleBooking` | customer | New date/slot per §3; status unchanged and an assigned mechanic stays assigned (told after commit, may drop); event `rescheduled` with from → to. Same date+slot = no-op |
| on_the_way / arrived | cancelled | `cancelBooking` | customer | Late-cancel fee (`late_cancel_fee_paise`, default ₹49, shown before confirming) |
| any non-final | cancelled | `cancelBooking` | admin | Reason required; audit-logged |

Every transition inserts into `booking_events` and sets the matching timestamp column **in the same transaction**. After commit, the service sends notifications (Phase 6); a cron retry catches any that failed (`02-architecture.md §6.4`).

## 3. Time slots

- Slots: `09_12`, `12_15`, `15_18` (and `18_20` if enabled in `app_settings.slots_enabled`).
- Bookable from **today to +14 days**. Same-day slots are bookable only if the slot ends at least 2 h from now.
- *Future (Phase 9):* slot capacity per city based on online mechanics.

## 4. Dispatch (auto-assignment) — Phase 4

**Goal:** offer each booking to the best nearby mechanic, one at a time, quickly.

```
dispatchNextOffer(booking):            -- one transaction, booking row locked
  if booking.status != 'pending' → stop
  if booking.dispatch_attempts >= max_dispatch_attempts (5) → notify admins "manual assign needed" → stop
  candidates = findNearbyMechanics(booking.lat, booking.lng, booking.category_id, dispatch_radius_km)
      WHERE mechanic.status = 'approved'
        AND mechanic.is_online
        AND mechanic has skill(category)
        AND mechanic has no active job overlapping the booking slot
        AND mechanic was not already offered this booking
        AND last lat/lng inside the bounding box of LEAST(radius, mechanic.service_radius_km)   -- indexed
        AND haversine(last lat/lng, booking lat/lng) <= LEAST(radius, mechanic.service_radius_km)
      ORDER BY score DESC
  if none → retry in 2 min via the cron sweep (up to N times), then notify admins
  create booking_offers(status='offered', expires_at = now() + offer_timeout_seconds)
  dispatch_attempts += 1
  after commit: push → mechanic (the partner home also polls for offers every ~10 s while open)
```

**Geo (ADR-030):** `lat`/`lng` are `DECIMAL(9,6)` columns. A bounding-box filter on indexed `lat`/`lng` narrows the candidates; haversine distance in SQL gives the exact km. Enough for tens or hundreds of mechanics.

**Offer expiry (no second-level cron on shared hosting):**
- An offer is expired as soon as `expires_at` has passed — every read and `respondOffer` checks it.
- The next offer is created right away when the mechanic rejects, and otherwise by the first of: the customer's or admin's status poll (calls `expireDueOffers(booking)`), the partner app's offer poll, or the cron sweep `/api/cron/dispatch` (every minute, or the shortest interval Hostinger allows — P0-T13).
- Worst case without any open screen: the next offer goes out up to one cron interval late.

**Score** (simple and explainable; weights live in `app_settings`):
```
score = 0.6 * (1 - distance_km / radius_km)
      + 0.3 * (rating_avg / 5)            -- new mechanics count as 4.0 until they have 5 reviews
      + 0.1 * acceptance_rate_30d
```

**Accept race:** `respondOffer` locks the booking row (`SELECT … FOR UPDATE`). If the booking is no longer `pending` or the offer has expired, it returns `OFFER_NO_LONGER_AVAILABLE`.

**Future bookings:** a booking for a later day is dispatched when it is created (so the customer gets confirmation early). If nobody accepts, it goes to an admin queue. A daily cron job (`/api/cron/dispatch-future`) re-attempts unassigned future bookings at 8 AM IST.

**Phase 2 (before auto-dispatch):** every booking stays `pending` until an admin assigns it manually from the admin panel.

## 5. Start OTP (proof of visit)

- When a booking is created, a random **4-digit** OTP is generated into `booking_otps` (unique per booking). Only the customer-facing data-access function returns it.
- The **customer** sees it on the booking detail screen once the booking is `assigned` ("Share this code with the technician when they arrive").
- The **mechanic** can never read it. They type it in, and `verifyStartOtp` compares.
- After 5 wrong attempts the OTP is locked. The mechanic taps "Call support". An admin can verify the customer by phone and force-start (audit-logged).
- If the mechanic is more than 300 m from the booking pin when verifying, the job still starts. A `location_mismatch` event is logged and flagged for admin review.

## 6. Estimates

- After inspection the mechanic builds the estimate: line items `{kind: part|labour, name, amount}`. Quick-pick items come from the service's **rate card** (`service_categories.rate_card`, ADR-020), e.g. "Gas refill ₹1,500–2,500". The mechanic picks an item and enters the actual price; custom items are allowed.
- An item priced above its rate-card maximum is allowed but adds the booking flag `estimate_out_of_range`. The customer sees "Above usual range" next to it, and admin reviews it.
- The customer sees: items, total, note, plus "Inspection fee ₹X is included / already counted". Buttons: **Approve** · **Reject** (with optional reason).
- Rules:
  - The repair must not start before approval — that's our trust promise. The UI blocks "Complete" until the estimate is approved or rejected.
  - If the customer rejects, the booking completes with **only the inspection fee** due.
  - The mechanic can revise the estimate (creates a new one; the old one is superseded).
  - Approval must come from the **customer's own account**, never from the mechanic's phone. If the customer can't use the app (no smartphone, no internet), the mechanic taps "Ask support". An admin calls the customer, confirms the estimate, and approves it on their behalf (audit-logged).

## 7. Cancellation policy (configurable)

| When | Who | Fee |
|---|---|---|
| Before mechanic starts journey (`pending`, `assigned`) | Customer | Free |
| After `on_the_way` / `arrived` | Customer | `late_cancel_fee_paise` (default ₹49) — shown in the confirm dialog |
| After OTP (`inspecting` onward) | Customer | Can't cancel. Rejecting the estimate = pay the inspection fee |
| Any time | Mechanic | Can only "drop" while `assigned`. The booking goes back to `pending`; drops lower the mechanic's reliability |
| Any time | Admin | Any non-final state, with a reason |

In v1 the late-cancel fee is recorded only (cash is collected at the next booking or waived). Online collection comes in Phase 7.

## 8. Pricing & money

- `total_due_paise = inspection_fee_paise + (approved_estimate_paise or 0) + cancellation_fee_paise`.
- A **cancelled** booking owes only its `cancellation_fee_paise` (nothing else was delivered), so `cancelBooking` sets `total_due_paise = cancellation_fee_paise`. Any charge for work done before a staff cancel is an admin adjustment (Phase 7).
- Commission (Phase 7): `commission = round(total_due × commission_percent / 100)`. Mechanic earning = total − commission. Both are written to `mechanic_ledger` on completion.
- GST handling and invoice numbering: Phase 7 (business must confirm GST registration status).

## 9. Edge cases checklist

| Case | Behaviour |
|---|---|
| Customer books outside service area | `createBooking` returns `AREA_NOT_SERVICEABLE` → UI shows "Abhi hum is area mein nahi hain" + "Notify me" (stores interest) |
| No mechanic accepts | After max attempts → admin alert. The customer sees "Finding the best technician for you…" and gets a call from ops |
| Mechanic goes offline while assigned | Booking stays assigned. If the mechanic doesn't start the journey within 30 min of slot start → admin alert |
| Mechanic's GPS off / denied | Partner app blocks "Start journey" until location permission is on (with a how-to guide) |
| Two mechanics accept at the same time | Row lock: the first wins, the second gets "Job already taken" |
| Customer app offline while mechanic arrives | OTP is still visible from the cached booking detail (cached on load) |
| Duplicate booking (double tap) | Client disables the button + server idempotency key (`client_request_id` unique per customer). Same key within 10 min → the first booking is returned; after that → `DUPLICATE_REQUEST` (the wizard makes a new key per attempt) |
| Wrong OTP 5 times | Locked → support flow (§5) |
| Payment dispute | Booking flagged → complaint (Phase 8) |

## 10. Error codes (returned by service functions, translated in UI)

`AREA_NOT_SERVICEABLE`, `SLOT_UNAVAILABLE`, `DAILY_LIMIT_REACHED`, `INVALID_TRANSITION`, `NOT_ALLOWED`, `OFFER_NO_LONGER_AVAILABLE`, `MECHANIC_NOT_APPROVED`, `MECHANIC_BUSY`, `MECHANIC_NO_SKILL`, `OTP_INVALID`, `OTP_LOCKED`, `ESTIMATE_INVALID`, `PAYMENT_MISMATCH`, `DUPLICATE_REQUEST`, `WARRANTY_EXPIRED`, `WARRANTY_ALREADY_REQUESTED`, and for assisted booking (§11): `NAME_REQUIRED`, `CONSENT_REQUIRED`, `NOT_A_CUSTOMER`, `ASSISTED_LIMIT_REACHED`.

## 11. Assisted (phone / WhatsApp) booking — FR-D-13, ADR-019

```
Customer calls/WhatsApps support
  → Admin: /admin/bookings/new
      1. Enter phone → search existing customer (shows name, saved addresses, past bookings)
      2. Not found → the service creates the user (phone marked verified) + profile (name) in one transaction —
         no OTP needed now; the customer logs in later with their own phone OTP (Better Auth, ADR-030)
      3. Address: pick saved, or add new with map pin (admin drags the pin while talking — landmark search)
      4. Service, issue chips, slot → adminCreateBooking(source = phone | whatsapp | walk_in)
  → Same lifecycle as an app booking (dispatch, OTP, estimate…)
  → Customer gets an SMS: "Booking GC2612-00042 confirmed. Track: <link>" (link = login with phone prefilled)
```

- **Customer without a smartphone:**
  - SMS updates go out at every key step (FR-C-26), and the start OTP comes by SMS once the booking is assigned.
  - Estimate approval: the admin calls the customer and approves on their behalf (audit-logged, §6).
- **Consent:** the admin reads a short consent script on the call ("Hum aapka naam, number aur address booking ke liye save karenge…"). The admin ticks "Consent taken verbally"; this is stored with the admin id and time.
- Assisted bookings skip the customer's 5-per-day limit, but are capped at 50 per admin per day (abuse guard).
- **As built (P2-T14):**
  - Service `adminCreateBooking` (`lib/services/assisted-booking.ts`), one transaction: lock the admin's profile and count today's (IST) non-app bookings they created → find the caller's `user` by phone, or create `user` (phone verified, placeholder email, no password) + `profiles` (role customer, name, `verbal_consent_at/by`) → saved or new address (a first address becomes the default) → the same checks and insert as an app booking (`insertBookingTx` in `lib/services/bookings.ts`) → audit `booking.create`.
  - Existing callers: a missing name, consent or role is filled in; a name already on file is kept. A technician, staff or deleted account gets `NOT_A_CUSTOMER`.
  - The `created` event has actor `admin` and payload `{code, source}`; `bookings.created_by` is the admin.
  - Lookup: `findCallerByPhone` (`lib/data/admin-customers.ts`) returns name, role, whether bookable, whether consent is on file, addresses, booking count and the last 5 bookings.
  - UI: `/admin/bookings/new` (`components/admin/assisted-booking-form.tsx`). Steps that are missing are marked in red. A double click sends the same `clientRequestId`, so it returns the same booking.
  - After creating, the page shows the booking code and an SMS status. The SMS itself is not sent yet (P6-T10); staff read the code out on the call.
  - The map pin for a new address comes in Phase 4.
  - The customer's first app login goes to the profile step: the name is prefilled, they accept the privacy notice (`consent_at`), and the booking is already in My bookings.
  - The staff bookings list has a Source filter (`?source=`) next to the existing Source column.

## 12. Warranty re-visit — FR-C-25

- Eligible: a `completed` booking with an approved estimate (an actual repair), within `warranty_days` (default 30, Q8) of `completed_at`, with no earlier re-visit.
- Customer: on the booking detail, "Same problem again? Request free re-visit" → short note + optional photo → `requestWarrantyRevisit`.
- Admin reviews (`reviewWarrantyRevisit`). On approval, a new booking is created with `parent_booking_id`, `is_warranty_revisit = true`, inspection fee 0.
- Dispatch offers it to the **original mechanic first**. If they don't accept, normal dispatch follows.
- Parts that need replacing are charged only if the customer approves a new estimate. Labour for the same fault is free.
- Re-visit rates per mechanic feed into partner quality metrics (see `09-module-admin-console.md`).

Each code has a key in `messages/{hi,en}.json` under `errors.*`.
