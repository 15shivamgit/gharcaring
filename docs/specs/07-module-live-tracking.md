# 07 — Module: Live Location Tracking

**Goal:** while a mechanic is travelling to a booking, the customer sees the mechanic's position move on a map, with distance and ETA, like a cab app. It must stay cheap, private and light on battery and data.

**Transport (ADR-030):** plain HTTPS polling, because Hostinger web hosting has no inbound WebSockets. The partner app sends its position every ~10 s and the customer app fetches it every ~10 s, so the customer sees the mechanic with **~10 s lag** (up to ~20 s in the worst case). That is fine for a technician driving across town. Instant realtime (Supabase Realtime) is the upgrade path (§10).

---

## 1. Whose location, when

| Location | How we get it | Stored? | Who sees it |
|---|---|---|---|
| **Customer's home** | Customer drops a pin or uses current location once, when saving the address (Phase 4) | Yes — `addresses.lat/lng` (`DECIMAL(9,6)`), copied to `bookings.lat/lng` | Customer, assigned mechanic (after assignment), admins |
| **Mechanic — live** | Partner app GPS, only while booking status is `on_the_way` or `arrived` | **No history.** Only the latest point per active booking (`booking_live_location`, overwritten). Deleted when the booking leaves `arrived` | The booking's customer + permitted staff |
| **Mechanic — last known** | Same GPS feed, saved at most every 60 s while online | Only the latest point (`mechanic_locations`, overwritten) | Dispatch logic + admins |

We **do not** track customers live. A customer's home is a fixed point; tracking customers continuously would add privacy risk and no value.

Before accepting, an offer shows the mechanic only the **area name and distance**. The exact pin and address appear only after acceptance.

## 2. Sequence

```
Mechanic taps "Start journey"
  ├─ startJourney service → status on_the_way
  ├─ request Wake Lock (screen stays on)
  ├─ navigator.geolocation.watchPosition({ enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 })
  └─ every GPS fix → filter → keep only the latest fix
        every ~10 s → POST /api/bookings/{id}/location  { lat, lng, heading, speed, accuracy }
                      → upsert booking_live_location (one row per booking, the server's time)
                      → the same request also updates mechanic_locations (last known, at most every 30 s)
                      ← { saved, status }: the current booking status (the sender stops if it changed)

Customer opens booking (status on_the_way)
  ├─ lazy-load TrackingMap (MapLibre + Ola tiles)
  ├─ draw home pin + last known mechanic position (from the booking detail page data)
  ├─ at once, then every ~10 s while the tab is visible → GET /api/bookings/{id}/location → { status, position, updatedAt, serverTime }
  │     → animate marker, update ETA · tab hidden → polling pauses, resumes on visibilitychange
  │     (this poll replaces the page's status poll while on_the_way / arrived; a new status refreshes the page)
  └─ status → arrived:  banner "Technician has arrived — share code 4821"
     status → inspecting: tracking UI closes, polling stops

Mechanic: markArrived → keeps sending (every 30 s) until OTP verified → verifyStartOtp → stop GPS, release Wake Lock
  → the same transaction deletes the booking_live_location row
```

## 3. Sender rules (partner app)

| Rule | Value | Why |
|---|---|---|
| Drop fixes with accuracy worse than | 100 m | Avoid jumping markers |
| Send when | the first good fix at once; then every ~10 s while moving (≥ 10 s **and** moved ≥ 10 m since the last send) | Matches the customer's poll rate; one small request |
| Send even if not moving | every 30 s (heartbeat) with the latest fix, also while `arrived` — but not a fix older than 2 min (GPS lost): then nothing is sent, so the customer sees the point getting old (§4 staleness) | Customer knows the app is alive, and never sees an old point as fresh |
| Minimum gap | never two tries within 5 s (the server's limit), also after a failed one | Matches the server; no hammering on a bad network |
| Payload | `{ lat, lng, heading, speed, accuracy }` (coordinates rounded to 5 decimals ≈ 1 m; speed in m/s as the GPS gives it). The server stamps the time, because a phone's clock can be wrong | ~100 bytes |
| Server-side rate limit | `/api/bookings/{id}/location` saves at most one point per 5 s per booking (an earlier one is ignored, `saved: false`) and answers 429 above 20 posts a minute per user | Protects the shared-plan request budget |
| Last-known update | every 60 s while online and the app is open and visible: `POST /api/partner/location` `{ lat, lng, heading, accuracy }` from any partner screen (P4-T06), low accuracy (Wi-Fi/cell, `enableHighAccuracy: false`, `maximumAge` 60 s), fixes worse than 1 km dropped. During a journey this sender pauses: each saved live point also updates `mechanic_locations` (P5-T01, P5-T03). Server ignores updates < 30 s apart and answers `{ saved, online }` — `online: false` stops the sender and flips the switch to Offline | Dispatch & admin map |
| Failed send | Network error, 429 or 5xx: drop it and send the latest fix on the next try (no queue) | No backlog on poor networks |
| Stop when | the answer's status is no longer `on_the_way` / `arrived`; the server refuses (401 / 403 / 404: signed out, or no longer their job); or the mechanic leaves the job screen (it starts again when they come back). The Online switch doesn't stop it: going offline only stops new offers, and the customer still needs to see the trip in progress. Without internet the sends fail and are dropped; the screen says so, and sharing resumes by itself (P5-T03) | Privacy + battery |

Code location: `web/lib/tracking/sender.ts` (the rules above as pure functions, plus `createJourneySender`, a small timer driver the component feeds with GPS fixes — all unit-tested with fake timers, 100% branches) + `web/components/partner/JourneyTracker.tsx` + route handler `web/app/api/bookings/[id]/location/route.ts` (POST → `lib/services/tracking.ts` `shareJourneyLocation`, GET → `lib/data/tracking.ts` `getJourneyLocation`). Last known (P4-T06): `web/lib/tracking/last-known.ts` (pure rules, unit-tested) + `web/components/partner/location-beacon.tsx` (in the partner app layout) + `web/app/api/partner/location/route.ts` (calls `lib/services/locations.ts`).

**Stale online mechanics (P4-T06):** an online mechanic whose last location (and going online) is older than 20 min is set offline by the `stale-online-mechanics` cron (every 5 min, 03-data-model §7) — the app was closed, in the background, or location is off. If location is off, the partner app says so under the top bar while they are online. Each one gets a "You were set offline" notification (P6-T03); a tap opens the partner home.

## 4. Receiver rules (customer app)

- **Polling:** GET at once and then every ~10 s while the page is visible and the status is `on_the_way`/`arrived`; pause when hidden (check at once on return); back off to 30 s after 3 failed requests in a row. The response is tiny and `Cache-Control: no-store`.
  - While live, this is the page's only poll: the status poll (P2-T08) is off, and the answer's `status` does its job. A different status refreshes the page (on the way → arrived → inspecting, or cancelled). A non-live status stops the polling; 401 / 404 stop it and refresh (signed out → login).
  - The answer carries `serverTime`. Ages are measured on the server's clock (`serverTime` − `updatedAt`, plus the time since the answer arrived), so a wrong phone clock doesn't matter.
- **Map (P5-T06):** on the booking detail while `on_the_way` and the booking has a pin, a lazy map sits in the live card: the home pin (orange), the technician's bike marker, and the route line when there is one. No map without a pin, once arrived, or when the map can't load (no WebGL, Ola refused): the card's text carries on alone.
- **Marker animation:** points arrive ~10 s apart, so the marker glides from where it is to the new point over ~2 s (`requestAnimationFrame`, eased; at once with `prefers-reduced-motion`). A small arrow by the bike turns to `heading` (the shorter way round); no heading, no arrow. The marker shows only while the point is fresh or stale (≤ 5 min), not once it is lost.
- **Staleness indicator:**
  - No new position for > 60 s (`updatedAt` from the server) → "Last updated 2 min ago" + **Call technician** button.
  - No update for > 5 min → "Location not available right now" (+ **Call technician**). No ETA then: the point is too old.
  - No point yet: "Waiting for your technician's location…", counted from `journey_started_at` — **Call technician** after 60 s, "Location not available right now" after 5 min.
  - **Call technician** is a `tel:` link with the technician's number, shown only when the page may show that number (P3-T11).
- **ETA:**
  1. At journey start, call **Directions once** (Ola) to get the route polyline + duration. Cache it for the booking.
  2. Then ETA = remaining distance ÷ speed. Remaining distance = the gap to the nearest point of the polyline + the route from there to its end.
     - Speed = the observed average over the last 5 min of points (path length ÷ time), clamped to 10–30 km/h. Below 1 min of points it is 18 km/h (town two-wheeler traffic).
     - Standing still therefore counts as 10 km/h, so the ETA never runs away.
  3. Re-request Directions only if the mechanic is > 500 m off the route, or every 5 min, **max 6 calls per booking**, never two within 1 min. The count is per booking and kept by the server (`booking_routes`, P5-T04): the customer's card reads `GET /api/bookings/[id]/route` at once and then every 60 s while visible and on the way, the same route the technician's Route card reads, so neither browser can make the server call Directions more often.
  4. No route (Directions failed or not fetched yet), or more than 500 m off it while waiting for a new one: straight-line distance × 1.4 ÷ the same speed. Until the maps layer exists (P4-T02, needs the Ola key) every ETA is this one.
  - The speed samples are the points this device has seen (one per new `updatedAt`, server time), the last 5 min.
  - No home pin (addresses saved before the map picker, P4-T04): no distance and no ETA — "Your technician is on the way" with the staleness lines.
  5. Display: "~12 min · 3.4 km". Minutes are rounded up and at least 1; never seconds or false precision.
- **Fit bounds** to show both the home and the mechanic, with padding, at the first point. Later points re-fit only if the mechanic has left the view (don't fight the user's zoom).
- **Arrival hint:** when the mechanic is within 100 m of the home pin, show "Technician is nearby". The status change itself comes from the mechanic tapping **Arrived**.
- **Arrived:** the card turns into the banner "Your technician has arrived — share code 4821" (the code from the page; without one, just "Your technician has arrived"). Polling goes on for the next status.

Code:
- `web/lib/tracking/eta.ts` (pure: nearest point on the route, remaining distance, speed, ETA, the nearby hint, the Directions re-request rule; 100% covered, `pnpm test:coverage`).
- `web/lib/tracking/receiver.ts` (pure: the poller with back-off and visibility, the speed samples, what the card shows; 100% covered).
- `web/components/booking/journey-live.tsx` (the card on the booking detail, P5-T06).
- `web/components/booking/tracking-map.tsx` (the map box in the card; MapView by dynamic import, `ssr: false`, so the map chunk loads only on this screen). MapView draws the bike marker (`vehicle`) and the glide comes from `web/lib/tracking/glide.ts` (pure). The route is a list of `{ lat, lng }` points; decoding the provider's polyline is the maps layer's job (P4-T02).

## 5. PWA limitations & how we handle them (important)

| Limitation | Effect | Mitigation (v1) | Real fix |
|---|---|---|---|
| Browsers stop GPS when the PWA goes to the background or the screen locks | Updates pause | **Screen Wake Lock API** keeps the screen on during the journey (re-acquired on `visibilitychange`). Partner UI says "Keep this screen open while travelling" | Phase 9: Capacitor app with a background-geolocation plugin |
| Opening Google Maps for navigation puts our PWA in the background | Updates pause while Google Maps is in front | Default to an **in-app route view** (our map + route line + "next turn" text), so mechanics can stay in GharCare. "Open in Google Maps" is a secondary button with a note: "Live tracking pauses while Google Maps is open." Tracking resumes automatically when they return (see "In-app route view" below) | Phase 9 native app |
| Location permission denied / GPS off | No tracking | "Start journey" is blocked until permission is granted. Step-by-step guide with screenshots (hi/en) | — |
| Poor network | Gaps | The sender keeps only the latest point (no queue backlog). The receiver shows staleness and keeps polling with back-off | — |
| iOS Safari quirks | Wake Lock needs iOS 16.4+; push needs a home-screen install | Most mechanics are expected on Android. Document minimum versions | — |

### In-app route view (P5-T04)

On the partner job detail while `on_the_way` and the booking has a pin, a **Route** card sits right under the Live location card:
- **Route** from `GET /api/bookings/[id]/route` → `{ status, route }` (`getJourneyRoute`, 03 §5). The server starts the route at the technician's **last live point** (never a point the browser sends), ends it at the home pin, and alone decides when to call Directions (§4 step 3). The card asks at once, then every 60 s while visible, and at once (at most once a minute) when it sees the technician > 500 m off the route. Same access, 401 / 404 and `private, no-store` as `…/location`; 12 reads a minute per user (429).
- **Map** (MapView, lazy, ~55 % of the screen height): the route line, the home pin (orange) and the technician's own position (navy dot). It fits the route and the technician once; then it stays where the technician puts it, and **Show me** jumps back to them. Own position comes from the Live location card's GPS watch (one watch, shared in `lib/partner/journey-state.ts`), not a second one.
- **Text, also without a map** (no browser key, no WebGL, Ola down): "2.3 km left" (the gap to the route + the rest of it, `lib/tracking/route.ts`) and the next turn — "In 200 m: Turn right" (the first step ahead along the route; the provider's maneuver mapped to our own words in en/hi; unknown words → "Continue straight"; the last one → "Destination in 80 m"). Off the route by > 500 m → "You're off the route — finding a new one…", with the straight-line distance. No route (maps off, Directions failed, no live point yet) → "Route not available right now — follow the map pin, or open Google Maps." with the straight-line distance once a position is known.
- **Open in Google Maps** is the card's secondary button. Tapping it shows "Live tracking pauses while Google Maps is open. Come back to GharCare to share your location again." with **Open Google Maps** (the P4-T09 two-wheeler deep link) and **Stay here**. While the card is shown, the address section has no separate Navigate button.
- **Coming back:** the Live location card listens for `visibilitychange`; when the page is visible again and the last fix is older than 10 s, it restarts the GPS watch (the browser may have dropped it while in the background), so the next fix — sent at once by the sender's heartbeat rule — arrives within seconds. The Wake Lock is taken again as before (P5-T03).

## 6. Load math (Hostinger Business limits, ADR-030)

Assumptions: average journey 20 min. The partner sends every ~10 s, one customer device polls every ~10 s → **~0.2 requests/s per active journey**, ~240 requests per journey. Each request reads or upserts one indexed row (target < 50 ms).

| Simultaneous journeys | Requests / s | Busy entry processes (avg, at 50 ms) | Fits Business plan? |
|---|---|---|---|
| 5 (pilot) | ~1 | < 1 of 60 | Yes |
| 20 | ~4 | < 1 | Yes |
| 50 | ~10 | ~1 | Yes, watch CPU |
| 100+ | ~20+ | 1–3, spikes higher | Measure. "Many simultaneous live trackings" is an ADR-030 trigger → Supabase Realtime (§10) |

Database: one `booking_live_location` row per active journey (deleted at the end) — no growth. Monthly cost: ₹0 extra (included in the hosting plan).

**Directions API:** ≤ 6 calls per booking. Inside the Ola free tier (official rate card: 100K / API / month) up to ~16K bookings per month.

## 7. Security & privacy

- `/api/bookings/{id}/location` goes through the data-access layer and services (`lib/data`, `lib/services`, ADR-030). No session → `401`. A booking the caller has no part in answers `404`, the same as a missing one, so booking ids can't be probed:
  - **POST (send):** the session user is the booking's assigned mechanic (a non-mechanic → `403`, another mechanic → `404`) **and** the status is in (`on_the_way`, `arrived`). Any other status → `200 { saved: false, status }`, nothing is written, and the sender stops.
  - **GET (receive):** the session user is the booking's customer, the assigned mechanic, or staff with `booking.view` for the booking's city (else `404`). The position comes only while the status is in (`on_the_way`, `arrived`); otherwise `position: null` with the current status.
- The check runs on **every** request, so access ends the moment the status changes to `inspecting` — there is no long-lived channel to revoke.
- The `booking_live_location` row is deleted in the same transaction as `verifyStartOtp` or `cancelBooking` (the only ways out of `on_the_way`/`arrived`). A post locks the booking (`FOR UPDATE`; MariaDB has no `FOR SHARE`), so it can't write the row back in between. The daily `purge-location-data` cron deletes any row whose booking is no longer `on_the_way`/`arrived` (safety net).
- The public track page (`/track`, P6-T11) never shows the position. With the right booking ID + phone it gives only a five-minute ETA band while `on_the_way`, from the straight line to the home pin (× 1.4 at 18 km/h), and only if the last point is under 5 min old (`lib/tracking/public.ts`).
- No location history is stored. Only the distance from the pin is: at offer time (`booking_offers.distance_m`, `offer_sent`) and at `markArrived` (`distanceM` in the `arrived` event, for disputes). Both are erased after 1 year (`data-retention`, P8-T19).
- `mechanic_locations` is overwritten in place, and admins can read it only for operations. When a mechanic goes offline, their row is kept for 24 h, then deleted by the `stale-online-mechanics` job (P4-T06).
- `POST /api/partner/location`: session required (401); a signed-in user without a mechanics row → 403; bad body → 400; more than 10 posts a minute per user → 429. Answers `private, no-store`.
- The privacy notice states plainly: "We use your location only while you are travelling to a booking and while you are online for job matching."

## 8. Admin live map (Phase 5)

- Page `/admin/live-map`: markers for **online mechanics** (from `mechanic_locations`, polled every 30 s while the tab is visible) and **active bookings** (pins coloured by status).
- Click a booking marker → side panel with the booking, plus a live mechanic marker (polls that booking's `/api/bookings/{id}/location` every ~10 s, same permission check as above).
- Everything is polling, so load stays flat and predictable.

As built (P5-T07):
- **Who:** staff with `booking.assign` (ops manager, ops agent, super admin), in their cities. Admin nav: **Live map**, after Dispatch.
- **Data** `getLiveMap(actor, { city, status })` (`lib/data/admin-live-map.ts`), and the poll `refreshLiveMapAction({ city, status })` (`lib/actions/admin-live-map.ts`, a server action wrapped in `adminAction("booking.assign")` like every admin endpoint — 09 §9; signed out or without the permission it answers a code and the page reloads into the usual redirect):
  - **Bookings:** every unfinished booking (`pending` … `in_repair`) in scope with a home pin, at most 500, waiting ones first. Each has its code, status, service, city, day and slot, and the technician's name. Unfinished bookings without a pin are only counted ("3 more have no map pin").
  - **Technicians:** approved, and online or on a job, with a location fresher than the stale rule (20 min, the dispatch rule). Each has its name, online / on a job, and when the location was saved. A technician with no base city shows in every city.
  - **Filters:** city (the staff member's cities; one outside them is ignored) and status group: all · waiting (`pending`) · assigned · travelling (`on_the_way`, `arrived`) · working (`inspecting`, `estimate_sent`, `in_repair`). The status filter narrows the bookings only.
- **Screen:**
  - The map (MapView, lazy) shows bookings as filled dots coloured by group: waiting orange, assigned navy, travelling blue, working green. Technicians are rings: green online, blue on a job.
  - It fits all markers once; after that it stays where staff put it.
  - Next to it (under it on phones) is a **list**: the counts, then the bookings (waiting first) and the technicians. It works without the map. Clicking a dot or a row selects that booking.
  - **Selected booking panel:** code (a link to the booking page), status chip, service, day and slot, technician.
    - While `on_the_way` / `arrived`, it polls the booking's live location (~10 s, the customer card's poller). It shows "Updated N min ago" and the technician's bike on the map (the gliding marker, P5-T06).
    - Another status shows no live point.
- **Polling:** the list and markers every 30 s while the tab is visible, paused while hidden, and refreshed at once on return. A failed poll keeps the last data and says "Couldn't refresh — showing the last update".

## 9. Testing

- **Unit:** `sender.ts` throttle/filter rules and `eta.ts` maths (Vitest, fake timers).
- **Manual on real devices:** two phones (mechanic + customer), a walk/ride around the block, screen on/off, network toggling, Google Maps switch.
- **Simulator (P5-T08):** `/[locale]/dev/gps-sim`, so tracking can be tested on a desktop. It exists in dev builds only (`pnpm dev`); production builds answer "not found".
  - Sign in as the assigned technician. The page lists their jobs that are on the way or arrived. Start the journey on the job screen first (or set the status in MySQL), then close that screen: it would share the computer's own location too.
  - It replays a route JSON at 1× or 5×. The format is `{ name, points: [{ lat, lng, t }] }`, with `t` in seconds from the start. The built-in route is `web/tests/fixtures/routes/begusarai-1.json`: a made-up ~3.5 km ride (≈ 11 min, with a 40 s stop) ending at the e2e pin. Swap in a real recording from the field test (P5-T09).
  - Every second, the position along the route goes into the same sender (`createJourneySender`, §3) and the same `POST …/location`. The position is interpolated by time, with heading and speed from the current stretch (`lib/tracking/replay.ts`). At the end it stays on the last point, standing, so the heartbeat goes on.
  - Chrome DevTools → Sensors → Location also works, one point at a time.
- **E2E (Playwright):** `context.setGeolocation()` + `grantPermissions(['geolocation'])` for both browser contexts. Assert that the customer's marker moves.
  - As built (P5-T08): `tests/e2e/customer-tracking.spec.ts` (phones). The technician's context shares its position through the real JourneyTracker; the customer's context sees the distance / ETA follow, the bike marker (`map-vehicle`) on the map, and the marker moving north on screen when the phone moves 1 km north (the map stays put, both points being in view).
  - The map is real MapLibre (WebGL; Playwright's Chromium falls back to SwiftShader on a runner without a GPU), but Ola's style is swapped for a blank one by `stubMapStyle` (`tests/e2e/helpers.ts`, `context.route`), so no test calls Ola. CI builds with a dummy browser key (`NEXT_PUBLIC_OLA_MAPS_API_KEY` in the e2e job) so the map ships; other specs see Ola refuse it and carry on without the map, exactly as on localhost with the real key.
  - Not covered here: how Ola's own map looks (owner check with the real key).
- **Permissions (`pnpm test:db`):** an unrelated user gets `403` on GET and POST; nobody can read or write after `inspecting`; the row is gone after `verifyStartOtp`.

## 10. Upgrade paths (native partner app, realtime)

- Wrap the partner app with Capacitor (same Next.js code via remote URL or static export of `/partner`).
- Use a background-geolocation plugin with a foreground-service notification ("GharCare is sharing your location for booking GC2612-00042").
- The native plugin POSTs to the same `/api/bookings/{id}/location` endpoint (it keeps working with the screen off). Customer code doesn't change.
- **Realtime upgrade (ADR-030 triggers):** if many simultaneous journeys or a need for instant updates appears, switch the transport to Supabase Realtime Broadcast. Only `lib/tracking/*` and the track endpoint change; the throttling, ETA and privacy rules stay.
- Google Play requires a background-location declaration with a clear justification and video. Prepare it early.
