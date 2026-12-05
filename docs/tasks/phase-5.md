# Phase 5 — Live Location Tracking

**Goal:** while the mechanic is on the way, the customer sees them moving on a map with distance and ETA. Admins see all online mechanics on a live map.
**Estimate:** 6–8 days
**Specs:** FR-C-14 · FR-M-11 · FR-D-06 · NFR-S-04 · **`07-module-live-tracking.md` (read fully first)** · ADR-007, ADR-030 §6 (HTTP polling)

---

### [x] P5-T01 · Live location storage & authorised endpoints · `S`
**Steps:**
- Migration `booking_live_location`: one row per active booking (`booking_id` PK, `lat`, `lng`, `heading`, `speed_kmh`, `accuracy_m`, `updated_at` = server time). Only the latest point is kept (upsert); the row is deleted when the booking leaves `on_the_way`/`arrived` (inside the transition service: `verifyStartOtp`, `cancelBooking`), so no history exists (ADR-007). Daily `purge-location-data` cron as the safety net.
- `POST /api/bookings/[id]/location` → `shareJourneyLocation`: only the assigned mechanic, only while the status is in (`on_the_way`, `arrived`); one point per 5 s per booking (03 §4, 07 §3); the fix also refreshes `mechanic_locations`.
- `GET /api/bookings/[id]/location` → `lib/data` `getJourneyLocation`: the customer, assigned mechanic and admins only; the latest point + `updatedAt` only in those statuses, always the current status; `Cache-Control: no-store`. Anyone else → 404 (03 §5).
- `test:db`: an unrelated user is denied; the customer can't POST; nobody can read after `inspecting`; the row is gone after the job moves on.

**Done when:**
- [x] Tests pass; manual check: a random logged-in user gets 404 for another booking's location

**Depends on:** P3-T07 · **Refs:** 07 §7, ADR-030 §6

> **Done (2026-12-05):**
> - **Specs:** 07 used `/api/track/{bookingId}`, but 03 and this task used `/api/bookings/{id}/location`. The second path wins, next to `/api/bookings/{id}/status`, and 07 §2, §3, §7, §8, §10 and 02 §6.3 now use it.
>   - 07 §7 gained the status codes: 401; 404 for a booking you have no part in (the same as a missing one); 403 for a non-mechanic posting; 200 `{ saved: false, status }` once the status moves on.
>   - The server stamps the time, so the payload has no `ts`. One point per 5 s (03 and 07 agreed; the task said 3 s).
>   - 03: the `speed_kmh` column, services `shareJourneyLocation` and `purgeLiveLocations` (`updateMechanicLocation` no longer takes a booking), the access rule, the §5 route row, the `purge_location_data` cron row. Guide 07 cron list.
> - **Migration** `0017_booking_live_location`: `booking_id` PK, `lat`, `lng`, `heading`, `speed_kmh`, `accuracy_m`, `updated_at` (server time). One row per trip, overwritten.
> - **Service** `shareJourneyLocation` (lib/services/tracking.ts):
>   - Only the assigned mechanic (a non-mechanic → `FORBIDDEN`, another mechanic → `NOT_FOUND`), only while `on_the_way` / `arrived`; otherwise `{ saved: false, status }`, so the app can stop.
>   - Not saved: a fix worse than 100 m, or one within 5 s of the saved point. Speed comes in m/s and is kept in km/h.
>   - It takes a shared lock on the booking, so a post can't write the point back after `verifyStartOtp` / `cancelBooking` deleted it. A saved point also refreshes `mechanic_locations` (its own 30 s and online rules).
> - **Read** `getJourneyLocation` (lib/data/tracking.ts): the booking's customer, assigned mechanic or an admin; anyone else gets `NOT_FOUND`. Always the status; the position + `updatedAt` only while `on_the_way` / `arrived`.
> - **Ends with the trip:** `verifyStartOtp` and `cancelBooking` (the only ways out of those two statuses) delete the row in their transaction. Safety net: `purgeLiveLocations`, run by the daily cron `/api/cron/purge-location-data` → `{ purged }`.
> - **Route** `/api/bookings/[id]/location`: GET → `{ status, position, updatedAt }`; POST `{ lat, lng, heading, speed, accuracy }` → `{ saved, status }`. 401 / 404 / 403 / 400; 429 above 20 posts or 30 reads a minute; `private, no-store`.
> - **Tests:**
>   - DB `280-live-location` (6): who may send and read (customer, mechanic and admin read; others `NOT_FOUND`; customers and admins can't send); before the journey nothing is saved; the 5 s rule; poor accuracy; bad bodies; nullable fields; last-known refreshed at its own pace; shared while arrived; gone after the start code (nobody reads or writes after); gone after a customer or staff cancel; the purge.
>   - Also in 280: a post racing the start code never leaves a point. Checked against a broken build: without the shared lock this test fails.
>   - E2E `live-location.spec.ts` (desktop): 401 without a session; the customer sees nothing before the journey; the technician's post reaches the customer; a bad body → 400. The done-when check: a random signed-in customer gets **404** to read and 403 to post, and the booking's own customer can't post. After the trip no position is shown, and the purge cron (secret required) deletes the point.
>   - E2E helpers: `customerWithAddress` and `approvedPartner` now take a test number no profile has yet (`unusedTestNumber`). The local DB keeps every earlier test user (1 300+), and signing in as one of them skipped the role choice, which made local runs fail now and then (CI starts empty).
> - **Checks:** lint, typecheck, unit 161, i18n, DB 254/254, both builds. Related e2e (live location, M2 job loop, partner job and location, my bookings, auto-dispatch) all pass; two first-run failures were the test-number collision above, and both passed once it was fixed.
> - **Owner:** `pnpm db:migrate` on staging / prod (0017). Hostinger cron `purge-location-data`, daily, with `CRON_SECRET`.

---

### [x] P5-T02 · Tracking sender logic (pure) · `S`
**Steps:**
- `lib/tracking/sender.ts`: accuracy filter (> 100 m dropped), throttle (≥ 10 s and ≥ 10 m moved; never two tries within 5 s, the server's limit), heartbeat 30 s (not with a fix older than 2 min), coordinate rounding, payload builder, stop on the answer (07 §3).
- Unit tests with fake timers and synthetic GPS sequences.

**Done when:**
- [x] 100% branch coverage on the sender rules

**Depends on:** — · **Refs:** 07 §3

> **Done (2026-12-05):**
> - **Spec:** the throttle in this task ("≥ 10 s or ≥ 25 m, min 3 s") disagreed with 07 §3 ("every ~10 s while moving, if moved ≥ 10 m"). 07 wins, since its load maths (§6) assume ~10 s and the server keeps one point per 5 s anyway. 07 §3 now also says:
>   - the first good fix goes at once;
>   - the heartbeat never repeats a fix older than 2 min (lost GPS shows as an ageing point, not a fresh one);
>   - never two tries within 5 s, also after a failure;
>   - which answers mean "stop": a status that moved on, 401 / 403 / 404.
> - **Rules** `lib/tracking/sender.ts` (pure, client-safe):
>   - `toFix`: browser position → fix. Heading and speed are null when NaN or unknown; a negative speed or one above 100 m/s is dropped.
>   - `acceptFix`: fixes worse than 100 m are dropped.
>   - `dueSend` → first / moved (≥ 10 s and ≥ 10 m) / heartbeat (30 s), or nothing.
>   - `toPayload`: 5 decimals, heading 0–359, speed 0.1 m/s, accuracy whole metres. This is the body `POST /api/bookings/[id]/location` accepts.
>   - `outcomeOf(http, body)` → answered / refused / failed.
> - **Driver** `createJourneySender({ post, onStop })`, which JourneyTracker (P5-T03) feeds with `watchPosition` fixes:
>   - checks every second and sends one request at a time;
>   - a failed send is dropped (no queue);
>   - stops by itself on a finished status or a refusal (`onStop`); `stop()` is final, and a late answer changes nothing.
> - **Tests** `lib/tracking/sender.test.ts` (19, fake timers). Made-up GPS tracks around Begusarai: riding at 8 m/s, standing still with jitter, GPS lost, poor accuracy, failed and refused sends, arriving and starting, stopping mid-request.
> - **Coverage:** new dev dependency `@vitest/coverage-v8` 5.1.2 (owner approved) and the script `pnpm test:coverage`. `vitest.config.mts` lists `lib/tracking/sender.ts` with a 100% threshold. Measured: statements 68/68, branches 72/72, functions 15/15, lines 51/51. A partial run fails the threshold, so the check works. CI still runs plain `pnpm test`.
> - **Checks:** lint, typecheck, unit 180. No page imports the sender yet (P5-T03), so the builds and e2e are unaffected.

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

### [x] P5-T05 · ETA calculation (pure) · `S`
**Steps:**
- `lib/tracking/eta.ts`: nearest point on the polyline, remaining distance, speed estimate (clamped 10–30 km/h, default 18), off-route detection (> 500 m), straight-line fallback (× 1.4).
- Directions re-request policy (max 6 per booking).
- Unit tests.

**Done when:**
- [x] Tests cover on-route, off-route, no-route and stationary cases

**Depends on:** — · **Refs:** 07 §4

> **Done (2026-12-05):**
> - **Spec** 07 §4 made exact:
>   - remaining distance = the gap to the route + the rest of it;
>   - "observed average speed" = path length ÷ time over the last 5 min of live points, with at least 1 min of them (else 18 km/h), then clamped 10–30 km/h, so standing still counts as 10 km/h;
>   - Directions never twice within 1 min, the 6-call count kept per booking on the server (P5-T06);
>   - the straight-line fallback (× 1.4) also covers "no route yet" and "off the route while waiting", and uses the same speed rather than a fixed 18;
>   - minutes are rounded up, at least 1.
> - **Maths** `lib/tracking/eta.ts` (pure, no Ola key needed):
>   - `nearestOnRoute`: gap to and distance along the route, segments projected flat around the point.
>   - `routeLengthM`, `observedSpeedKmh`, `etaSpeedKmh`.
>   - `estimateEta` → `{ distanceM, minutes, basis: route | straight, offRoute, nearby (≤ 100 m) }`.
>   - `directionsDue`: first call; then off the route after 1 min, or every 5 min; at most 6.
>   - The route is a list of `{ lat, lng }`; decoding Ola's polyline belongs to the maps layer (P4-T02).
> - **Tests** `lib/tracking/eta.test.ts` (13), on made-up routes around Begusarai (straight and L-shaped). They cover each case in Done when:
>   - on the route;
>   - near it (gap added);
>   - off it (> 500 m → straight × 1.4, `offRoute`);
>   - no route (null, empty, one point);
>   - standing still with GPS jitter (→ 10 km/h; the ETA grows but stays finite).
>   - Also covered: speed window and too little data, nearby, and the re-request rule.
> - **Coverage:** `eta.ts` joins the 100% list in `vitest.config.mts`. Measured: statements 134/134, branches 102/102 for sender + ETA.
> - **Checks:** lint, typecheck, unit 193 via `pnpm test:coverage`. No page uses it yet (P5-T06), so the builds and e2e are unaffected.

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
