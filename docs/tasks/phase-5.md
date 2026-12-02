# Phase 5 — Live Location Tracking

**Goal:** while the mechanic is on the way, the customer sees them moving on a map with distance and ETA. Admins see all online mechanics on a live map.
**Estimate:** 6–8 days
**Specs:** FR-C-14 · FR-M-11 · FR-D-06 · NFR-S-04 · **`07-module-live-tracking.md` (read fully first)** · ADR-007, ADR-030 §6 (HTTP polling)

---

### [ ] P5-T01 · Live location storage & authorised endpoints · `S`
**Steps:**
- Migration `booking_live_location`: one row per active booking (`booking_id` PK, `lat`, `lng`, `heading`, `speed`, `accuracy`, `recorded_at`). Only the latest point is kept (upsert); the row is deleted when the booking leaves `on_the_way`/`arrived` (inside the transition service), so no history exists (ADR-007).
- `POST /api/bookings/[id]/location` → service: only the assigned mechanic, only while the status is in (`on_the_way`, `arrived`); rate-limited (≥ 3 s apart).
- `GET /api/bookings/[id]/location` → `lib/data`: the customer, assigned mechanic and admins only, same statuses; returns the latest point + `recorded_at`; `Cache-Control: no-store`.
- `test:db`: an unrelated user is denied; the customer can't POST; nobody can read after `inspecting`; the row is gone after the job moves on.

**Done when:**
- [ ] Tests pass; manual check: a random logged-in user gets 404 for another booking's location

**Depends on:** P3-T07 · **Refs:** 07 §7, ADR-030 §6

---

### [ ] P5-T02 · Tracking sender logic (pure) · `S`
**Steps:**
- `lib/tracking/sender.ts`: accuracy filter (> 100 m dropped), throttle (≥ 10 s or ≥ 25 m, min 3 s), heartbeat 30 s, coordinate rounding, payload builder.
- Unit tests with fake timers and synthetic GPS sequences.

**Done when:**
- [ ] 100% branch coverage on the sender rules

**Depends on:** — · **Refs:** 07 §3

---

### [ ] P5-T03 · JourneyTracker in the partner app · `M`
**Steps:**
- Start journey → permission check (guide screens if denied/GPS off) → `watchPosition` → sender → `POST /api/bookings/[id]/location` (~10 s, latest point only); also `updateMechanicLocation` every 60 s.
- **Screen Wake Lock** (`navigator.wakeLock.request('screen')`), re-acquired on `visibilitychange`; a banner "Keep this screen open while travelling".
- Stop on status change, on offline, or when leaving the job. Clean up on unmount.
- Show the mechanic their own sharing status ("Sharing live location with customer ●").

**Done when:**
- [ ] On a real phone: the customer sees a new position every ~10 s while moving; the screen stays on; tracking stops after OTP verification

**Depends on:** P5-T01, P5-T02 · **Refs:** 07 §2, §5, FR-M-11

---

### [ ] P5-T04 · In-app route view for the mechanic · `M`
**Steps:**
- Job detail "Route" tab: MapView with the route polyline (provider `directions`), own position marker, distance remaining, and simple next-turn text if the provider supplies steps.
- "Open in Google Maps" is a secondary button with a confirm note: "Live tracking pauses while Google Maps is open."
- Tracking resumes automatically when the PWA returns to the foreground (re-acquire the wake lock, restart the watch if needed).

**Done when:**
- [ ] A mechanic can reach a customer using only the in-app view; switching to Google Maps and back resumes sharing within 10 s

**Depends on:** P5-T03, P4-T03 · **Refs:** 07 §5

---

### [ ] P5-T05 · ETA calculation (pure) · `S`
**Steps:**
- `lib/tracking/eta.ts`: nearest point on the polyline, remaining distance, speed estimate (clamped 10–30 km/h, default 18), off-route detection (> 500 m), straight-line fallback (× 1.4).
- Directions re-request policy (max 6 per booking).
- Unit tests.

**Done when:**
- [ ] Tests cover on-route, off-route, no-route and stationary cases

**Depends on:** — · **Refs:** 07 §4

---

### [ ] P5-T06 · Customer TrackingMap · `M`
**Steps:**
- Booking detail (status `on_the_way`): polls `GET …/location` every ~10 s (paused while the tab is hidden); lazy TrackingMap with the home pin, the mechanic bike marker (rotated by heading, interpolated movement), "~12 min · 3.4 km", fit bounds, staleness messages (> 60 s, > 5 min) + call button.
- Status `arrived`: banner "Technician has arrived — share code ####".
- Stop polling on `inspecting` or unmount.

**Done when:**
- [ ] Smooth marker movement on a low-end phone; no memory leak after 30 min (DevTools check); the map chunk only loads on this screen

**Depends on:** P5-T03, P5-T05 · **Refs:** FR-C-14, wireframe "Booking detail (on the way)"

---

### [ ] P5-T07 · Admin live map · `M`
**Steps:**
- `/admin/live-map`: online mechanics from `mechanic_locations` (poll 30 s while visible), active bookings coloured by status, filters (city, status), side panel; clicking an on-the-way booking polls its location endpoint (~10 s) as admin.

**Done when:**
- [ ] The admin sees all online mechanics and active bookings; polling pauses when the tab is hidden

**Depends on:** P5-T01, P4-T06 · **Refs:** FR-D-06, 07 §8

---

### [ ] P5-T08 · GPS simulator & automated tracking test · `S`
**Steps:**
- Dev-only `/dev/gps-sim`: pick a booking, replay a recorded route JSON (`tests/fixtures/routes/begusarai-1.json`) at 1×/5× speed through the same sender code.
- Playwright: two contexts with `setGeolocation`; assert that the customer's marker position changes.

**Done when:**
- [ ] The tracking e2e test passes in CI

**Depends on:** P5-T06 · **Refs:** 07 §9

---

### [ ] P5-T09 · Field test & tuning (real devices, Begusarai) · `S`
**Steps:**
- 3+ real journeys (bike), with screen on/off, a weak-network area, and the Google Maps switch.
- Measure battery % and mobile data per 30 min, update frequency, and ETA accuracy (predicted vs actual).
- Tune the throttle/ETA constants and record the results in the PR + `07-module-live-tracking.md`.

**Done when:**
- [ ] Results documented; agreed parameters committed

**Depends on:** P5-T06 · **Refs:** guides/06 §5
