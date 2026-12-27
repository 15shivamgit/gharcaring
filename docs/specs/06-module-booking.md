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
| — | pending | `createBooking` | customer | Not in maintenance (`BOOKINGS_PAUSED`, AC-T07); a first booking not in a city paused for new customers (`NEW_CUSTOMERS_PAUSED`, AC-T07); address inside an active area (P4-T05: its pin inside an active circle, `isServiceable`; an address without a pin by its city having an active area; staff bookings the same; else `AREA_NOT_SERVICEABLE`); the address has a pin, or is `location_unconfirmed` (P4-T04; else `LOCATION_REQUIRED` — staff bookings may go without a pin), and the pin is copied with the `location_unconfirmed` flag when there is none; date/slot per §3 (today..+14 days, same-day slot must end ≥ 2 h from now, slot enabled); ≤ 5 self-made bookings per IST day (cancelled ones count); the customer isn't blocked by staff (`CUSTOMER_BLOCKED`, AC-T05; also for `adminCreateBooking`); fee snapshot; OTP generated; dispatch started |
| pending | assigned | `respondOffer(accept)` | mechanic | Offer still `offered` and not expired; mechanic approved + online + has skill + no other active job overlapping the slot; `SELECT … FOR UPDATE` on booking |
| pending | assigned | `adminAssign` | admin | Mechanic approved; skill + no other active booking in the same date/slot + works that slot + no chat block between them and the customer (`MECHANIC_NO_SKILL` / `MECHANIC_BUSY` / `MECHANIC_OFF_SCHEDULE`, §3.1; `PAIR_BLOCKED`, §19.6). Staff can override those four with a reason (kept in the event + audit). Reassign while `assigned` swaps the mechanic (event `reassigned`) |
| assigned | pending | `adminUnassign` / mechanic "can't make it" | admin / mechanic | Mechanic drop counts against their reliability; dispatch restarts |
| assigned | on_the_way | `startJourney` | mechanic | Mechanic still `approved` (`MECHANIC_NOT_APPROVED`); allowed from 2 h before slot start (earlier → `NOT_ALLOWED`); location sharing begins |
| on_the_way | arrived | `markArrived` | mechanic | Records the distance to the pin when the phone sends its position. If > 300 m: allowed, but the booking gets the flag `location_mismatch` and a staff-only `flagged` event (the app shows a warning first) |
| arrived | inspecting | `verifyStartOtp` | mechanic | OTP matches; ≤ 5 attempts (then admin must help); sets `started_at`; location sharing stops and the `booking_live_location` row is deleted |
| inspecting | estimate_sent | `submitEstimate` | mechanic | 1–20 items; each amount 0–₹50,000 (`ESTIMATE_INVALID`); total computed server-side; above the rate-card max → flag `estimate_out_of_range` (§6) |
| inspecting | completed | `finishPlanVisit` | mechanic | A plan visit only (P9-T09, §18.3; else `INVALID_TRANSITION`): "Finish visit — nothing to repair"; what is due (₹0 or a carried fee) as `cash` / `upi_direct` like `completeJob`; `payment_status` → `paid`, event `completed` with `planVisit: true` |
| estimate_sent | in_repair | `respondEstimate(approve)` | customer | Sets `approved_estimate_paise`, `total_due = fee + estimate` |
| estimate_sent | completed | `respondEstimate(reject)` | customer | `total_due = inspection fee`; the visit counts as completed; the mechanic still collects the fee and records it with `recordPayment` |
| estimate_sent | inspecting | `reviseEstimate` | mechanic | Old estimate → `rejected` with no `responded_at` (superseded); the mechanic then sends a new one with `submitEstimate` |
| in_repair | completed | `completeJob` | mechanic | Payment method (`cash` / `upi_direct`) + amount + who got the money (`paid_to`: the mechanic, or GharCare's UPI ID when `company_upi_id` is set) recorded; amount must equal `total_due` (`PAYMENT_MISMATCH` — admin adjusts, Phase 7). Or `razorpay` = "Customer pays online" (P7-T02, only while online payments are on, else `PAYMENTS_OFF`): completes with `payment_status` unpaid and no `payments` row; event payload `method: "razorpay"` |
| completed (unpaid) | (same) | `recordPayment` | mechanic | After an estimate rejection, or when the customer chose online but pays cash / UPI after all: the amount collected (`cash` / `upi_direct`, amount = `total_due`, `paid_to` as `completeJob`); `payment_status` → `paid` |
| completed (unpaid) | (same) | `startOnlinePayment` → `confirmOnlinePayment` | customer | Pay online (P7-T02, 05 §6.2): the order's amount is `total_due` read on the server; the Checkout signature must match an order of this booking (`PAYMENT_INVALID`); already paid → `ALREADY_PAID` (start). `payment_status` → `paid`, event `payment_recorded` (actor customer) |
| pending / assigned | cancelled | `cancelBooking` | customer | Free |
| pending / assigned | (same) | `rescheduleBooking` | customer | New date/slot per §3; status unchanged and an assigned mechanic stays assigned (told after commit, may drop); event `rescheduled` with from → to. Same date+slot = no-op |
| on_the_way / arrived | cancelled | `cancelBooking` | customer | Late-cancel fee (`late_cancel_fee_paise`, default ₹49, shown before confirming) |
| any non-final | cancelled | `cancelBooking` | admin | Reason required; audit-logged |

Every transition inserts into `booking_events` and sets the matching timestamp column **in the same transaction**, together with the recipients' `notifications` rows (§13). After commit the push goes out; a cron retry catches any that failed (`02-architecture.md §6.4`).

**Job services** (`lib/services/jobs.ts`, P3-T07) share these answers: a caller with the wrong role → `FORBIDDEN`; a job that isn't assigned to this mechanic (or a booking/estimate that isn't this customer's) → `NOT_FOUND`; any status other than the "From" column → `INVALID_TRANSITION`. Events: `journey_started`, `arrived`, `otp_failed`, `otp_verified`, `estimate_submitted`, `estimate_revised`, `estimate_approved`, `estimate_rejected`, `completed`, `payment_recorded`, and the staff-only `flagged` (`payload.flag`). Razorpay webhooks (P7-T03, 05 §6.3) add `payment_recorded` (actor `system`), `refunded` (refund id, amount) and the staff-only `payment_failed` (Razorpay's error code and reason). A booking that reaches `completed` with a mechanic adds 1 to their `jobs_completed` (approve-and-repair, reject, or a finished plan visit).

## 3. Time slots

- Slots: `09_12`, `12_15`, `15_18` (and `18_20` if enabled in `app_settings.slots_enabled`).
- Bookable from **today to +14 days**. Same-day slots are bookable only if the slot ends at least 2 h from now.
- *Phase 9 (P9-T04):* slot capacity per city, based on the technicians who work that slot (§3.2).

### 3.1 Technician working slots (P9-T03, FR-M-16)
- Each technician picks the slots they work on each weekday (partner Profile → **Working hours**). The app saves the slots they *don't* work (`mechanic_weekly_off`), so a technician who never saved anything works every slot and nothing changes for them.
- The weekday is that of the booking's `scheduled_date` (an India date; Sunday … Saturday). The screen shows only the enabled slots (`slots_enabled`). At least one of them must stay on in the week (`SCHEDULE_EMPTY`); a technician who can't work at all goes Offline instead.
- **Dispatch** never offers a booking in an off slot (§4 candidates). **Staff Offer** refuses it (`MECHANIC_OFF_SCHEDULE`). **Staff Assign** needs a reason, like a busy or unskilled technician (the reason goes into the event and the audit). The assign picker shows "Off this slot" and lists these after the free ones.
- A change only affects new offers. Jobs already assigned stay; the technician calls support to hand one back.
- Being Online is still needed for auto-offers; the schedule only takes slots away.

### 3.2 Slot capacity per city (P9-T04)
- Setting `slot_capacity_enabled` (default **off**; Admin → Settings → Bookings & fees). Off: no limit, as before.
- On: a slot is **Full** for a service in a city when `free technicians − waiting bookings ≤ 0`, where
  - *free technicians* = approved technicians (account not deleted) whose `base_city` is the booking's city, who have that service's skill, work that weekday + slot (§3.1), and have no unfinished booking assigned in that date + slot;
  - *waiting bookings* = that service's `pending` bookings in that city, date and slot with no technician yet.
- Being online, the quality pause and other services' waiting bookings are not counted (a technician with two skills counts for both): it is a simple guard against overbooking, not an exact forecast. A city with no technicians for a service shows every slot Full, so switch it on only once technicians have their skills and working hours set.
- The wizard's step 3 and the customer's reschedule show a Full slot like an unavailable one, labelled **Full**; a day with no open slot and at least one Full says "This day is full. Pick another day." (not "No time left today"). `createBooking` and `rescheduleBooking` check again in their transaction and answer `SLOT_FULL` (a reschedule leaves its own booking out of the count; the same date + slot stays a no-op). Two customers taking the last place at the same moment can both get it; dispatch and staff handle that one extra booking.
- Not checked: staff phone bookings (`adminCreateBooking`, staff decide) and warranty re-visits (they go to the original technician first, §12). Chat blocks (§19.6) aren't counted either: the capacity is a city's, not one customer's.

## 4. Dispatch (auto-assignment) — Phase 4

**Goal:** offer each booking to the best nearby mechanic, one at a time, quickly.

```
dispatch round (advanceDispatch):      -- one transaction, booking row locked
  if booking.status != 'pending' → stop
  if booking.dispatch_attempts >= max_dispatch_attempts (5) → notify admins "manual assign needed" → stop
  candidates = findNearbyMechanics(booking.lat, booking.lng, booking.category_id, dispatch_radius_km)
      WHERE mechanic.status = 'approved'
        AND mechanic.is_online
        AND (mechanic.dispatch_paused_until IS NULL OR <= now)                -- quality pause (AC-T06)
        AND mechanic has skill(category)
        AND mechanic has no active job overlapping the booking slot
        AND mechanic works that weekday + slot (no mechanic_weekly_off row, §3.1)
        AND neither the customer nor the mechanic blocked the other in the chat (§19.6)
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
- The next offer is created right away when the mechanic rejects, and otherwise by the first of: the customer's or admin's status poll (calls `advanceDispatchIfDue(booking)`), the partner app's offer poll (expires that mechanic's own overdue offer, P4-T08), or the cron sweep `/api/cron/dispatch` (every minute, or the shortest interval Hostinger allows — P0-T13).
- Worst case without any open screen: the next offer goes out up to one cron interval late.

**Score** (simple and explainable; weights live in `app_settings`):
```
score = 0.6 * (1 - distance_km / radius_km)
      + 0.3 * (rating_avg / 5)            -- new mechanics count as 4.0 until they have 5 reviews
      + 0.1 * acceptance_rate_30d
      + 0.2 if the mechanic is in-house and `dispatch_prefer_in_house` is on   -- ADR-028
```
The in-house bonus uses salaried capacity first; partners fill the gaps. Until dispatch exists, the admin assign picker lists in-house technicians first among the free, skilled ones while the setting is on (P3-T15).

**Accept race:** `respondOffer` locks the booking row (`SELECT … FOR UPDATE`). If the booking is no longer `pending` or the offer has expired, it returns `OFFER_NO_LONGER_AVAILABLE`.

**Implementation rules (P4-T07, `lib/services/dispatch.ts`):**
- **Rounds.** `advanceDispatch(bookingId)` runs one *round* in one transaction (booking locked): it first expires an open offer whose `expires_at` has passed (event `offer_expired`), then, if the booking is still `pending` and has no open offer, either makes the next offer (event `offer_sent`) or finds nobody (event `dispatch_no_candidates`, next try in **2 min**). Both count as one attempt (`dispatch_attempts` + 1). When `dispatch_attempts` reaches `max_dispatch_attempts` and no offer is open, event `dispatch_exhausted` (staff only): the booking waits for manual assignment (alert: P4-T10, push: P6-T03). So a booking reaches staff after at most ~5 offers × 90 s, or ~10 min when nobody is online.
- **When rounds run.** `bookings.dispatch_retry_at` says when the next round may start (null = not scheduled). `createBooking` / `adminCreateBooking` set it to now and run a round right after commit (a failure there is logged, never fails the booking). A reject runs the next round in the same transaction. Overdue offers and due retries are picked up by the booking status poll (customer or staff, P2-T08) and by the cron sweep `/api/cron/dispatch` (every minute or the shortest interval allowed, 03 §7).
- **Auto-dispatch off (AC-T07, `auto_dispatch_enabled`).** Every round is skipped (no attempt counted), so bookings wait for staff in the dispatch queue; `dispatch_retry_at` is still set as usual, so the sweep picks them up once it is turned back on.
- **No pin, no auto-dispatch.** A booking without `lat`/`lng` (addresses saved before P4-T04) is never offered; staff assign it as in Phase 2.
- **Candidates** (all in SQL, `findNearbyMechanics`): approved, online, has the skill, last location younger than 20 min, inside the bounding box of `dispatch_radius_km` and within `LEAST(dispatch_radius_km, service_radius_km)` by haversine; not busy in that date + slot (an unfinished booking assigned to them); works that weekday + slot (§3.1); no chat block between them and the customer (§19.6); never offered this booking in the current cycle (any outcome; since `dispatch_cycle_at`, P4-T10); no other open offer of their own (one offer on a mechanic's screen at a time).
- **Score inputs.** Weights from the `dispatch_score_weights` setting (default `distance 0.6 · rating 0.3 · acceptance 0.1 · inHouse 0.2`). Rating: `rating_avg`, or 4.0 below 5 reviews. Acceptance rate: accepted ÷ (accepted + rejected + expired) of their offers in the last 30 days; fewer than 5 such offers → 0.8. Ties: nearer first. The score and distance go into the `offer_sent` payload, so staff can see why someone was chosen.
- **Staff offers (AC-T04, `adminOffer`).** From the dispatch queue staff can offer a `pending` booking to one technician they pick. Rules: `booking.assign` and the booking's city (else `NOT_FOUND`); the booking has a pin (else `NOT_ALLOWED`); the technician is in the staff member's cities (else `NOT_FOUND`), approved (`MECHANIC_NOT_APPROVED`), skilled (`MECHANIC_NO_SKILL`), free in the slot (`MECHANIC_BUSY`), works that slot (`MECHANIC_OFF_SCHEDULE`, §3.1), not kept apart from the customer by a chat block (`PAIR_BLOCKED`, §19.6), and online with a fresh location and no other live offer (`MECHANIC_UNAVAILABLE`). In one transaction: the booking's open offer, if any, is withdrawn (reason `staff_offer`), the new offer gets the usual `offer_timeout_seconds` and the distance, event `offer_sent` (actor admin, payload `by: "staff"`), the push to the technician, and audit `booking.offer`. It doesn't count as a dispatch attempt; when it is rejected or runs out, rounds go on as usual (or `dispatch_exhausted` again when attempts are used up).
- **Accept** also checks that the mechanic is still approved and still free in that slot (staff may have assigned them elsewhere meanwhile), and that neither side has blocked the other in the chat since (§19.6); if not, the offer is withdrawn, the next round runs, and the answer is `OFFER_NO_LONGER_AVAILABLE`. Accept → booking `assigned` (event `assigned`, actor = the mechanic, payload `offerId`). Reject → event `offer_rejected`.
- **Withdrawn offers.** Staff assignment (`adminAssign`), cancellation (`cancelBooking`) and rescheduling a pending booking withdraw the open offer in their own transaction (event `offer_withdrawn`). Rescheduling a pending booking and `adminUnassign` set `dispatch_retry_at` = now, so dispatch starts again (with the mechanics not offered yet).
- **Offer row:** `booking_offers` (03 §3); `distance_m` at offer time. The mechanic's push comes with P6-T03; the partner app polls for offers from P4-T08.

**Future bookings:** a booking for a later day is dispatched when it is created (so the customer gets confirmation early). If nobody accepts, it goes to an admin queue. A daily cron job (`/api/cron/dispatch-future`) re-attempts unassigned future bookings at 8 AM IST.
- **Daily restart (P4-T10, `restartFutureDispatch`):** pending bookings with a pin, scheduled today or later, with no open offer and `dispatch_attempts` ≥ max, start a **new cycle**: attempts back to 0, `dispatch_cycle_at` = now, event `dispatch_restarted`, then a round right away. Mechanics asked in an earlier cycle may be asked again (a new day changes who is free and willing). Bookings still in their first cycle, or pinless, are left alone; past-dated pending bookings stay with staff.

**Phase 2 (before auto-dispatch):** every booking stays `pending` until an admin assigns it manually from the admin panel.

## 5. Start OTP (proof of visit)

- When a booking is created, a random **4-digit** OTP is generated into `booking_otps` (unique per booking). Only the customer-facing data-access function returns it.
- The **customer** sees it on the booking detail screen once the booking is `assigned` ("Share this code with the technician when they arrive"). `getBookingForCustomer` returns it only while the booking is `assigned` / `on_the_way` / `arrived` and the code is unused: not while `pending`, and never again once the job has started.
- The **mechanic** can never read it. They type it in, and `verifyStartOtp` compares.
- After 5 wrong attempts the OTP is locked. The mechanic taps "Call support". An admin can verify the customer by phone and force-start (audit-logged).
- If the mechanic is more than 300 m from the booking pin when they mark arrival (`markArrived`, the step just before the OTP), the job still goes ahead. The booking gets the `location_mismatch` flag and a staff-only `flagged` event for admin review.
- A wrong OTP is saved (`attempts` + 1, event `otp_failed`) even though the call answers `OTP_INVALID`; the 5th wrong try answers `OTP_LOCKED`, and so does every try after it. A code that isn't 4 digits is `VALIDATION` and doesn't count.

## 6. Estimates

- After inspection the mechanic builds the estimate: line items `{kind: part|labour, name, amount}`. Quick-pick items come from the service's **rate card** (`service_categories.rate_card`, ADR-020), e.g. "Gas refill ₹1,500–2,500". The mechanic picks an item and enters the actual price; custom items are allowed.
- An item priced above its rate-card maximum is allowed but adds the booking flag `estimate_out_of_range`. The customer sees "Above usual range" next to it, and admin reviews it. A picked item carries the rate card's `key`; the service looks up the max itself and saves `above_range` on the item. Custom items (no key, or a key the card doesn't have) are never flagged.
- Input limits: 1–20 items; name 1–80 characters; amount a whole number of paise, 0–₹50,000; note ≤ 500 characters. Anything else → `ESTIMATE_INVALID`.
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
| A plan visit (§18.3) | Customer / Admin | As above; cancelled before the start OTP gives the plan visit back (a late cancel still pays the late fee) |
| Any time | Mechanic | Can only "drop" while `assigned`. The booking goes back to `pending`; drops lower the mechanic's reliability |
| Any time | Admin | Any non-final state, with a reason |

In v1 the late-cancel fee was recorded only. **P7-T08 collects it**, by the setting `late_cancel_fee_next_booking` (Settings → Bookings & fees):
- **Off (default): pay online.** The cancelled booking shows "Late-cancel fee ₹49" with **Pay ₹49 online** while online payments are on (the same Checkout as a job, 05 §6.2); paid → receipt + invoice with the one late-cancel line. Payments off → "Late-cancel fee ₹49 is due" only.
- **On: added to the next booking.** When the customer (or staff for them, §11) books again, every unpaid late-cancel fee of theirs not yet carried is added to the new booking (`cancellation_fee_paise`, `total_due_paise`); the old bookings get `fee_carried_to` and a staff-only `fee_carried` event, and show "₹49 added to booking GC…". Step 3 of the booking wizard says so before Confirm ("Your unpaid ₹49 late-cancel fee from an earlier booking will be added to this booking's bill"). The technician collects it with the job (or the customer pays it online with the job) and the invoice has a "Late-cancel fee" line. If the new booking is cancelled too, the carried fee stays on it (plus its own late fee, if any) and moves on to the next one.
- A fee already carried stays carried when the setting is changed; a paid fee is never carried.
- **Waive:** staff with `payment.refund` can waive an unpaid, uncarried fee on a cancelled booking (reason required; `waiveCancellationFee`, staff-only `fee_waived`, audit) — e.g. the customer called before the technician left.
- The partner ledger treats a paid late-cancel fee like any paid booking (P7-T04): the partner on the cancelled booking (who made the trip) gets their share; a carried fee goes with the booking that collected it.

## 8. Pricing & money

- `total_due_paise = inspection_fee_paise + (approved_estimate_paise or 0) + cancellation_fee_paise`. Minus `discount_paise` when the booking has a coupon (§17). A plan visit has `inspection_fee_paise = 0` and the partner gets the plan's technician pay as a `plan_visit` ledger credit (§18.3).
- A **cancelled** booking owes only its `cancellation_fee_paise` (nothing else was delivered), so `cancelBooking` sets `total_due_paise = cancellation_fee_paise`. Any charge for work done before a staff cancel is an admin adjustment (Phase 7).
- Commission (Phase 7): `commission = round(total_due × commission_percent / 100)`. Mechanic earning = total − commission. Both are written to `mechanic_ledger` (03 §`mechanic_ledger`) in the transaction that makes the booking **paid** — at completion for cash / UPI, when the payment is captured for online (GharCare never owes a share of money it hasn't received) — for partners only. When the technician kept the money (cash, UPI to their own account) a `collected` entry takes it back, so the balance shows the commission they owe. In-house technicians are salaried (ADR-028): no ledger entries; they collect cash or UPI to GharCare, never UPI to themselves (P3-T15).
- GST handling and invoice numbering: Phase 7 (business must confirm GST registration status).

## 9. Edge cases checklist

| Case | Behaviour |
|---|---|
| Customer books outside service area | Step 2 already marks the address "We don't serve this location yet" and won't continue; it offers **Notify me when you launch here** (an `area_interest` lead, 03 "Notify me"). If it still reaches `createBooking` (an area switched off meanwhile), `AREA_NOT_SERVICEABLE` → step 3 says "We don't serve this area yet…" with a link back to step 2 (P4-T05). Saving an address outside is allowed (a relative's house) |
| No mechanic accepts | After max attempts → admin alert. The customer sees "Finding the best technician for you…" and gets a call from ops |
| Mechanic goes offline while assigned | Booking stays assigned. If the mechanic doesn't start the journey within 30 min of slot start → admin alert |
| Mechanic's GPS off / denied | Partner app blocks "Start journey" until location permission is on (with a how-to guide) |
| Two mechanics accept at the same time | Row lock: the first wins, the second gets "Job already taken" |
| Customer app offline while mechanic arrives | The start code is still visible: the booking detail saves it on the phone when it loads, and the offline page shows it (P3-T11, 02 §8). Opening the app in airplane mode shows the offline page with the active booking (service, code, status, date + slot, address, technician and Call) and its start code, plus the recent bookings, as last saved (P6-T08, ADR-031). Booking actions are disabled until the connection is back |
| Duplicate booking (double tap) | Client disables the button + server idempotency key (`client_request_id` unique per customer). Same key within 10 min → the first booking is returned; after that → `DUPLICATE_REQUEST` (the wizard makes a new key per attempt) |
| Wrong OTP 5 times | Locked → support flow (§5) |
| Payment dispute | The customer reports a problem ("Charged too much") within 7 days → complaint (§15, P8-T03) |

## 10. Error codes (returned by service functions, translated in UI)

`AREA_NOT_SERVICEABLE`, `LOCATION_REQUIRED` (P4-T04: the customer's address has no pin), `SLOT_UNAVAILABLE`, `SLOT_FULL` (§3.2), `DAILY_LIMIT_REACHED`, `INVALID_TRANSITION`, `NOT_ALLOWED`, `OFFER_NO_LONGER_AVAILABLE`, `MECHANIC_NOT_APPROVED`, `MECHANIC_BUSY`, `MECHANIC_NO_SKILL`, `MECHANIC_UNAVAILABLE` (staff offer, AC-T04), `MECHANIC_OFF_SCHEDULE` / `SCHEDULE_EMPTY` (§3.1), `BOOKINGS_PAUSED` / `NEW_CUSTOMERS_PAUSED` (AC-T07), `OTP_INVALID`, `OTP_LOCKED`, `ESTIMATE_INVALID`, `PAYMENT_MISMATCH`, `PAYMENTS_OFF` / `PAYMENT_PROVIDER_ERROR` / `PAYMENT_INVALID` / `ALREADY_PAID` (Pay online, P7-T02), `REFUND_TOO_MUCH` / `REFUND_UNSURE` (P7-T08), `DUPLICATE_REQUEST`, `ALREADY_REVIEWED`, `REVIEW_WINDOW_CLOSED` (§14), `WARRANTY_EXPIRED`, `WARRANTY_ALREADY_REQUESTED`, `COMPLAINT_EXISTS` / `COMPLAINT_WINDOW_CLOSED` (§15), and for assisted booking (§11): `NAME_REQUIRED`, `CONSENT_REQUIRED`, `NOT_A_CUSTOMER`, `ASSISTED_LIMIT_REACHED`. `CUSTOMER_BLOCKED`: staff blocked this customer (09 §6.2), for the app and for phone bookings. Coupons (§17): `COUPON_INVALID`, `COUPON_EXPIRED`, `COUPON_SERVICE`, `COUPON_FIRST_BOOKING`, `COUPON_USED`, `COUPON_LIMIT`, `REFERRAL_SELF`. Plan visits (§18.3): `PLAN_NOT_USABLE`, `PLAN_NO_VISITS`, `PLAN_AFTER_END`, `PLAN_WITH_COUPON`. Chat (§19): `CHAT_CLOSED`, `PAIR_BLOCKED` (staff assign / offer, §19.6).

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
  - SMS updates go out at every key step (FR-C-26), and the start OTP comes by SMS once the booking is assigned (in the assignment SMS; P6-T10, 05 §3.1).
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

- **Eligible** (`revisitBlock`, `lib/bookings/warranty.ts`): a `completed` booking with an approved estimate (`approved_estimate_paise` set — an actual repair), not itself a re-visit, within `warranty_days` (default 30, Q8; 0 = re-visits off) of `completed_at`, and no earlier re-visit of it. A re-visit the customer cancelled before anyone was assigned doesn't count, so they may ask again; a rejected one does.
- **Customer:** on the booking detail, "Same problem again? Request free re-visit" (shown while eligible, with the last day) → `/app/bookings/[id]/revisit`: what is wrong again (10–500 characters), a day + slot (the usual picker) and up to 3 optional photos → `requestWarrantyRevisit`.
- **The request is the booking:** `requestWarrantyRevisit` creates it at once — `pending`, `parent_booking_id`, `is_warranty_revisit = true`, the original's service, address copy and pin, inspection fee 0, total 0 (late-cancel fees are never carried onto it), its own start code, flag `warranty_review` and no dispatch scheduled. Events: `revisit_requested` on both bookings. The customer is told "Re-visit request received"; staff with `booking.view` in the city get "Warranty re-visit to review".
- **While `warranty_review` is set** nothing dispatches it: rounds skip it, staff Assign / Offer answer `REVISIT_NOT_APPROVED`, a reschedule doesn't start dispatch, and it stays out of the dispatch queue and the "needs staff" alerts (it has its own queue and badge). The customer can still reschedule or cancel it (free: it is `pending`).
- **Staff review** (`reviewWarrantyRevisit`, `booking.assign` in the city) from the booking page or **Bookings → Warranty re-visits** (`/admin/revisits`, nav badge = waiting count):
  - **Approve** → the flag goes, dispatch starts (`dispatch_retry_at = now` when pinned); event `revisit_approved`; the customer gets "Free re-visit approved" (SMS `revisit_approved` when they get SMS, 05 §3.1). Audit `booking.revisit_approve`.
  - **Reject** (reason, 3–500, shown to the customer) → `cancelled` by admin, no fee; event `revisit_rejected`; the customer gets "Re-visit not approved" with the reason. Audit `booking.revisit_reject`.
- **Dispatch offers it to the original mechanic first:** in each round, if the original technician is among the eligible candidates (online, free, in range, skilled, not asked yet this cycle, no chat block, §19.6) they get the offer whatever their score. If they reject or let it expire, or aren't eligible, normal dispatch follows. Staff can always offer or assign them directly.
- **Money:** the inspection fee is 0. Parts that need replacing are charged only if the customer approves a new estimate; labour for the same fault is free — `submitEstimate` refuses a labour line above ₹0 on a re-visit (`REVISIT_LABOUR_FREE`). No commission is taken on a re-visit (`postJobLedger`); a ₹0 visit is completed with ₹0 collected, and its invoice shows ₹0.
- **Who sees what:** the customer's re-visit shows "Free warranty re-visit of GC…" (and "Waiting for approval" while flagged); the original shows a link to it. The partner's job shows "Warranty re-visit — no inspection fee, labour free; charge only parts the customer approves".
- Re-visit rates per mechanic feed into partner quality metrics (see `09-module-admin-console.md`): re-visits created in the window, counted against the original job's technician.

Each code has a key in `messages/{hi,en}.json` under `errors.*`.

## 13. Notifications — P6-T03

The service that writes a booking event also inserts one `notifications` row per recipient, in the same transaction (`notifyBookingEvent` / `queueNotifications`, `lib/services/notify.ts`; rules in `lib/notifications/rules.ts`). The push goes after commit (05 §5). The row is also the in-app notification (P6-T04).

Text: `notifications.<type>.title` / `.body` in `messages/*.json`, filled from the row's `params` in the recipient's `preferred_locale` when it is sent, and in the page's language when it is shown in the notification centre (P6-T04, 08 §1.3). Nobody gets a push about something they did themselves; "Booking confirmed" is the one exception (it is the booking's first entry in the notification centre).

| Event (who did it) | Customer | Technician | Admins |
|---|---|---|---|
| `created` (customer, or staff for an assisted booking) | `booking_created` "Booking confirmed" | — | — (dashboard) |
| `offer_sent` (dispatch) | — | the offered one: `offer_sent` "New job nearby" (urgent; expires with the offer) | — |
| `assigned`, by accepting an offer | `booking_assigned` "Technician assigned: {name} will come for your {service} booking" | — (they just accepted) | — |
| `assigned`, by staff | `booking_assigned` | `job_assigned` "Job confirmed" | — |
| `reassigned` (staff) | `booking_assigned` (the new name) | new: `job_assigned`; previous: `job_removed` | — |
| `unassigned` (staff) | — | previous: `job_removed` | — |
| `rescheduled` (customer) | — | the assigned one: `job_rescheduled` | — |
| `journey_started` | `journey_started` "Technician is on the way" | — | — |
| `arrived` | `technician_arrived` "Technician has arrived — share your start code" | — | — |
| `estimate_submitted` | `estimate_ready` "Estimate ₹X — please review" | — | — |
| `estimate_approved` | — | `estimate_approved` "Customer approved ₹X" | — |
| `estimate_rejected` (the visit ends) | — | `estimate_rejected` "Customer rejected — collect what is due ₹X" (the fee, or a plan visit's carried fee — P9-T09) | — |
| `completed` (the technician records the payment) | `job_completed` "Job done — how was it?", the body also says the invoice is ready (P7-T07; a tap opens the rate page, which leads back to the booking and its invoice) | — | — |
| `completed` with "Customer pays online" (P7-T02) | `payment_due` "Job done — pay ₹X" (a tap opens the booking) | — | — |
| `payment_recorded` by the customer or the Razorpay webhook (paid online, P7-T02/T03) | — | `payment_received` "Paid online: ₹X" (not for a cancelled booking's late-cancel fee, P7-T08) | — |
| `refunded` (a refund processed, P7-T08) | `refund_processed` "Refund of ₹X processed — it reaches your account in 5–7 working days" | — | — |
| `cancelled` by the customer | — | the assigned one: `job_cancelled` | — |
| `cancelled` by staff | `booking_cancelled` | the assigned one: `job_cancelled` | — |
| `slot_reminder` (cron `booking-reminders`, 03 §7: an hour before an `assigned` booking's slot) | `visit_reminder` "Technician visit today, {slot}" | the assigned one: `job_reminder` "Job today, {slot}" | — |
| `not_started_alert` (same cron: 30 min into the slot, the journey not started) | — | — | every admin: `job_not_started` "Technician hasn't started" |
| — (cron `ops-watch`, P8-T08: a line on Integrations health is red) | — | — | staff with `settings.edit`: `ops_alert` "Something needs attention" (count + the red lines; opens `/admin/health`; the same list again after 6 h at most) |
| `unassigned_alert` (cron, 03 §7) | — | — | every admin: `booking_needs_staff` |
| `otp_failed` that locks the code (5th wrong try) | — | — | every admin: `otp_locked` |
| set offline by `stale-online-mechanics` (no booking event) | — | `set_offline` "You were set offline — open the app to go online again" | — |
| — (cron `plan-reminders`, P9-T10, §18.4; no booking) | `plan_visit_due` "Time for your {service} visit", `plan_ending` "{plan} ends on {ends}", `plan_ended` "{plan} has ended" (a tap opens the plan's receipt) | — | — |

- No notification: offer rejected / expired / withdrawn, the other dispatch events, notes, photos, `otp_verified` (the customer is there), `estimate_revised` (a new estimate follows) and `payment_recorded` by the technician (they recorded it themselves).
- A tap opens:
  - customer → the booking (`/{locale}/app/bookings/{id}`); `job_completed` → its rate page (`…/{id}/review`, P6-T07);
  - technician → the job (`/{locale}/partner/jobs/{id}`); `offer_sent` and `set_offline` → the partner home; `job_removed` → My jobs (the job is no longer theirs);
  - admins → the booking (`/{locale}/admin/bookings/{id}`).
- Admins are `profiles.role = 'admin'` and not deleted. They turn alerts on from the dashboard (09 §4).
- **SMS instead of the push (P6-T10, 05 §3.1):**
  - Applies to these customer notifications: `booking_created`, `booking_assigned` (with the start code), `journey_started` and `job_completed` (also for `payment_due`, P7-T02: the same "Job done + amount" SMS).
  - Who gets the SMS: customers of a phone / WhatsApp / walk-in booking, and customers with no push subscription on the customer app.
  - Each event gets one or the other, never both.
  - The notification row still goes in, with `push_status = skipped`.
  - Staff can send any of them again from the booking page.

## 14. Reviews — P6-T06 (FR-C-19, FR-M-15)

`submitReview` / `setReviewHidden` in `lib/services/reviews.ts`; the rules (window, tags) in `lib/reviews/rules.ts`, the input check in `lib/validation/review.ts`; reads in `lib/data/reviews.ts`. Screens (P6-T07, 08): the rate page, the rating card on the booking, the home card and the "Job done" push for the customer; `/partner/profile/reviews`; the reviews list with Hide / Show on the staff partner page.

- **Who and when:** the booking's customer, once, when the booking is `completed` (a rejected estimate counts: the visit happened; warranty re-visits too), within **30 days** of `completed_at`. A review can't be changed afterwards.
- **Input:**
  - `rating`: whole stars, 1–5.
  - `tags` (optional, at most 5, no repeats), from the set for the rating:
    - 4–5★: `punctual`, `polite`, `skilled`, `clean_work`, `fair_price`;
    - 1–3★: `late`, `rude`, `poor_work`, `messy`, `overpriced`.
  - `comment` (optional): up to 500 characters, trimmed; empty means none.
- **Errors:** not the customer's booking → `NOT_FOUND`; not completed → `NOT_ALLOWED`; reviewed already → `ALREADY_REVIEWED`; more than 30 days after completion → `REVIEW_WINDOW_CLOSED`; bad input → `VALIDATION`.
- **Writes**, in one transaction (locks: booking → mechanic):
  - the review;
  - the technician's rating, recomputed;
  - the staff-only event `reviewed` (payload `rating`).
- **The rating:**
  - `rating_avg` = the mean of the technician's visible (not hidden) reviews, rounded to one decimal (half up); `rating_count` = how many there are; `0` / `0` with none.
  - It is recomputed from the rows every time, never incremented, so it can't drift.
  - Dispatch uses it (§4: 4.0 until 5 reviews); the customer sees it on the technician card (FR-C-12).
- **Moderation** (`setReviewHidden`, staff):
  - Hide or show a review, with an optional reason (up to 200 characters).
  - A hidden review doesn't count in `rating_avg` / `rating_count` and is shown only to staff and to the customer who wrote it.
  - Each change writes an audit row (`review.hide` / `review.unhide`); hiding a hidden review changes nothing.

## 15. Complaints — P8-T03 (FR-C-21, FR-D-10)

A customer reports a problem with a finished visit; staff work it to a resolution in a queue. One complaint per booking.

**Raising it (customer).**
- Who and when: the booking's customer, while the booking is `completed` and at most **7 days** after `completed_at` (`COMPLAINT_WINDOW_DAYS`). Otherwise `NOT_ALLOWED` (not completed) or `COMPLAINT_WINDOW_CLOSED`. A second complaint on the same booking: `COMPLAINT_EXISTS`.
- Screen `/app/bookings/[id]/report` ("Report a problem"), linked from the booking detail while allowed:
  - **What went wrong?** (one, required):
    - `quality` "The repair didn't work / poor work"
    - `behaviour` "Technician's behaviour"
    - `overcharge` "Charged too much"
    - `damage` "Something was damaged"
    - `other` "Something else"
  - **Tell us what happened** (10–1000 characters, required).
  - Up to **3 photos**: compressed in the browser like the problem photos (WebP ≤ 400 KB), checked again on the server by magic bytes.
  - **Send**, then the booking with "We've got your complaint".
- Service `raiseComplaint` (`lib/services/complaints.ts`):
  - Photo files are written first. Then, in one transaction with the booking locked:
    - the `files` rows (kind `complaint_photo`, owner = the customer)
    - the complaint, which snapshots the booking's technician and city
    - a `raised` event
    - the `complaint_received` notification
  - Files are removed again if the transaction fails.

**Statuses.** `open` → `in_progress` → `resolved`, and `resolved` → `in_progress` when staff reopen it. Anything else: `INVALID_TRANSITION`.

**Working it (staff, `complaint.manage` in the booking's city; otherwise `NOT_FOUND`).**
- **Start working on it**: `open` → `in_progress`. The staff member becomes the assignee if there is none. Notifies `complaint_in_progress`.
- **Internal note** (≤ 1000): never shown to the customer.
- **Resolve**: a **resolution note for the customer** is required (10–1000). It sets `resolution_note`, `resolved_by`, `resolved_at` and notifies `complaint_resolved`. It can be done straight from `open`. Money goes back through Refunds (P7-T08) on the booking; the note says what was done.
- **Reopen** (with a reason, ≤ 1000): `resolved` → `in_progress`. It clears the resolution fields (the old note stays in the timeline) and notifies `complaint_in_progress` again.
- Each change locks the complaint row, writes a `complaint_events` row and is audited:
  - audit actions `complaint.start`, `complaint.note`, `complaint.resolve`, `complaint.reopen`
  - target `complaints`; payload: from / to status, and the note's length (not its text)

**Timeline.**
- Staff see every event: who, when, from → to, and the text of notes and reasons.
- The customer sees, on the booking: the complaint's category, its status, what they wrote and their photos, and the steps "Received", "We're working on it" and "Resolved" with times, plus the resolution note. Internal notes and reopen reasons stay hidden.

**Notifications** (customer, open the booking):
- `complaint_received` "We've got your complaint" — "About booking {code}. We'll look into it within 2 working days."
- `complaint_in_progress` "We're working on your complaint" — "Booking {code}: our team is looking into it."
- `complaint_resolved` "Your complaint is resolved" — "Booking {code}: see what we did."

Staff can edit their text like the other templates (AC-T08).

**Who else sees it.**
- The technician never sees the complaint or its photos.
- It counts in their **complaint rate** (complaints about their jobs ÷ jobs completed, 30 days; 09 §6.3 performance and the Quality list).

**Privacy.**
- Complaint photos are readable only by the customer and by staff with `complaint.manage` in the city.
- When the customer's account is erased (guides/05 §5.1), the description is emptied and the photos are deleted (rows and files). Category, status, the resolution and the staff events are kept.
- The data export (§5.1) includes the customer's complaints.

## 16. Scrap (kabadi) pickup — P8-T18 (ADR-039)

A service whose category has `kind = scrap`. The customer books a pickup like any service; the partner **weighs the scrap and pays the customer** at the published buying rates; GharCare earns a **margin per kg (or per piece)** from the partner. The booking statuses and the state machine (§1–§2) are the same; only what happens in `inspecting` → `completed` differs.

**Buying rates** (`service_categories.buy_rates`, admin-edited, 1–30 rows): `{key, en, hi, unit: kg | piece, rate_paise, margin_paise}`.
- `rate_paise` (per kg or per piece) is what the **customer gets**; shown publicly ("We buy at").
- `margin_paise` (per kg or per piece) is what the **partner pays GharCare** on top; staff-only. Both 0–₹10,000.
- A scrap category's visit fee is always ₹0 (the form hides it; the service saves 0), and it has no repair rate card. Owner's first rates are DRAFT.

**Booking rules (differences only).**
- `bookings.service_kind` is copied from the category at creation, so later edits to the category don't change running bookings.
- Fee snapshot ₹0; `total_due_paise` stays 0 for the whole booking.
- No late-cancel fee (§7): cancelling is always free. Unpaid late-cancel fees from earlier bookings are **not** carried into a scrap booking (they wait for the next repair booking).
- No warranty re-visit (§12): a scrap booking never has an approved estimate, so `revisitBlock` answers `REVISIT_NOT_ALLOWED`.
- No payment, invoice or refund: `payment_status` stays `unpaid`, and screens never ask the customer to pay. Reviews (§14) and complaints (§15) work as usual.
- The settings check "late-cancel fee ≤ the lowest visit fee" and the `inspection_fee_from` token ignore scrap categories.

**Flow (`lib/services/scrap.ts`).**

| From | To | Function | Who | Guards / side effects |
|---|---|---|---|---|
| inspecting | estimate_sent | `submitScrapOffer` | mechanic | Lines `{key, qty}`: 1–30, keys unique and in the category's buying rates (no custom items); kg lines 0.001–2,000 kg (stored in grams), piece lines 1–100; note ≤ 500; total ≤ ₹1,00,000. Else `SCRAP_INVALID`. Rates are copied into the offer. Event `scrap_offer_sent` |
| estimate_sent | inspecting | `reviseEstimate` | mechanic | The pending offer → `declined` with no `responded_at` (superseded); event `estimate_revised` |
| estimate_sent | in_repair | `respondScrapOffer(accept)` | customer | Event `scrap_offer_accepted` |
| estimate_sent | completed | `respondScrapOffer(decline)` | customer | Optional reason ≤ 300; nothing is paid or charged; event `scrap_offer_declined`; counts as a completed job |
| in_repair | completed | `payScrapOffer` | mechanic | Method `cash` / `upi_direct`; the amount must equal the offer's total (`PAYMENT_MISMATCH`). Sets `paid_method`, `paid_at`; event `scrap_paid`; partner ledger `scrap_margin` (below) |

- Amount per line = `round(rate_paise × grams / 1000)` for kg, `rate_paise × pieces` for pieces; the margin the same way. Totals are computed on the server.
- Only the customer's own account accepts (as with estimates, §6). A customer who can't use the app tells the technician to **Ask support**.
- **Ledger** (partners only, in the `payScrapOffer` transaction): one `scrap_margin` entry `−margin_total` (booking id, no payment id; note "on 12.5 kg"), skipped when 0. In-house technicians write nothing (ADR-028). The money the partner paid the customer is the partner's own and is not in the ledger.

**What each side sees.**
- **Partner job** (`inspecting`): "Weigh & pay" — each buying rate with a quantity box (kg with up to 3 decimals, or pieces), the line amount and the total the customer gets, live; a note. `estimate_sent`: "Waiting for the customer to accept ₹X" + Revise. `in_repair`: "Pay the customer ₹X" with Cash / UPI and a confirm step. Margins are not shown to the partner here; they see the charge in Earnings.
- **Customer booking**: `estimate_sent` → the offer card (items, weight × rate, total "You get ₹X", note) with **Accept & get paid** / **Decline**. `completed` with a paid offer → **Pickup slip** (items, total paid, method, time). Never a Pay button or invoice.
- **Admin booking detail**: the offers (items, totals, margin, status, paid method/time).
- **Public**: the service shows "Free pickup" instead of a visit fee (home rate cards, `/services`, the service page, the booking wizard), and the service page has a "We buy at" table (rate per kg/piece) instead of the price card. There the fee row reads "Pickup charge", the issue chips are "What we pick up", and the note says nothing is taken until the customer accepts the offer. The partner's job page words the offer for the partner ("Waiting for the customer", "Customer gets"); the admin timeline names the scrap events.

**Notifications** (§13): `scrap_offer_sent` → customer `scrap_offer` "Your scrap: ₹{amount}"; `scrap_offer_accepted` → technician `scrap_accepted`; `scrap_offer_declined` → technician `scrap_declined`; `scrap_paid` → customer `scrap_paid` "You got ₹{amount} for your scrap". `{amount}` is the offer total.

**Errors:** `SCRAP_INVALID`, plus the job errors of §2 (`FORBIDDEN`, `NOT_FOUND`, `INVALID_TRANSITION`, `PAYMENT_MISMATCH`). Calling the repair functions (`submitEstimate`, `respondEstimate`, `completeJob`, `recordPayment`) on a scrap booking, or the scrap functions on a repair booking → `NOT_ALLOWED`.

## 17. Coupons & referrals — P9-E5 (ADR-040)

### 17.1 Coupons (P9-T01)
A coupon is created by staff with `coupon.manage` (Admin → Coupons):

| Field | Rule |
|---|---|
| code | 4–20 of `A–Z 0–9`, saved upper-case, unique; may not start with `REF` or `RW` (kept for referral codes and rewards) |
| kind, value | `flat`: ₹ off (value in paise, ≤ ₹5,000) · `percent`: 1–100 % off, optional cap `max_discount_paise` |
| services | Empty = every repair service; else only these categories |
| valid_from / valid_until | IST dates, both optional; the code works from the start of `valid_from` to the end of `valid_until` |
| max_uses | Optional total number of (not cancelled) bookings |
| first_booking_only | Only for a customer with no earlier booking that wasn't cancelled |
| owner_id | Set on referral rewards only: just that customer may use it |
| active | Off = the code stops working at once; bookings already made keep their discount |

**Using one (customer app, the wizard's last step):** "Have a coupon or referral code?" → Apply checks it (`checkCoupon`) and shows the discount on the visit fee ("₹49 off — more off the final bill if it's a percent coupon"); Confirm booking sends the code with the booking and `createBooking` applies it again inside the booking transaction (the coupon row is locked, so a use limit can't be passed by two bookings at once). An invalid code at Confirm fails the booking with the coupon error; the customer removes the code or fixes it. Assisted (staff) bookings take no code in v1.

**Checks, in order** (each fails with its error code): unknown, switched off, not this customer's (`owner_id`) or not started → `COUPON_INVALID`; past `valid_until` → `COUPON_EXPIRED`; not for this service, a scrap pickup or a warranty re-visit → `COUPON_SERVICE`; first booking only and the customer has another booking that isn't cancelled → `COUPON_FIRST_BOOKING`; this customer already has a booking (not cancelled) with it → `COUPON_USED`; `max_uses` reached → `COUPON_LIMIT`.

**The discount** — `bookings.coupon` keeps a snapshot `{ code, kind, value, maxPaise }` and `bookings.discount_paise` the current amount:
- bill = `inspection_fee_paise + (approved_estimate_paise or 0)` (never the carried late-cancel fee);
- flat → `min(value, bill)`; percent → `min(bill × value / 100 rounded to whole rupees, maxPaise or bill)` (no paise to collect in cash);
- `total_due_paise = bill + cancellation_fee_paise − discount_paise` (replaces §8's formula); set at booking (on the visit fee), and again when the estimate is approved or rejected;
- a cancelled booking owes only its cancellation fee: `discount_paise = 0`, and the coupon (or referral, §17.2) is free again — the cancelled booking no longer counts as a use.

**Money:** GharCare pays the discount. `postJobLedger` takes commission on `paid + discount` and writes `discount_credit +discount` for a partner, so the partner's balance is what it would have been without the coupon. A booking whose discount covers the whole bill completes with a ₹0 payment (as a warranty re-visit does) and still credits the partner; "Pay online" (customer) and "Customer pays online" (partner) are hidden while less than ₹1 is due, Razorpay's smallest order. The invoice has a "Discount (CODE)" line; its total is what the customer paid.

**Shown:** the customer's booking (fee rows, estimate total, receipt), the partner's job page ("Discount (paid by GharCare)" — the partner still collects `total_due`), the admin booking detail, Admin → Coupons (uses so far).

### 17.2 Referrals (P9-T02)
Off until `referral_enabled` is on. Settings (Admin → Settings → Referrals, DRAFT values): `referral_new_discount_paise` ₹50 (the new customer's flat discount), `referral_reward_paise` ₹50 (the friend's reward coupon), `referral_reward_valid_days` 90, `referral_monthly_cap` 10 (rewards per referrer per IST month).

- **Code:** `profiles.referral_code` = `REF` + 6 characters (`A–Z 2–9`, no look-alikes), made the first time the customer opens **Refer a friend** (`/app/refer`). The page shows the code, a WhatsApp share button (the message has the code and the site link), how it works, and the customer's reward coupons with their expiry.
- **Using a friend's code:** typed in the same wizard field. Rules: referrals on; a real customer's code; not your own (`REFERRAL_SELF`); your first booking (`COUPON_FIRST_BOOKING`, as above); you were never referred before — a `referrals` row exists only while the booking isn't cancelled (`COUPON_USED`). The booking gets a flat coupon snapshot of `referral_new_discount_paise` (no `coupon_id`) and a `referrals` row (`pending`).
- **Reward:** in the transaction that makes the referee's booking **paid** (cash / UPI completion, payment after a rejected estimate, captured online payment), if its bill was more than ₹0: the friend gets a coupon `RW…` (flat `referral_reward_paise`, `owner_id` = friend, one use, valid `referral_reward_valid_days` IST days, any repair service) → `rewarded`. If the friend already has `referral_monthly_cap` rewards this IST month → `capped`, no coupon. A cancelled referee booking deletes its `referrals` row.
- Not done in v1 (PARKING-LOT): device checks, a referral link that fills the code in, a notification when a reward arrives.

## 18. AMC plans — P9-E4 (ADR-041)

An AMC plan is a yearly care pack for one service, e.g. "AC Care: 2 services a year". The customer pays **once, up front**. Each visit the plan includes has **no visit fee**; a repair found on the visit is quoted and paid as usual. Visits are **not** booked automatically: when one is due, GharCare reminds the customer and they book it themselves. GharCare pays the technician a **fixed amount per plan visit**.

### 18.1 Plans (P9-T07)
Staff with `plan.manage` (super admin, ops manager) create plans in **Admin → Plans**:

| Field | Rule |
|---|---|
| name (en, hi) | 3–80 characters each |
| summary (en, hi) | Up to 300 characters each; what the customer gets ("2 AC services in a year; no visit fee; repairs quoted as usual") |
| service | One repair service (`kind = repair`; not scrap or waste pickup) |
| visits | 1–12 visits with no visit fee |
| months | 3–24, the plan's length from the day it is paid |
| price | ₹1–₹50,000 (paise), what the customer pays once |
| technician pay | ₹0–₹5,000 per visit, credited to the partner when the visit is completed (§18.3) |
| active | Off (the default) = not offered; plans already sold keep working |
| sort order | 0–999, lower first |

- The list shows each plan with its service, visits, months, price, technician pay and the **margin**. The margin is `price − visits × technician pay`, shown as "about ₹X before payment fees". The plan's price and its pay to technicians can't make that margin negative (`PLAN_MARGIN`).
- Every save is audit-logged (`plan.create` / `plan.update`).
- A plan with sales can be edited and switched off but not deleted. Buyers keep the terms they paid for: a sold plan keeps a snapshot (§18.2).
- **Seed (DRAFT, off):** "AC Care" (AC repair, 2 visits, 12 months, ₹349, technician ₹150 per visit) and "RO Care" (RO service, 4 visits, 12 months, ₹349, technician ₹75 per visit). The owner sets the real prices before switching them on.

### 18.2 Buying a plan (P9-T08)
**Where.** Active plans are shown in the customer app at **`/app/plans`** ("Care plans": the customer's own plans first, then the plans they can buy), linked from Home (a card, only while a plan is active) and Profile (**My plans**). The public **`/plans`** page lists the active plans with their price and a "Buy in the app" button (sign-in first); with none active it says plans are coming soon and is left out of the sitemap. Both lists are cached under the `plans` tag, refreshed when staff save a plan or a service.

**Buying online** (`/app/plans/buy/[planId]`): the plan's summary, the customer's addresses to pick from (the plan is for that home; none → "Add an address" first), and **Pay ₹X**. The browser sends only the plan id and the address id; the price comes from the database.
1. `startPlanPurchase` checks: a customer, not blocked (`CUSTOMER_BLOCKED`); the plan exists and is active and its service is on (a switched-off service hides its plans: they can't be booked); the address is theirs, live, and served (`isAddressServed`, like a booking: else `AREA_NOT_SERVICEABLE`); no plan for the same service at the same address is active (`PLAN_ACTIVE`); online payments are on (`PAYMENTS_OFF`). It reuses a fresh `pending` purchase of the same plan and address while the plan's terms are unchanged (name, service, visits, months, price, technician pay; 12 h, like bookings), else creates a Razorpay order (receipt and note `customer_plan_id`) and saves a `pending` `customer_plans` row with the snapshot.
2. Razorpay Checkout opens (the booking flow's client, 05 §6.2).
3. `confirmPlanPurchase` checks Checkout's signature and that the order is this customer's pending purchase, then in one transaction — the customer's profile row locked first, like a sale — makes it `active`: `paid_at` now, `starts_on` = today (IST), `ends_on` = the same day `months` later (the 31st becomes the month's last day), `visits_used` 0. The page opens the plan's receipt. If another plan for that service became active at that home meanwhile (a phone sale, or a second order paid), the purchase is not started: it becomes `cancelled` with the payment and `paid_at` kept, shown as **Refund due** to the customer and staff, and logged for the owner to refund — never two active plans for one service at one home.
4. The `payment.captured` webhook (05 §6.3) does the same for an order it finds among `customer_plans` (the customer closed the app after paying). A second payment on an already active purchase is logged and left for the owner to refund in Razorpay's dashboard; `payment.failed` on a plan order is recorded and changes nothing.

**Selling by phone** (staff with `plan.sell`: super admin, ops manager, ops agent; their cities): the customer's admin page has a **Plans** tab with their plans and **Sell a plan** — plan, one of the customer's addresses, UPI or cash, and an optional reference (UPI ref, up to 40 characters). The customer's profile row is locked first; a deleted account answers `NOT_FOUND`, a blocked one `CUSTOMER_BLOCKED`, an address outside the staff member's cities `NOT_FOUND` before anything else is checked. Then the same checks as online (active plan, served address, `PLAN_ACTIVE`, read with a lock); the plan is `active` at once with `method` `upi`/`cash`, `sold_by` the staff member, audit `plan.sell`.

**What the customer sees after paying** (`/app/plans/[id]`): the receipt — receipt number `GCP-` + the last 8 characters of the id, plan name, service, address, visits left of visits, valid from–until, amount, how it was paid and when. A `pending` purchase shows "Payment not finished", its receipt number and a link back to Buy; My plans lists it for 24 hours after it was started. A refund-due purchase (no visits shown) says the home already had an active plan for the service and GharCare will refund the money. An active plan past its `ends_on` shows "Ended" (the P9-T10 cron marks it `expired`).

**Not in P9-T08:** plan visits (§18.3), reminders and renewal (§18.4), refunds (the owner refunds in Razorpay's dashboard; staff will cancel plans in a later task), and plan money in Admin → Payments, the GST export and the dashboard (Admin → Plans totals come in P9-T10). The receipt is not a tax invoice.

Errors: `FORBIDDEN`, `NOT_FOUND` (plan off or missing, not their address or purchase, a deleted customer, an address outside the staff member's cities), `CUSTOMER_BLOCKED`, `AREA_NOT_SERVICEABLE`, `PLAN_ACTIVE`, `PAYMENTS_OFF`, `PAYMENT_PROVIDER_ERROR`, `PAYMENT_MISMATCH` (the price changed while the order was made: "check the page again"), `PAYMENT_INVALID`, `VALIDATION`. The buy page shows plan wording for `PAYMENT_MISMATCH`, `PAYMENT_INVALID` and `CUSTOMER_BLOCKED` (the general texts talk about bookings). `/plans` is a reserved page slug and a menu target.

### 18.3 Plan visits (P9-T09)
A plan visit is an ordinary repair booking that uses one of the plan's visits: no visit fee, the same lifecycle (dispatch, start OTP, estimate), repairs quoted and paid as usual. Owner's choices (2026-12-25): a late cancel gives the visit back and the usual late-cancel fee applies; a visit with nothing to repair is closed with **Finish visit — nothing to repair**.

**Usable plan** (`planUseProblem`, `lib/plans/purchase.ts`; the wizard and caller lookup read `lib/data/plan-visits.ts`): `status = active` (not pending, cancelled / refund due or expired), `ends_on ≥ today` (IST; the P9-T10 cron marks it `expired` the next day), `visits_used < visits`, for that service (`category_id`) at that address (`address_id`), and the visit's day on or before `ends_on`.

**Customer — booking wizard, step 3** (`/app/book/[service]/slot`): when the chosen address has a usable plan for the service, a choice **"Use my plan — no visit fee"** (on by default) shows the plan name and "N of M visits left · valid till 24 Dec 2027". While it is on, the fee row says "Visit fee ₹0 · covered by your plan", the coupon box is hidden (a plan visit takes no coupon or friend's code) and days after the plan's last day can't be picked; switching it off is an ordinary booking with the visit fee and the coupon box. A carried late-cancel fee (§7) is still added and shown. The plan receipt (`/app/plans/[id]`) has **Book a visit** (the service's wizard) while the plan is usable.

**Staff — phone booking** (`/admin/bookings/new`, `booking.create_assisted`): the caller lookup also returns the caller's usable plans at their saved addresses in the staff member's cities. When the picked saved address and service have one, a **"Use plan: no visit fee (N visits left)"** checkbox is offered (off by default; staff ask the customer); a new address can't use a plan.

**Creating it** (`insertBookingTx`, both paths, `customerPlanId` from the browser = an id only): after the address, service, area, slot-capacity, daily-limit and carried-fee checks, the plan row is locked (`FOR UPDATE`; lock order profile → bookings → customer_plans) and checked: it is this customer's, for this address and service, `active`, not ended — else `PLAN_NOT_USABLE`; a visit is left — else `PLAN_NO_VISITS`; the visit's day is on or before `ends_on` — else `PLAN_AFTER_END`; no coupon or referral code was sent with it — else `PLAN_WITH_COUPON`; scrap pickups never use a plan (`PLAN_NOT_USABLE`). Then the booking gets `customer_plan_id`, `inspection_fee_paise = 0`, `total_due_paise = carried fee`, and `visits_used + 1` in the same transaction; the `created` event payload has `{ customerPlanId, plan: "GCP-…" }`. A double tap (same `client_request_id`) returns the first booking and uses one visit. Slot capacity and the daily limit apply as for any app booking; staff bookings skip capacity, as today.

**Rescheduling** (customer, §2): a plan visit can't move past the plan's last day (`PLAN_AFTER_END`); the picker leaves those days out.

**Cancelling** (`cancelBooking`, §7): a plan visit cancelled before the start OTP (`started_at` empty: customer at any allowed status, staff before the visit started) gives the visit back (`visits_used − 1`, never below 0) and the `cancelled` event says `planVisitReturned: true`; the customer's late cancel (on the way / arrived) still charges the late-cancel fee. A staff cancel after the start OTP keeps the visit used. The customer's cancel sheet and the staff cancel dialog say which will happen (the same rule, `planVisitReturns`).

**Finishing a visit with nothing to repair** (partner, `finishPlanVisit`): on a plan visit in `inspecting` the job page offers **Finish visit — nothing to repair** instead of only an estimate. It opens the usual collect sheet for what is due (₹0, or a carried late-cancel fee — cash or UPI, never online), records the payment and completes the booking (`inspecting → completed`, event `completed` with `{ planVisit: true }`), posts the ledger, issues the invoice and tells the customer as for any completed job. Not a plan visit, or not `inspecting` → `INVALID_TRANSITION`. A visit with a repair goes through the estimate as usual; a rejected estimate completes with only the carried fee (usually ₹0) due and the partner records it (§6).

**Money** (§8): the visit fee is 0, so the bill is the approved repair plus any carried fee. When the booking becomes paid (cash / UPI at completion or Finish visit, the ₹0 record after a rejected estimate, or the online capture) the partner ledger gets `plan_visit + technician pay` (the purchase's snapshot `customer_plans.technician_pay_paise`, note = receipt `GCP-…`) next to the usual entries — even when nothing was paid; no commission on it. Commission stays on `paid + discount` (the repair part, plus any carried fee, as for every booking). In-house technicians get no entries (ADR-028); a cancelled plan visit whose late fee is paid gets no `plan_visit`. The partner sees the pay before accepting: the offer card and the job page say "Plan visit · GharCare pays you ₹150", the estimate builder says "No visit fee (plan)", earnings list "+₹150 plan visit (GharCare pays)".

**What each screen shows:** customer booking detail — fee row "Visit fee ₹0 · covered by your plan GCP-…" (link to the plan), estimate card and reject sheet in plan wording ("nothing else is due"), the receipt and invoice's visit-fee line "Visit fee (plan GCP-…) ₹0"; admin booking — a **Plan visit** badge (link to the customer's Plans tab), the plan line in the amounts, the plan on the `created` event and "visit given back" on `cancelled`; the bookings CSV gets a `plan_receipt` column (appended last).

**Not in P9-T09:** reminders when a visit is due, renewal and expiry (§18.4); staff changing a plan's visits by hand; a first-booking coupon or friend's code still counts a plan visit as a booking (§17); warranty re-visits of a plan visit's repair are free as usual and never use a visit (`requestWarrantyRevisit` copies no plan).

Errors: `PLAN_NOT_USABLE`, `PLAN_NO_VISITS`, `PLAN_AFTER_END`, `PLAN_WITH_COUPON` (and the usual booking errors).

### 18.4 Reminders, renewal and expiry (P9-T10)
Owner's choices (2026-12-25): a plan is renewed by **buying it again once it has ended** (while it is active the home's `PLAN_ACTIVE` check refuses a second one, §18.2; a plan past its `ends_on` no longer counts, so this works the day after it ends, before the cron has run); the reminders go as **in-app notification + push only** (no SMS or WhatsApp).

**Cron `plan-reminders`** (`/api/cron/plan-reminders`, daily at 04:30 UTC = 10:00 IST, 03 §7) runs `runPlanReminders`. "Today" is the IST day. It runs three steps, in this order; each plan is handled in its own transaction with its row locked and its condition read again (two runs at once send one message), in pages of 200 for up to 60 s per run (the rest go on the next run). Safe to run twice. Answers `{ expired, ending, due }`.

1. **Expire.** An `active` plan whose `ends_on` is before today becomes `expired`; visits not used lapse. A plan visit already booked (its day is on or before `ends_on`, §18.3) goes ahead as booked; cancelling it later still gives the (lapsed) visit back, which changes nothing. The customer gets `plan_ended` "{plan} has ended" — only while that plan is still on sale (plan on and its service on) and the home doesn't already have that service's plan again (bought after `ends_on`, before the cron ran), since the message asks them to buy it again; otherwise the plan expires silently.
2. **Ending soon.** An `active` plan with `ends_on` 0–15 days from today and no `end_reminded_at` gets `plan_ending` "{plan} ends on {ends}" ("{left} of {visits} visits left; a visit booked until then has no visit fee" — no call to buy again, which `plan_ended` makes when the plan is on sale); `end_reminded_at` = now.
3. **Visit due.** Visits are spread evenly over the plan: with `L` = the days from `starts_on` to `ends_on`, visit `k` (0, 1, … `visits − 1`) is due on `starts_on + floor(k × L / visits)` days, and its reminder goes on that day — but never before `starts_on + 7` (the first visit: a week after buying, if none is booked yet). For an `active` plan, take the latest visit `k` whose reminder day has come; if `visit_reminders_sent ≤ k`: when `visits_used ≤ k` (that visit isn't booked or used yet) the customer gets `plan_visit_due` "Time for your {service} visit" (visits left, no visit fee, book in the app); either way `visit_reminders_sent` = `k + 1`. Plans with nothing due today are passed over without a transaction (read first, checked again under the lock), so a run spends its 60 s on the plans that are due. So each visit is reminded at most once, and a customer who ignored one gets only the latest. No visit reminder within the last 15 days (step 2 says the same). Example: AC Care, 2 visits, 1 Jan 2027 – 1 Jan 2028 → visit 1 reminder 8 Jan 2027 if none booked, visit 2 reminder 2 Jul 2027 if fewer than 2 used, ending reminder 17 Dec 2027, `expired` on 2 Jan 2028.

Messages go only to customers who are not deleted or blocked: the plan still expires, and a reminder for them is skipped without being marked (a visit already booked is still marked). The three types are customer notifications without a booking (06 §13): long TTL, the topic (push `Topic` and on-screen tag) is the customer plan's id without dashes, so the latest message about a plan replaces an older one but two plans don't replace each other; a tap opens the plan's receipt `/{locale}/app/plans/{customerPlanId}`. Params: `plan_en` / `plan_hi` (snapshot names), `service_en` / `service_hi`, `left`, `visits`, `ends_en` / `ends_hi` (the last day with the year), `customerPlanId`. Staff can edit their texts in Admin → Communication like the others.

**Customer.** The receipt of an ended plan (`expired`, or active past `ends_on`) says it has ended and shows **Buy again** (→ `/app/plans/buy/[planId]`) while that plan is on sale (the cached list of plans on sale); otherwise only the Ended chip.

**Admin → Plans totals** (`plan.manage`): above the list, **Sold** (purchases paid and started: `active` or `expired`), **Active now** (`active`, `ends_on ≥ today`), **Revenue** (the price of the sold ones, "before payment fees") and, only when there are any, **Refund due N** (orange; paid but not started, §18.2 — the owner refunds in Razorpay); each plan row also shows its own sold, active and revenue.

**Not in P9-T10:** staff cancelling or extending a plan, refunds in the app, plan money in Admin → Payments / GST export / dashboard, auto-renewal.


## 19. In-app chat — P9-E9 (ADR-042)

A chat per booking between the **customer** and the **assigned technician**, so they can sort out small things ("Gate no. 2", "bring the remote", a photo of the model plate) without a phone call. Hostinger has no WebSockets (ADR-030), so the open chat **polls**. Owner's choices (2026-12-26): the chat opens when a technician is assigned and closes **24 hours after** the job is completed or cancelled; **photos** can be sent; **staff can read** a booking's chat and **hide** a message.

### 19.1 Messages and the window (P9-T11)
- **Who.** The booking's customer and its assigned technician (partner or in-house). Staff don't write in the chat (they call). Each message keeps the technician the booking had when it was sent (`booking_messages.mechanic_id`).
- **Open** (`chatOpen`, `lib/bookings/chat-rules.ts`, pure, shared by the service and the screens): a technician is assigned and the booking is `assigned`, `on_the_way`, `arrived`, `inspecting`, `estimate_sent` or `in_repair`; or it was `completed` / `cancelled` less than 24 h ago (`completed_at` / `cancelled_at`) and still has its technician. Pending (nobody assigned yet), unassigned, and past the 24 h: closed. A block between the two (§19.6) closes it too.
- **Reading.** The customer always sees all messages of their booking (also from an earlier technician, shown as "Technician"). A technician sees only the messages sent while they were the booking's technician (`mechanic_id` = them), until **7 days** after the job ended (like the street line, ADR-036); after a reassignment the previous technician no longer sees the chat. A closed chat is read-only: "Chat closed — call GharCare for help" (customer) / "Chat closed" (technician).
- **A message:** text 1–1000 characters (trimmed; line breaks kept; shown as plain text, nothing made into a link), sent with a `client_id` (uuid made in the browser) so a double tap or a retried request stores it once.
- **`sendChatMessage(actor, bookingId, { text, clientId })`** (`lib/services/chat.ts`): the booking row locked; the actor is its customer or its current technician (else `NOT_FOUND`, the same answer as a missing booking); `chatOpen` (else `CHAT_CLOSED`); a blocked customer or a suspended partner gets `FORBIDDEN`; at most **20 messages a minute per sender per booking** (`RATE_LIMITED`) and **500 per booking** (`LIMIT_REACHED`). Inserts the message (same `client_id` → returns the stored one) and, in the same transaction, the other party's notification (§19.3).
- **Reading API** `GET /api/bookings/[id]/chat?after={messageId}&since={rev}` (no-store, like the status route): 401 without a session; 404 when the caller isn't a party allowed to read; `{ open, rev, messages: [{ id, from: "me" | "customer" | "technician", text, sentAt, photo?, removed?, reported? }], readUpTo, blockedByMe? }` (`photo`: §19.4; `removed`, `reported`: §19.5; `blockedByMe`: §19.6) — the messages after `after` (all on the first call, newest 200), in order; `readUpTo` = the caller's last read message before this call (for the "new" line). Reading marks the chat read for the caller (`booking_chat_reads`) and their chat notifications read. `?unread=1` answers only `{ open, unread }` and marks nothing.
  - **`after` is the newest message a read has answered, never the one a send answered** (P9-T13). A message from the other side stored just before mine has a smaller id: asking for "after mine" would skip it for good. For the same reason sending does not move the sender's own read mark.
  - **Changed messages** (P9-T13: hidden, shown again, deleted): `rev` = the time of the chat's latest change in ms (`booking_messages.changed_at`; 0 = none), read before the messages. With `since`, messages changed after it come too, whatever their id, so an open panel learns of a removed message at its next poll. Without `since`, no older ones.
  - Unread counts skip hidden and deleted messages.
- **Polling:** every **4 s** while the chat is on screen and the tab visible; after a minute without new messages every 15 s; on return to the tab at once. The Chat button's **unread badge** comes with the page and then from the `?unread=1` poll (every 15 s while the page is visible and the chat closed; it also keeps going after the job ended, which the status poll doesn't).

### 19.2 Screens (P9-T11)
- **Customer booking detail** (`/app/bookings/[id]`): a **Chat with {technician first name}** button in the technician card (badge = unread count) while the chat can be read, opening the chat panel — a sheet on phones, a panel at the right edge of the screen from sm (messages sit at the bottom, next to the box). Messages as bubbles (mine right, navy; theirs left, surface) with the time (IST, "2:14 pm"; a day line between days), a text box (grows to 4 lines, counter from 900) and **Send** (Enter sends on desktop, Shift+Enter = new line; on phones Enter is a new line). Sending shows the bubble at once ("Sending…", then the time; a failure shows "Not sent — tap to retry"). Closed → the box is replaced by the closed line. Closed **and** nothing to read (never used, or cleaned up after 180 days, §19.5) → no Chat button (P9-T13; the same on the job page), except while my own block is what keeps it closed (§19.6). Under the title: what the chat is for, that staff can read it, and **Block** (§19.6).
- **Partner job page** (`/partner/jobs/[id]`): the same panel behind **Chat with customer** next to Call, with the same badge.
- Hindi throughout; the panel is a labelled region (`aria-live="polite"` for new messages from the other side, not for my own).

### 19.3 Notifications (P9-T11)
A new message gives the other party a notification "New message from {name}" — type `chat_message` for the customer, `job_chat_message` for the technician; not editable as templates (body: the first 80 characters of the text, or "📷 Photo"). Push topic = `c` + the booking id without dashes and its first character (32 characters, the push limit), so a newer message replaces the older chat push but not the booking's status push; TTL short (1 h); a tap opens the booking (customer) / job (technician) with the chat open (`?chat=1`). The in-app notification centre gets **one** row per booking while it is unread: no new row while the recipient has an unread `chat_message` for that booking (the push still goes). Never an SMS or WhatsApp. Opening the chat marks those rows read. The row's params carry the message's id (`messageId`, P9-T13), so hiding a message can take its text out of the notification too (§19.5).

### 19.4 Photos (P9-T12)
A message may carry **one photo** instead of (or with) text: compressed in the browser like booking photos (longest side 1600 px, WebP/JPEG ≤ 400 KB), stored as `files` kind `chat_photo` at `chat-photos/{booking_id}/{file id}.{webp|jpg}`, read through `/api/files/{id}` by the booking's customer, the technician who may read that message (§19.1) and staff with `booking.view` in the booking's city. Shown as a thumbnail that opens full size. At most 20 photos per booking (`LIMIT_REACHED`).
- **`sendChatPhoto(actor, bookingId, { text, clientId }, bytes)`** (`lib/services/chat.ts`, action `sendChatPhotoAction(formData)`): the text is optional here (0–1000 characters, the caption). The server checks the bytes again: empty → `VALIDATION`, over 400 KB → `FILE_TOO_LARGE`, not WebP/JPEG by its magic bytes, or a header without a size, or a side over 1600 px → `FILE_TYPE_NOT_ALLOWED`. Before anything is written to disk: the booking, the party (`NOT_FOUND`), the same client id (→ the stored message) and `chatOpen` (`CHAT_CLOSED`). Then the file is written and one transaction makes the `files` row and the message, with every §19.1 check and the cap: at most **20 messages with a photo per booking** (`LIMIT_REACHED`, "This chat already has 20 photos"). A photo message counts like any message for the 20-a-minute and 500 limits. If the transaction fails, or the client id was already stored, the written file is removed again.
- **Stored on the message:** `photo_file_id` (unique, → files) and the photo's `photo_width` / `photo_height` from its header, so the screens keep the thumbnail's space before it loads. A photo without words has an empty `body`.
- **Read rule** (`canReadFile`, `chat_photo`): the booking's customer; the technician when the message's `mechanic_id` is them and they may read the chat (§19.1: its current technician, until 7 days after the job); staff with `booking.view` in the booking's city. The uploader gets no "own file" shortcut here: a previous technician can't open even their own photos, and a photo hidden by staff (§19.5) stops being served to both sides (staff still open it). Everyone else gets 404, like an unknown id.
- **Reading API:** a message with a photo has `photo: { id, width, height }`.
- **Screens:** a camera button (**Add a photo**) left of the text box opens the phone's picker (camera or gallery). The picked photo shows above the box with **×** (Remove photo); the box becomes "Add a message (optional)"; **Send** sends both. On screen at once from the phone's copy ("Sending…"; a failure shows "Not sent — tap to retry", which sends the same photo again with the same client id). In the bubble: the thumbnail (240 px wide, at most 320 px tall, cropped to fit), then the text and the time. Tapping it opens the photo full size in a viewer on the page (**Close**). The viewer is not a new tab, because an installed app on iPhone has no sign-in in the browser. Picker errors: not an image, over 25 MB, or one that can't be made small enough → "Pick another photo" lines; `LIMIT_REACHED` for photos → "This chat already has 20 photos".
- **Notice body** (§19.3): the caption's first 80 characters, or "📷 Photo" / "📷 फ़ोटो" when there are no words; the polite announcement says "New message: Photo".

### 19.5 Staff: reading, hiding, reporting (P9-T13)

**What the two sides see of a changed message.** The text and the photo are no longer sent to them, only the bubble with its time:

| State | Customer and technician | Staff |
|---|---|---|
| Hidden by staff | "Message removed by GharCare" | Text and photo, marked hidden: who, when, reason |
| Sender's account erased | "Message deleted" | "Message deleted" (the text is gone from the database) |
| Reported by the reader | "Reported" next to the time — only for the person who reported it; the sender is never told | "Reported": reason, when, open or checked |

**Admin booking page: a Chat card** (`booking.view`, the booking's city), in the wide column after the payments, only when the booking has messages.
- Closed at first: how many messages, how many open reports, and **Read the chat**. Nothing of the chat is in the page until that is pressed, so looking at a booking is not reading its chat.
- **Read the chat** (`openBookingChat`, `lib/services/chat-moderation.ts`) answers every message (at most 500): day lines, the sender's name and side, time, text, the photo (opens in a new tab), and the marks above. The list scrolls inside the card and opens at the first open report, else at the newest message. **Load again** fetches newer ones.
- **Audit** `chat.view`: one row per staff member, booking and India day, written in the same transaction as the read. Target `bookings` + the booking id, like every chat audit below; the payload names the message, its side and the reason, **never the text**.

**Hide / show again** (`chat.moderate`: super admin, ops manager, support agent; finance reads only):
- **Hide** needs a reason (5–200 characters) in a confirm dialog → `hidden_at`, `hidden_by`, `hidden_reason`; audit `chat.hide`. An open report on it is marked checked at the same time.
- The other person's **notification** that shows this message loses its text ("Message removed by GharCare") and a push of it that hasn't gone is dropped.
- **Show again** puts text, photo and notification text back; audit `chat.unhide`. The report stays checked.
- Doing either twice changes nothing the second time. A deleted message can't be hidden (`NOT_FOUND`).

**Report** (`reportChatMessage(actor, bookingId, { messageId, reason })`, `lib/services/chat.ts`; action `reportChatMessageAction`): a small flag button (**Report this message**) beside each message of the other side opens a sheet that quotes the message and asks for one reason:

| `report_reason` | Text |
|---|---|
| `abusive` | Rude or abusive |
| `pay_outside` | Wants to pay or work outside GharCare |
| `spam` | Spam |
| `other` | Something else |

- Whoever may read the message may report it, also after the chat has closed. Their own message, a removed one, or one they can't read → `NOT_FOUND`. Only the other side can report a message, so it has at most one report; reporting it again changes nothing.
- **Dashboard → Needs attention** (`chat.moderate`, their cities and the city filter): **Reported chat messages** — the number of open reports and their bookings (up to 20, oldest report first), each opening the booking at its Chat card. Open = not checked, hidden or deleted.
- **Mark checked** in the card closes a report that needs no hiding (`report_checked_at` / `_by`; audit `chat.report_check`).

**Retention** (guides/05 §6):
- Cron `chat-cleanup` (`cleanUpChats`, `lib/services/chat-cleanup.ts`, daily 20:45 UTC = 2:15 IST): bookings completed or cancelled **180 days** ago or more that still have messages. For each: the folder `chat-photos/{booking_id}/` first, then in one transaction the messages, their `files` rows, the read marks and the booking's chat notifications. A booking that fails is logged and left for the next run, the others go on, and the job then ends in error so Integrations health shows it. Stops after 60 s. Answers `{ bookings, messages, photos }`.
- **An erased account** (guides/05 §5.1): every message the person sent loses its text and photo (`deleted_at`; a hide and its reason are cleared too), the photo files go, and so do their read marks and the chat notifications of those bookings, which quote the messages. The rows stay so the other side's chat still makes sense.
- **Data export** (§5.1 there): the person's own messages with booking code, time, text, photo yes / no and whether staff removed it. Not the other side's messages.

Errors: `NOT_FOUND`, `CHAT_CLOSED`, `FORBIDDEN`, `RATE_LIMITED`, `LIMIT_REACHED`, `VALIDATION`, `FILE_TOO_LARGE`, `FILE_TYPE_NOT_ALLOWED`.

### 19.6 Block (P9-T14)

Google Play's user-content policy covers one-to-one chat too and asks for three things in the app: a way to report a message (§19.5), terms that say what is not allowed (one line in both terms texts, P9-T13), and a way to **block the other person** (docs/store/play-listing.md §4). Owner's choice (2026-12-27): a block closes the chat **and** the two aren't matched again.

**What a block does.** The customer can block the technician, and the technician the customer. While one of them has:
- **Their chat is closed for both**, in every booking they share, now and later. What was written stays readable and can still be reported.
- **They aren't matched.** Dispatch never offers this customer's bookings to this technician: from the app or by phone, plan visits, and warranty re-visits too, even of their own job. An offer that was already on the technician's screen can't be accepted any more (`OFFER_NO_LONGER_AVAILABLE`, and the next technician is asked). Staff can still **Assign** them by hand with a reason (§2); staff **Offer** (§4) answers `PAIR_BLOCKED`.
- **Everything else goes on.** Bookings already assigned stay assigned, with calls, the start code and the payment as before. A customer who wants another technician for such a booking calls GharCare.
- **The other person isn't told.** They see the usual closed line, and nothing says why. Staff see who blocked whom.
- **Only the one who blocked can undo it**, in the chat or in their profile. If both blocked, each has to undo their own.

**Stored** as one `chat_blocks` row per pair and side (03 §3). Undoing deletes the row, so there is no history.

- **`setChatBlock(actor, bookingId, { blocked, assignedAt })`** (`lib/services/chat-block.ts`, action `setChatBlockAction`): the booking locked. The caller may read its chat (§19.1, else `NOT_FOUND`), so it also works after the chat has closed (for a technician until 7 days after the job). The other person is the booking's customer, or its technician **now** (nobody assigned → `NOT_FOUND`). The customer's page sends the `assigned_at` it shows: after a reassignment the answer is `NOT_FOUND`, shown as "The technician on this booking has changed", instead of blocking someone the customer hasn't dealt with. Blocking twice, or undoing nothing, changes nothing. Answers `{ open, blockedByMe }`.
- **`removeOwnChatBlock(actor, id)`** (same file, action `removeChatBlockAction`): deletes this block if the caller made it; for any other id nothing changes.
- **Chat** (`lib/services/chat.ts`): `open` = `chatOpen` (§19.1) and no block between the two. Sending text or a photo → `CHAT_CLOSED` (a photo before its file is written). The reading API says `blockedByMe: true` to the one who blocked, and nothing about a block to the other. The Chat button stays while the caller's own block is what keeps the chat closed, even with no messages, so it can be undone there.

**Screens:**
- **Panel:** a **Block** button beside the note under the title ("Block Raju" for a screen reader). It opens a sheet that says what will happen, with **Block** and Cancel. Then the box is replaced by "You blocked Raju. This chat is closed for both of you." with **Unblock** (one tap, no question).
- **Profile** (`/app/profile`, `/partner/profile`): **Blocked in chat**, only when there is someone: the name, since when, the booking it was made in, **Unblock**.
- **Admin booking page:** the details say who blocked whom and when (and the booking, when it was another one). In the assign list such a technician is marked **Blocked in chat**, stands below the free ones and needs a reason. The dispatch queue's "Offer to…" leaves them out.

**Privacy** (guides/05): the rows go when either account is erased. The data export lists the blocks the person made (booking code, time), never that someone blocked them.

**Not in P9-T14:** blocking a technician who is no longer on the booking (staff gave it to another one: the customer calls GharCare), staff making or undoing a block, a history of undone blocks.

**Not in P9-E9:** staff writing in the chat, read receipts ("seen"), typing indicators, voice notes, chat before a technician is assigned, instant delivery (needs the Supabase move, ADR-030).
