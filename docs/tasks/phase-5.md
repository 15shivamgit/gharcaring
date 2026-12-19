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
- Start journey → permission check (guide screens if denied/GPS off; built in P3-T08) → `watchPosition` → sender → `POST /api/bookings/[id]/location` (~10 s, latest point only). The live post also refreshes the last-known location (P5-T01), so the 60 s location beacon pauses during the journey.
- **Screen Wake Lock** (`navigator.wakeLock.request('screen')`), re-acquired on `visibilitychange`; a banner "Keep this screen open while travelling".
- Stop on status change (or the server refusing) and when leaving the job; clean up on unmount. Without internet: say so, keep trying (07 §3). The Online switch doesn't stop it (07 §3).
- Show the mechanic their own sharing status ("Sharing live location with customer ●").

**Done when:**
- [ ] On a real phone: the customer sees a new position every ~10 s while moving; the screen stays on; tracking stops after OTP verification

**Depends on:** P5-T01, P5-T02 · **Refs:** 07 §2, §5, FR-M-11

> **Built (2026-12-05) — the "Done when" waits for a real phone:**
> - **Spec:**
>   - 07 §3, when sharing stops: the status moves on, the server refuses, or the technician leaves the job screen. The Online switch doesn't stop it. Without internet the card says so and sharing resumes by itself.
>   - 07 §3, last-known location: the 60 s beacon pauses during a journey, because the live post already refreshes it.
>   - 08, partner job detail: the **Live location** card.
> - **Card** `components/partner/journey-tracker.tsx` (`JourneyTracker`), on the job detail while the job is `on_the_way` or `arrived`:
>   - `watchPosition` (high accuracy, `maximumAge` 5 s, `timeout` 20 s) → the P5-T02 sender → `POST /api/bookings/[id]/location`.
>   - It shows one of: finding your location / sharing ● / couldn't send, trying again / no internet / location is off / this browser can't share. Below it: "Keep this screen open while travelling".
>   - It stops when the booking moves on (the page then refreshes), on 401 / 403 / 404, and when the screen goes away. Next keeps a visited page mounted but hidden, and hiding it also ends the GPS watch; coming back starts again with the current position.
> - **Screen kept on** `lib/hooks/use-wake-lock.ts`: takes the screen Wake Lock, takes it again when the page comes back, lets it go on unmount. A refusal (battery saver) or a browser without the API changes nothing; the note still asks.
> - **Beacon pause:** `lib/partner/journey-state.ts` (`beginJourney` / `journeyActive`). `LocationBeacon` skips its tick while a journey is shared.
> - **Found while testing:** the arrival reading (P3-T08) asked for a brand-new position (`maximumAge` 0). With the card's GPS watch running, the browser then waits for the watch's next update. Emulated GPS sends one only when the test sets it, so arrival hung for the full 15 s timeout. Arrival now accepts a reading up to 10 s old. The watch keeps that reading current, so arrival is usually instant, and it is still never the reading from the start of the trip (the P3-T08 bug). `m2-job-loop.spec.ts` sets the GPS once more just before arriving. Guide 06 has the convention.
> - **Tests:**
>   - Unit: `journey-state.test.ts` (1) and `journey-tracker.test.tsx` (13). These fake GPS, fetch, Wake Lock and online/offline, and cover: first fix sent at once; failed / no-network / unreadable answer → trying again; moved-on status → stop + refresh; location blocked; offline and back; unmount cleanup; server render; no geolocation; wake lock retaken on return, refused, granted after leaving, release failing; no Wake Lock API.
>   - Coverage: the three new files are in the 100% gate. 5 files, 204/204 statements, 150/150 branches.
>   - E2E `tests/e2e/journey-tracker.spec.ts` (phone, 2 tests, stub Wake Lock):
>     - (1) Start journey → sharing, the live row has the start point, one lock held → GPS moves → the row follows within 20 s → arrived, still shared → start code → card gone, row gone, lock released, no post for 12 s after a move.
>     - (2) Offline → the card says so, and stops saying so when back. Going to the jobs list → lock released, no post for 12 s after a move. Back on the job → the current point goes at once.
> - **Checks:** lint, typecheck, unit 207 (`pnpm test:coverage`), test:db 254, i18n 1330, build without DB and build. E2E: journey-tracker 2, partner-job 3, m2-job-loop, partner-location, live-location.
> - **Still open (Done when):** the real-phone ride. The customer's map comes in P5-T06 (needs the Ola key). Until then, the customer's signed-in browser can open `/api/bookings/<id>/location` and watch the point change while the technician rides, with the screen on. After the start code it shows `position: null`. Guide 06 §5 "Live tracking" covers the same check.

---

### [ ] P5-T04 · In-app route view for the mechanic · `M`
**Steps:**
- Job detail "Route" tab: MapView with the route polyline (provider `directions`), own position marker, distance remaining, and simple next-turn text if the provider supplies steps.
- "Open in Google Maps" is a secondary button with a confirm note: "Live tracking pauses while Google Maps is open."
- Tracking resumes automatically when the PWA returns to the foreground (re-acquire the wake lock, restart the watch if needed).

**Done when:**
- [ ] A mechanic can reach a customer using only the in-app view; switching to Google Maps and back resumes sharing within 10 s

**Depends on:** P5-T03, P4-T03 · **Refs:** 07 §5

> **Built (2026-12-19) — the "Done when" waits for a real ride and the drawn map:**
> - **Spec:**
>   - 07, "In-app route view (P5-T04)".
>   - 03, `booking_routes`.
>   - 05, directions: two-wheeler, with steps.
>   - 08, partner job detail: the **Route** card.
> - **Server decides the Directions calls.**
>   - `lib/services/routes.ts` `getJourneyRoute` runs from the live point to the home pin: the first call, then off route or every 5 min, never two within a minute, at most 6. A failed call still counts.
>   - Each call is claimed with a conditional UPDATE, so two readers never both call.
>   - The route is stored in `booking_routes` (migration 0049). It is deleted with the live point: start code, cancel, daily purge.
>   - The phone reads it at `GET /api/bookings/[id]/route`: 12/min, `no-store`.
> - **Card** `components/partner/route-card.tsx`:
>   - The distance left and the next turn are worked out on the phone (`lib/tracking/route.ts`), from the same GPS watch as the Live location card (`journey-state` shares the fix).
>   - The map (MapView, now with route, markers and fit) has a Show me button.
>   - The text works without the map: off route, no route, or the straight-line distance.
>   - "Open in Google Maps" sits behind the note. The address Navigate link is hidden while the card shows.
> - **Resume:** JourneyTracker restarts the GPS watch when the app comes back to the foreground and the last fix is older than 10 s. Wake Lock and sending already resumed (P5-T03).
> - **Tests:**
>   - unit: route, route-card, map-view, tracker, ola steps;
>   - DB: `tests/db/600-journey-route.test.ts`;
>   - e2e: `tests/e2e/route-view.spec.ts`. The route row is seeded, so CI makes no Directions call.
> - **Owner checks left:**
>   - Add localhost:3200/3201 to the Ola browser key's domains so the drawn map can be checked locally.
>   - Ride to a test address on a real phone using only the in-app view; switch to Google Maps and back, and see sharing resume within 10 s.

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

> **Card built without the map (2026-12-06) — the map and the "Done when" wait for the maps layer (P4-T02/T03, Ola key):**
> - **Spec:**
>   - 07 §2/§4: the GET answer carries `serverTime`. Ages are measured on the server's clock, so a wrong phone clock doesn't matter.
>   - While live, the card's poll is the page's only one: the status poll is off, and a new status refreshes the page.
>   - What shows with no point yet, with no home pin, and when the technician has arrived. Call only where the number may be shown.
>   - Until the maps layer, every ETA is straight line × 1.4.
>   - 08: the card on the booking detail.
> - **Server:**
>   - `getJourneyLocation` adds `serverTime` (given clock in tests). Its types moved to `lib/tracking/live.ts`, so the browser can use them.
>   - `getBookingForCustomer` returns `home` (the booking's pin).
>   - The page reads the live location while on the way or arrived, and then leaves out BookingStatusWatcher.
> - **Rules** `lib/tracking/receiver.ts`:
>   - `createLocationPoller`: polls at once and then every 10 s while visible; 30 s after 3 failures in a row; checks at once on return; stops on a non-live status, or on 401 / 404 (then refresh).
>   - `addSample`: the speed samples, one per new point, the last 5 min.
>   - `serverNow`, `minutesAgo`.
>   - `liveView` → ended / arrived / waiting (Call after 60 s) / live / stale (> 60 s) / lost (> 5 min), with the ETA from `estimateEta`.
>   - `fetchJourneyLocation`.
> - **Clock** `lib/hooks/use-now.ts`: this device's time every 5 s; null in the server HTML and while hydrating, so both render the same.
> - **Card** `components/booking/journey-live.tsx`, under the header and remounted per status:
>   - On the way: "~12 min · 3.4 km", or "Your technician is nearby", or "Your technician is on the way" without a pin.
>   - Staleness: "Last updated N min ago" / "Location not available right now" / "Waiting for your technician's location…", with **Call technician** (`tel:`).
>   - Arrived: "Your technician has arrived — share code 4821".
>   - en/hi `bookings.live` (i18n 1340).
> - **Tests:**
>   - Unit: `receiver.test.ts` (18) and `journey-live.test.tsx` (9). Coverage gate: the three new files join it, 11 files at 100%.
>   - test:db 280: `serverTime`.
>   - E2E `tests/e2e/customer-tracking.spec.ts` (phone, 2 tests):
>     - (1) Two browsers. The technician starts ~2 km away → the customer sees "~10 min · 2.8 km" → 1 km on → "· 1.4 km" → arrived → the banner with the code, and no status poll while live → start code → the card goes and the status poll is back.
>     - (2) No point → waiting + Call (`tel:`) → a 90 s old point → "Last updated 1 min ago" + the ETA → 6 min → not available (also in Hindi) → no pin → "Your technician is on the way".
>   - `live-location.spec.ts` expects `serverTime`.
> - **Checks:** lint, typecheck, unit 251 (`pnpm test:coverage`), test:db 254, i18n 1340, build without DB and build. E2E: customer-tracking 2, live-location, m2-job-loop, booking-status, customer-technician, my-bookings, partner-job, journey-tracker.
> - **Still open:**
>   - TrackingMap: home pin, bike marker turned by heading and gliding between points, fit bounds. Lazy-loaded above the card.
>   - The Directions route, which brings the route ETA and the server-side call count.
>   - The "Done when": smooth marker on a low-end phone, no memory leak after 30 min, the map chunk only on this screen.
>   - All of these need the maps layer (P4-T02/T03) and the Ola key.

> **Map built (2026-12-19) — the "Done when" waits for a low-end phone and DevTools:**
> - **Spec:** 07 §4: the map, the glide, the fit rule, and the route read; the code paths. 08: the live map inside the card.
> - **Map** `components/booking/tracking-map.tsx`, inside the live card while on the way with a home pin:
>   - MapView loads by dynamic import, so the map chunk loads only on this screen.
>   - It shows the home pin, the route line and the bike.
>   - It fits home + bike at the first point; after that, only when the bike has left the view (`MapFit.ifHidden`).
>   - No browser key, or the map fails: the box goes and the text stays.
> - **Bike** (MapView `vehicle`, `lib/tracking/glide.ts`):
>   - An HTML marker that glides ~2 s, eased, with `requestAnimationFrame`. A newer point or unmount cancels the frame. Reduced motion jumps instead.
>   - A heading arrow turns the shorter way; no heading, no arrow.
>   - Shown while the point is fresh or stale, not once lost.
> - **Route ETA:**
>   - The card reads `GET /api/bookings/[id]/route` at once, then every 60 s while visible. It is the same server-capped route the technician's Route card uses (P5-T04).
>   - `liveView` passes the route to `estimateEta`: road distance while within 500 m of the route, the straight line otherwise.
> - **Tests:**
>   - Unit: glide, map-view (bike, fit rule), receiver (route ETA), journey-live (route reads, map props), tracking-map. All at 100 %.
>   - E2E `customer-tracking.spec.ts`: seeds the route row (6 calls used, so no Ola call) and adds a road-ETA test (~11 min · 3 km).
> - **Owner checks left:**
>   - Ola browser key domains (localhost:3200/3201), to see the drawn map.
>   - On a cheap Android phone: the bike glides smoothly.
>   - DevTools memory after 30 min on the page.
>   - The Network tab shows the map chunk only on this screen.

---

### [x] P5-T07 · Admin live map · `M`
**Steps:**
- `/admin/live-map`: online mechanics from `mechanic_locations` (poll 30 s while visible), active bookings coloured by status, filters (city, status), side panel; clicking an on-the-way booking polls its location endpoint (~10 s) as admin.

**Done when:**
- [x] The admin sees all online mechanics and active bookings; polling pauses when the tab is hidden

**Depends on:** P5-T01, P4-T06 · **Refs:** FR-D-06, 07 §8

**Built (2026-12-19):** `/admin/live-map` (nav **Live map** after Dispatch, `booking.assign`): `getLiveMap` (`lib/data/admin-live-map.ts`), poll = server action `refreshLiveMapAction` every 30 s via `createVisiblePoller` (paused while hidden, at once on return), city + status-group filters, MapView dots/rings beside a list that works without the map, selected-booking panel with the live bike (~10 s). Tests: unit (rules, poller, board, MapView marks), test:db 610, e2e `admin-live-map.spec.ts` (lists, filter, live panel, technician denied, no polls while hidden). The drawn map isn't checked locally (Ola browser key 403 on localhost until the owner adds localhost:3200/3201).

---

### [x] P5-T08 · GPS simulator & automated tracking test · `S`
**Steps:**
- Dev-only `/dev/gps-sim`: pick a booking, replay a recorded route JSON (`tests/fixtures/routes/begusarai-1.json`) at 1×/5× speed through the same sender code.
- Playwright: two contexts with `setGeolocation`; assert that the customer's marker position changes.

**Done when:**
- [ ] The tracking e2e test passes in CI

**Depends on:** P5-T06 · **Refs:** 07 §9

**Built (2026-12-19):** the marker check joined `customer-tracking.spec.ts`: the technician's phone (`setGeolocation`) moves 1 km north and the customer's bike marker moves up on the map. The map runs on a blank stand-in for Ola's style (`stubMapStyle` in `tests/e2e/helpers.ts`), and the CI e2e job builds with a dummy browser key so the map ships (07 §9). Passes locally on the mobile project, also with `--disable-gpu` (SwiftShader, as on the CI runner). CI green on 2026-12-19 (run 50504109353, commit 7a0943f; the first run failed only on the staff-roles menu list, fixed there).

> **Simulator built (2026-12-06) — the e2e waits for the customer's marker (P5-T06):**
> - **Spec:** 07 §9 now spells out the simulator: dev builds only, who signs in, the route format, what it sends, and that it keeps reporting at the end.
> - **Route** `web/tests/fixtures/routes/begusarai-1.json`:
>   - Format: `{ name, note, points: [{ lat, lng, t }] }`.
>   - Made up, not recorded (the `note` says so): 147 points, a ~3.5 km ride with 7 corners at 18–22 km/h, a 40 s stop, ≈ 11:38, ending at the e2e pin.
>   - The field test (P5-T09) can swap in a real ride.
> - **Replay** `lib/tracking/replay.ts`:
>   - `isValidRoute`.
>   - `positionOnRoute`: interpolated by time; heading and speed from the current stretch; no heading while standing; the last point, `done`, after the end.
>   - `createRouteReplay`: reports at once and then every second, at 1× or 5× (changeable on the way), resumes from `fromMs`, calls `onDone` once and keeps reporting the last point.
> - **Also changed:**
>   - `bearingDeg` added to `lib/utils/geo.ts`.
>   - The POST helper moved out of JourneyTracker into `lib/tracking/post.ts` (`postJourneyFix`), so the simulator sends through exactly the same code.
> - **Page** `/[locale]/dev/gps-sim` (`components/dev/gps-simulator.tsx`). English only, like `/dev/ui`.
>   - `notFound()` in production builds.
>   - Signed in as an approved technician, it lists their jobs that are on the way or arrived. You pick one and a speed, then Start / Pause / Resume / Reset.
>   - It shows ride time, position (heading, km/h), sends and the last answer. It stops and says why when the booking moves on or the server refuses.
> - **Checked by hand** in `pnpm dev`: a one-off Playwright run against the running dev server, files deleted afterwards. Partner signed in, job on the way, Start: the first point reached the live row at once and the row then followed the route (2:25 into the ride: 25.40354, 86.1112; 77°, 19.8 km/h).
> - **Tests:**
>   - `replay.test.ts` (10): the built-in route checked for length, top speed, the stop and the end point.
>   - `gps-simulator.test.tsx` (6) and `geo.test.ts` (bearing).
>   - Coverage gate: `post.ts`, `replay.ts` and the simulator join it. 8 files at 100%.
>   - Smoke e2e: `/en/dev/ui` and `/en/dev/gps-sim` are "not found" in the production build.
> - **Checks:** lint, typecheck, unit 224 (`pnpm test:coverage`), test:db 254, i18n 1330, build without DB and build. E2E: smoke (both projects), journey-tracker, live-location.
> - **Update (P5-T06):** `tests/e2e/customer-tracking.spec.ts` is the two-browser tracking test. It runs the technician's phone with `setGeolocation`, and the customer's card follows (distance, ETA, arrival). The marker check joins it with the map.
> - **Still open (Done when):** the tracking e2e asserts that the customer's marker moves. The marker comes with the TrackingMap (P5-T06, needs the map layer P4-T02/T03 and the Ola key). The partner side of that test already exists: `journey-tracker.spec.ts` drives `setGeolocation` and checks the live row.

---

### [ ] P5-T09 · Field test & tuning (real devices, Begusarai) · `S`
**Steps:**
- 3+ real journeys (bike), with screen on/off, a weak-network area, and the Google Maps switch.
- Measure battery % and mobile data per 30 min, update frequency, and ETA accuracy (predicted vs actual).
- Tune the throttle/ETA constants and record the results in the PR + `07-module-live-tracking.md`.

**Done when:**
- [ ] Results documented; agreed parameters committed

**Depends on:** P5-T06 · **Refs:** guides/06 §5
