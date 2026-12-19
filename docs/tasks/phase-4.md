# Phase 4 — Maps, Address Pin, Nearby Search & Auto-Dispatch

**Goal:** customers pin their exact home on a map. Bookings outside service areas are blocked. The system **automatically offers** each booking to the nearest suitable mechanics, and mechanics navigate with one tap.
**Estimate:** 8–10 days
**Specs:** FR-C-03, 04, 09 · FR-M-07, 10 · FR-D-08, 09 · `06-module-booking.md §4` · ADR-006, ADR-030 (geo, cron) · `05-external-services.md §4`

---

### [x] P4-T01 · Spike: Ola Maps quality baseline · `S`
**Goal:** Ola Maps is decided (ADR-006). Know its weak spots in our towns before building on it.
**Steps:**
- Take 15 real addresses/landmarks in Begusarai and Patna (mohallas, wards, landmarks like temples and schools).
- Test Ola autocomplete hits, reverse-geocode quality, and the map detail of small lanes.
- Record the results in a new "Ola quality baseline" section in `05-external-services.md §4`, plus UX mitigations (e.g. "Can't find it? Drag the pin and type a landmark").
- Plan a `maps_lookup_failed` analytics event to measure the Google switch triggers in ADR-006.
- Tooling: `pnpm maps:baseline` (`web/scripts/maps-baseline.mjs` + `maps-baseline-places.json`) runs the 15 places against Ola and writes a report to fill in.

**Done when:**
- [x] Baseline results and mitigations are documented

**Depends on:** P0-T11 (API keys) · **Refs:** ADR-006

> **Progress (2026-12-05) — blocked on the Ola key (P0-T11):**
> - **Done:** the "Ola quality baseline" section in 05 §4 — method, the 15 places, the results table to fill in, what the results decide, eight UX mitigations, and the analytics plan (`maps_lookup_failed` + new `address_pin_set`, the 15% trigger formula; ADR-006 and P4-T03 updated). The REST basics from Ola's guides (endpoints, `api_key`, `X-Request-Id`, domain whitelisting) and the two-key setup (`OLA_MAPS_API_KEY` added to `.env.example` and guides/01).
> - **Tooling:** `pnpm maps:baseline` (`web/scripts/maps-baseline.mjs`, places in `maps-baseline-places.json`). It was tried with faked Ola answers: errors, non-JSON answers, results in the wrong city, no results, and the key stripped from the saved files.
> - **2026-12-18 — run, refused:** every call answered 403 "Domain is not allowed". Both `OLA_MAPS_API_KEY` and `NEXT_PUBLIC_OLA_MAPS_API_KEY` in `web/.env.local` hold the same key, and it is limited to whitelisted domains; a server call carries no domain. Owner: in the Ola Maps console make a **second key without a domain restriction** (server use only, never in the browser) and put it in `OLA_MAPS_API_KEY`; keep the domain-restricted one as `NEXT_PUBLIC_OLA_MAPS_API_KEY` (add `localhost` to its domains for local testing).
> - **Done (2026-12-18):** the owner added a second, unrestricted server key; `pnpm maps:baseline` ran (45 calls, all answered, autocomplete median 258 ms) and the lanes were checked on Ola static maps at zoom 16–17. Results in 05 §4: autocomplete found 14 / 15 within 15 km (provisional verdicts 8 ✅ · 5 ⚠️ · 2 ❌ — the ward and Hindi Begusarai query fail), forward geocode is unreliable (other states, HTTP 500 for Devanagari), reverse geocode gives the mohalla and PIN in `address_components`, Begusarai lanes are drawn but unnamed, Patna's named. **Outcome: build as planned, pin + landmark; no new ADR.** New for P4-T02/T03: autocomplete only (no geocode of typed text, no Place Details), drop suggestions > 15 km from the city, area/PIN from `address_components`, static maps through our own route, mitigation 9 (Hindi → "try English letters"). Owner may correct any verdict in 05 §4 from local knowledge.
> - **Was to finish:** the owner adds `OLA_MAPS_API_KEY` to `web/.env.local`; run `pnpm maps:baseline`; someone who knows the towns fills in the Verdicts and checks lane detail; copy the numbers into the results table and pick the outcome under "What the results decide".

---

### [x] P4-T02 · Maps provider layer · `M`
**Steps:**
- `lib/maps/provider.ts` interface: `autocomplete(q, near)`, `geocode(text)`, `reverseGeocode(lat,lng)`, `directions(from,to)`, `staticMapUrl(points)`, `styleUrl()`.
- Ola implementation (`lib/maps/ola.ts`).
- Server route handlers `/api/maps/*` proxy geocode/autocomplete/directions (hides usage patterns, adds caching, rate-limits per user). Tiles use the referrer-restricted public key.
- Cache: reverse-geocode results by rounded coordinate (5 decimals) for 30 days; autocomplete 1 day.
- How it's built: 05 §4 "Maps provider layer (P4-T02)" (no `geocode(text)`; directions is server-only, no public route; `staticMap` returns the image through `/api/maps/static`).
- From the baseline (05 §4): search is Autocomplete only (predictions carry the point; `geocode(text)` is not used on customer text — wrong states, HTTP 500 on Hindi); drop predictions > 15 km from the city and sort by distance; reverse geocode returns area (`neighborhood` → `sublocality` → `locality`) and PIN from `address_components`; static map images through our own route with the server key.

**Done when:**
- [x] Unit tests with a mocked fetch; switching provider needs changes in one file only

**Depends on:** P4-T01 · **Refs:** 02-architecture §3 rule 7

> **Done (2026-12-18):** spec 05 §4 "Maps provider layer (P4-T02)".
> - `lib/maps/provider.ts` (interface + types: `autocomplete`, `reverseGeocode`, `directions`, `staticMap`, `styleUrl`; results `{ ok, value } | { ok: false, error }`, never throws), `ola.ts` (8 s timeout, `X-Request-Id`, key only in `api_key`), `index.ts` (`getMapsProvider()` — the one file to change to switch vendor; null without `OLA_MAPS_API_KEY`), `cached.ts` (`"use cache"`: searches 1 day per city + normalised query, reverse geocodes 30 days per point at 5 decimals; failures 1 minute; profiles `mapsSearch` / `mapsPlaces`), `geo.ts` (polyline, India box, rounding, ≤ 15 km / nearest first / ≤ 5), `requests.ts` (zod query parsing), `http.ts` (private answers; 503 logs only the vendor's error code). City centres added to `lib/catalog/cities.ts`.
> - Routes (signed in, `getActiveSession`): `GET /api/maps/autocomplete` (60/min per user, 120/min per IP), `/api/maps/reverse` (30/min), `/api/maps/static` (PNG, 60/min, browser keeps it a day). Directions has no public route (server-side for P5-T06). No CSP change: the browser only talks to our origin until MapView (P4-T03).
> - **Checks:** unit tests on a mocked fetch with the answer shapes the baseline recorded (100% coverage of `lib/maps`), both builds, e2e `maps-api` (401 / 400, and with the local key real answers: "Begusarai Junction" found, reverse → an area + 8511xx PIN, a dark PNG; in CI without the key it checks the 503s). Browser: the static map and a Patna "PMCH" search opened signed in.

---

### [~] P4-T03 · MapView & LocationPicker components · `M`
**Steps:**
- `components/map/MapView.tsx`: MapLibre + provider style, loaded with `next/dynamic` (`ssr:false`), fixed-height container (no CLS), attribution.
- `LocationPicker`: centre pin (the map moves under a fixed pin), "Use my current location" (Geolocation API, permission UX), reverse geocode → suggested area/city/pincode, search box with debounced autocomplete (300 ms).
- Verify the map chunk is **not** in the first-load JS of other routes.
- Track `maps_lookup_failed` `{surface, outcome, city, query_length}` for each failed search and the new `address_pin_set` `{method, outcome, city}` when the pin is saved — **never the query text** (it may contain an address). Add `address_pin_set` to the event allow-list and `query_length` to the allowed prop keys (`lib/analytics/events.ts`, 03 §`analytics_events`). Definitions and the trigger formula: 05-external-services §4 "Ola quality baseline". Build the UX mitigations listed there.

**Done when:**
- [~] Picker works on a low-end phone; the map chunk loads only on this screen (checked in build output/analyzer) — the chunk part is checked (build manifests + e2e); the drawn map and a low-end phone are left to the owner (below)

**Depends on:** P4-T02 · **Refs:** guides/04 rule 5, FR-C-03, FR-C-04

> **Code done (2026-12-19), `[~]` until the map is seen drawn and tried on a phone:**
> - **Package:** `maplibre-gl` ~6.21.0 (owner said yes 2026-12-19; 6.21 is the newest release older than two weeks). v6 is ~300 KB gzip + a ~150 KB worker (05 §4 table updated).
> - **Specs:** 05 §4 ("How it is wired", "Location picker"), 03 `analytics_events` (allowed prop keys incl. `query_length`), 08 (address form: picker first), 02 tree, guides/05 (CSP).
> - **Map:** `components/map/map-view.tsx` — the only importer of MapLibre; Ola's light / dark vector style (`lib/maps/style.ts`: `olaStyleUrl`, `olaTransformRequest` puts the browser key on `api.olamaps.io` URLs only), bounded to India, no rotate / tilt, compact attribution, canvas `aria-label`; ready on `style.load`, an error before that = no map; `goTo` moves the camera; the colour mode swaps the style.
> - **Worker / CSP / precache:** `scripts/maplibre-worker.mjs` (`predev` / `prebuild`) copies MapLibre's worker to `public/maplibre/worker-<version>.js` (git-ignored, lint-ignored) and the map uses it (`setWorkerUrl`), so `worker-src` stays `'self'`. CSP `connect-src` + `https://api.olamaps.io`. The service worker no longer precaches files over 400 KB (`maximumFileSizeToCacheInBytes`), so installing the app skips MapLibre (1.06 MB) and its worker (524 KB) — the build prints that as a warning on purpose.
> - **Picker** `components/map/location-picker.tsx` (MapView via `next/dynamic`, `ssr: false`): "Use my current location" first (high accuracy; blocked / failed / > 100 m messages), search (combobox, our cities only, 3+ characters, 300 ms, ≤ 5 suggestions via `/api/maps/autocomplete`, arrows + Enter or tap; no results → "Can't find it? Move the map…" + "Try English letters" for Hindi script; 503 → "Search isn't working…"), a fixed 256 px map with a centre pin the map moves under, and a status line. The city centre is never a pin: only GPS, a picked suggestion or moving the map sets one. 700 ms after the pin rests `/api/maps/reverse` names the place and fills an **empty** Area / PIN. No browser key / WebGL / Ola refuses → "The map isn't available right now…", GPS still works, no search (mitigation 8). Rules in `lib/maps/picker.ts`, calls in `lib/maps/client.ts`.
> - **Address form:** the picker is the first section of add / edit (opens on the saved pin); hidden `lat` / `lng` (6 decimals) go to `saveAddressAction` (absent → an edit keeps its pin). Optional until P4-T04.
> - **Analytics:** `address_pin_set` `{ method, outcome, city }` once per form on submit with a pin set there; `maps_lookup_failed` `{ surface: "address_picker", outcome, city, query_length }` once per failed search string — never the text. `address_pin_set` + `query_length` added to the allow-lists (`lib/analytics/events.ts`).
> - **Checked:** the MapLibre chunk is referenced only by the address form's chunk, used by `/app/addresses/new` and `/app/addresses/[id]/edit`, and loaded on demand; e2e: home, booking step 1 and the address list fetch no MapLibre code.
> - **Tests:** unit `style`, `picker`, `client`, `map-view` (fake MapLibre), `location-picker` (12: GPS, search keyboard / tap / none / Hindi / down / superseded, drag, reverse fill, city change, saved pin, no map, server HTML), events, CSP — all in the coverage list. E2E `location-picker.spec.ts` (GPS → pin saved + event + edit keeps it; map + search or the no-map path; MapLibre only on this screen); `addresses.spec.ts` still passes.
> - **Not seen yet:** Ola answers 403 to the browser key from `localhost:3200` (the Playwright server): the key's allowed domains have only the owner's dev port. So the e2e ran the "map isn't available" path, and the drawn map wasn't checked in a browser.
> - **Owner:** (1) in the Ola Maps console add `localhost:3200` and `localhost:3201` to the browser key's allowed domains (and the real domain before launch), then say so — the e2e and the browser check will then draw the real map; (2) on a low-end Android phone open Add address: the map moves smoothly, "Use my current location" puts the pin on the house.

---

### [x] P4-T04 · Address form with pin + migration of old addresses · `S`
**Steps:**
- The address form gets the LocationPicker as its first step; `lat`/`lng` become required for new addresses.
- Existing addresses without a location: the booking step 2 prompts "Set exact location on map" before continuing.
- `createBooking` now copies `lat`/`lng` and rejects addresses without them.

**Done when:**
- [x] No new booking can be created without coordinates — except the two kept on purpose (05 §4 mitigation 8, 06 §2): an address saved with **no map** (`location_unconfirmed`) and **staff** bookings; both get the `location_unconfirmed` flag and, with no pin, are never auto-dispatched.

**Depends on:** P4-T03 · **Refs:** FR-C-03

> **Done 2026-12-19.**
> - **Data:** migration 0047 `addresses.location_unconfirmed` (default false, so every old pinless address must get a pin). `createAddress` / `updateAddress` take `requirePin` (the customer's form) → `LOCATION_REQUIRED`; an edit without `lat` / `lng` keeps the saved pin; a pin clears the mark. Validation: `lat` / `lng` both or neither.
> - **Form:** the picker sends `pinUnavailable=1` only when the map failed and there is no pin; `saveAddressAction` then saves without one. A refused save shows "Set your exact location…" and a red border on the picker until a pin is set. The address list marks a pinless card.
> - **Booking:** `insertBookingTx(requirePin)`: the customer's `createBooking` refuses an old pinless address (`LOCATION_REQUIRED`); an unconfirmed one and staff bookings go through with `flags: ["location_unconfirmed"]`. Step 2 shows "Exact location not set" + "Set exact location on map" (edit with `?next=` back to step 2) and won't continue; step 3's error links back to the address.
> - **Tests:** unit validation + picker (`pinUnavailable`, invalid mark); `test:db` `580-address-pin` (form rule, kept pin, old address, flags, staff); e2e `address-pin.spec.ts` (old address → step 2 → pin → booked unflagged; no map → unconfirmed → flagged; with the map the pin is required). The e2e helper `customerWithAddress` now pins with GPS (`HOME_PIN`).
> - **Not seen yet:** the "with the map" branch of the e2e runs only once the browser key allows `localhost:3200` (P4-T03 owner step).

---

### [x] P4-T05 · Service areas & serviceability · `M`
**Steps:**
- `isServiceable(lat, lng)` in `lib/data/areas.ts` (haversine against the active `service_areas` centre/radius, + 1 m on the edge; the few active rows are checked in code, `lib/areas/rules.ts`), used in `createBooking` and staff bookings (`AREA_NOT_SERVICEABLE`; an address without a pin goes by its city) and in booking step 2 before step 3.
- "Notify me when you launch here" button → `leads` row with `type = 'area_interest'` (city + coarse location; table from AC-T23, which replaces the separate `area_interest` table).
- `service_pincodes` table + "Do we serve my area?" pincode check widget on home/service pages (FR-A-12); admin pincode list with CSV import under Cities & areas.
- `/admin/areas`: list + map editor (centre pin + radius circle), active toggle.

**Done when:**
- [x] A booking just outside the radius is refused with a friendly message; interest is recorded; `test:db` for `isServiceable` (inside, on the edge, outside) — 2026-12-19: `tests/db/590-service-areas.test.ts`, e2e `service-areas.spec.ts` (step 2 outside → Notify me lead; admin add area + PIN import → website PIN check + Notify me). The area editor's drawn map is checked once Ola's browser key allows localhost (manual lat/lng works meanwhile).

**Depends on:** P4-T04 · **Refs:** FR-C-09, FR-D-08

---

### [x] P4-T06 · Mechanic last-known location · `S`
**Steps:**
- Migration `mechanic_locations` (`lat`/`lng` `DECIMAL(9,6)`, index on `(lat, lng)`) + `mechanics.online_since` (set by `setOnline`, so a mechanic who just went online isn't stale before the first fix); route `POST /api/partner/location` → service `updateMechanicLocation` (ignores calls < 30 s apart and fixes worse than 1 km; approved + online only, else answers `online: false`).
- Partner app: while **online and the app is open** (and visible), send a position every 60 s (low accuracy is fine) from the partner layout, so every partner screen sends. Stop when offline; when the server answers `online: false`, flip the switch to Offline. Location blocked → a note under the top bar.
- Hostinger cron → `/api/cron/stale-online-mechanics` (`CRON_SECRET` header, `lib/cron/auth.ts`; no update for 20 min → offline; also deletes last-known rows of mechanics offline for 24 h). The push "You were set offline" is added to P6-T03 (no push yet).
- Tests: unit (fix rules, cron secret), `test:db` (throttle, approved + online, validation, stale job incl. a fix arriving in time and the 24 h delete), e2e (online → row in MySQL; server says offline → switch flips; cron needs the secret and sets a quiet partner offline; blocked location note).

**Done when:**
- [x] The admin can see the last-known positions in the DB; the stale job works

**Depends on:** P3-T06 · **Refs:** 07-module-live-tracking §1, 03-data-model §7

> **Done (2026-12-05):**
> - **Specs:** 03 (`mechanics.online_since`, `mechanic_locations` write rules, `setOnline` / `updateMechanicLocation` / new `setStaleMechanicsOffline` rows, the cron secret rule in §7 and the job's answer), 07 §3 (the last-known sender: `POST /api/partner/location`, low accuracy, ≤ 1 km, `online: false`), §7 (route checks, the 24 h delete), the stale-mechanics paragraph and code locations, 08 (partner home: the sender and the location note), guides/05 §6 and guides/07 (cron list), P6-T03 (push "You were set offline").
> - **Database:** migration `0014_mechanic_locations`: the `mechanic_locations` table (one row per mechanic, index `(lat, lng)` for P4-T07) and `mechanics.online_since`. Mechanics online at deploy time get `online_since` = now, so the job gives them 20 minutes.
> - **Service** `lib/services/locations.ts`:
>   - `updateMechanicLocation`: mechanics only (`FORBIDDEN`); India box, heading 0–359, accuracy ≥ 0 (`VALIDATION`, `lib/validation/location.ts`). It locks the mechanic row like `setOnline`, so a fix can't land after going offline. Not approved or offline → `{ saved: false, online: false }`; a row younger than 30 s or accuracy > 1 km → `{ saved: false, online: true }`; else upsert. No audit.
>   - `setStaleMechanicsOffline`: online mechanics with neither a fix nor going online in 20 min → offline (batches of 200; the update repeats the condition, so a fix that arrives meanwhile wins; safe to run twice). It also deletes last-known rows older than 24 h of mechanics who are offline (the retention in guides/05 §6), since no purge job exists yet.
>   - `setOnline` sets `online_since` (null when going offline); suspending clears it too.
> - **Routes:**
>   - `POST /api/partner/location`: 401 without a session, 403 if not a mechanic, 400 for a bad or oversized body, 429 above 10 a minute; answers `{ saved, online }`, `private, no-store`.
>   - `GET|POST /api/cron/stale-online-mechanics` → `{ setOffline, cleared }`. `lib/cron/auth.ts` is the shared check for every future cron route: constant-time `x-cron-secret` compare; a wrong or missing header → 401; `CRON_SECRET` unset or shorter than 32 characters → 503 (no job runs). `.env.example` says so.
> - **Partner app:**
>   - `components/partner/location-beacon.tsx` sits in the partner layout (streamed via `partner-location.tsx`, approved partners only), so every partner screen sends. While online and visible it takes one low-accuracy fix a minute (`lib/tracking/last-known.ts`: 5 decimals, whole-degree heading, > 1 km dropped) and posts it. Hidden → paused, offline → stopped, a failed send is dropped.
>   - The Online switch and the sender talk through a window event (`lib/partner/online-event.ts`): the sender starts when the switch saves Online. When the server answers `online: false` (the stale job ran, or staff suspended them), the switch flips to Offline.
>   - Location blocked, or a browser without it → an amber note under the top bar: job requests need location, and they will be set offline after 20 minutes (en + hi).
> - **Admin:** the positions are in MySQL (`mechanic_locations`). The live map that shows them comes with P5 (`/admin/live-map`).
> - **Tests:**
>   - DB `240-mechanic-locations` (8 tests): `online_since` on online / offline / suspend; save and overwrite with the 30 s gap; > 1 km not saved; offline and unapproved told to stop; non-mechanics and bad input refused; the stale job (closed app, blocked location, a legacy online row, a sending one, just online, 19 min on the edge; safe to run twice); a fix in time keeps them online and an offline mechanic can't post their way back; the 24 h delete never touches an online mechanic. `230` now expects `isOnline` from `getOwnMechanicStatus`.
>   - Unit `lib/tracking/last-known.test.ts` and `lib/cron/auth.test.ts`.
>   - E2E `partner-location.spec.ts` (mobile): going online → the row in MySQL; set offline behind its back → the next fix flips the switch (Playwright clock); the cron route refuses without or with a wrong secret, then sets a 25-minutes-quiet partner offline; blocked location → the note, gone when offline; the location route needs a session. `playwright.config.ts` gives the test server a test-only `CRON_SECRET`.
>   - `partner-job.spec.ts` "another partner's job is not found" got `test.slow()`: three logins took 29.7 s against the 30 s limit locally, and it timed out at the same line twice.
> - **Owner:** run `pnpm db:migrate` (0014) on staging/prod. Add the Hostinger cron job (P0-T13), every 5 min: `curl -fsS -H "x-cron-secret: $CRON_SECRET" https://<domain>/api/cron/stale-online-mechanics`, with a 32+ character `CRON_SECRET` in hPanel.
> - **Later:** the push "You were set offline" (P6-T03); dispatch reads these rows (P4-T07); piggy-backing on the journey track request and the live map (Phase 5).

---

### [x] P4-T07 · Dispatch engine · `M`
**Steps:**
- Migration `booking_offers` (+ partial unique index for one active offer per booking).
- `lib/services/dispatch.ts`: `findNearbyMechanics` (bounding-box + haversine in SQL, filters + score per 06-module-booking §4, including the in-house bonus while `dispatch_prefer_in_house` is on — ADR-028, setting added in P3-T15), `advanceDispatch` (one round; was `dispatchNextOffer`), `respondOffer` (`SELECT … FOR UPDATE`, expiry check), `runDispatchSweep`.
- `createBooking` calls dispatch after its transaction commits. Offer expiry is enforced **lazily** (every read/respond checks `expires_at`; the booking status poll advances expired offers, and from P4-T08 the mechanic's offer poll) plus a Hostinger cron → `/api/cron/dispatch` at the minimum interval allowed (P0-T13). After max attempts → admin alert event (`dispatch_exhausted`). Rules in 06 §4 "Implementation rules": rounds, `dispatch_retry_at`, withdrawals on assign / cancel / reschedule, bookings without a pin stay manual.
- `test:db`: ordering (an in-house technician beats an equal partner while the setting is on, not when it's off), exclusions (busy, offline, no skill, already offered), concurrent accept (two parallel calls), expiry.

**Done when:**
- [x] With 3 seeded online mechanics, a new booking is offered to the nearest one; rejecting moves it to the next; accepting assigns it

**Depends on:** P4-T06, P3-T07 · **Refs:** 06-module-booking §4

> **Done (2026-12-05):**
> - **Specs:** 06 §4 gained "Implementation rules" (rounds, `dispatch_retry_at`, candidates, score inputs, accept re-checks, withdrawals, no pin → manual); `dispatchNextOffer` / `expireDueOffers` are now `advanceDispatch` / `advanceDispatchIfDue`. 03: `bookings.dispatch_retry_at`, `booking_offers` notes, service rows `advanceDispatch` / `respondOffer` / `runDispatchSweep`, the cron row `dispatch`, setting `dispatch_score_weights`, the staff-only events. 02 §6.2 and guides/07 (cron list).
> - **Database:** migration `0015_booking_offers`: the `booking_offers` table (status `offered` / `accepted` / `rejected` / `expired` / `withdrawn`, `distance_m`, `expires_at`). One open offer per booking is a unique index on a generated column (`open_booking_id` = `booking_id` while `offered`), the same trick as `open_booking_id` on bookings. Plus `bookings.dispatch_retry_at`.
> - **Score** `lib/bookings/dispatch-score.ts` (pure): distance (1 at the pin, 0 at the radius) · rating (4.0 below 5 reviews) · acceptance (0.8 below 5 answered offers in 30 days) · in-house bonus while `dispatch_prefer_in_house` is on. Weights from the new setting `dispatch_score_weights` (0.6 / 0.3 / 0.1 / 0.2). Equal scores → nearer first, then id.
> - **Service** `lib/services/dispatch.ts`:
>   - `findNearbyMechanics`: one SQL query: approved, online, skill, location younger than 20 min, bounding box + haversine ≤ `LEAST(dispatch_radius_km, service_radius_km)`, not busy in that date + slot, never offered this booking, no other live offer.
>   - `advanceDispatch` (one round, booking row locked): expires an overdue offer, then makes the next offer (`offer_sent`, with score and distance in the payload) or finds nobody (`dispatch_no_candidates`, retry in 2 min). Both count as an attempt; at `max_dispatch_attempts` → `dispatch_exhausted` once, and the booking waits for staff. `advanceDispatchIfDue` does it only when an offer is overdue or a retry is due.
>   - `respondOffer`: the offered mechanic only (others `NOT_FOUND`, non-mechanics `FORBIDDEN`). Locks booking + offer. Expired, already answered, booking no longer pending, or the mechanic is no longer approved / now busy in that slot → the offer is closed, the next round runs and commits, then `OFFER_NO_LONGER_AVAILABLE`. Accept → `assigned` (actor = the mechanic, payload `offerId`); reject → `offer_rejected` + the next round in the same transaction.
>   - `runDispatchSweep`: overdue offers and due retries (up to 100 of each, within 60 s a run), each in its own transaction.
> - **Wiring:**
>   - `createBooking` and `adminCreateBooking` set `dispatch_retry_at` = now when the address has a pin and run a round after commit (a failure is logged, never fails the booking).
>   - `adminAssign`, `cancelBooking` and rescheduling a pending booking withdraw the open offer (`offer_withdrawn`). Rescheduling and `adminUnassign` start dispatch again, skipping mechanics already offered.
>   - The booking status poll (`GET /api/bookings/[id]/status`) advances a pending booking when due, so an open customer or staff screen moves things along.
>   - New route `GET|POST /api/cron/dispatch` (`cronGuard`) → `{ advanced }`. New error `OFFER_NO_LONGER_AVAILABLE` and the staff event labels (en + hi).
> - **Tests:**
>   - Unit `dispatch-score.test.ts` (6).
>   - DB `250-dispatch` (11):
>     - the done-when: 3 online mechanics, nearest offered → reject → next → accept → assigned; the customer sees only `assigned`;
>     - the in-house bonus on and off;
>     - exclusions: offline, no skill, stale location, outside their own radius, outside 10 km, busy in the slot, another live offer, already offered;
>     - no pin → never dispatched;
>     - expiry via a late answer, the status poll and the sweep;
>     - `max_dispatch_attempts` → `dispatch_exhausted` once;
>     - two accepts at once → exactly one wins;
>     - who may answer;
>     - accept after staff gave them another job in the slot;
>     - withdrawals on staff assign / cancel / reschedule, and unassign re-dispatches.
>   - `060` / `110` now expect a dispatch event after reschedule / unassign. Full DB suite 241/241; related e2e (booking, status, admin bookings / assisted / dashboard, M2 loop, partner home / job, my bookings) 34 passed.
> - **Owner:** run `pnpm db:migrate` (0015) on staging/prod. Add the Hostinger cron job, every minute (or the shortest allowed): `curl -fsS -H "x-cron-secret: $CRON_SECRET" https://<domain>/api/cron/dispatch`.
> - **Not visible yet:** mechanics see offers from P4-T08 (offer poll and screen), and no address has a pin until the map picker (P4-T04). Until then every booking stays manual, as today. Staff alert UI: P4-T10; push: P6-T03.

---

### [x] P4-T08 · Partner offer screen · `M`
**Steps:**
- `GET /api/partner/offers` polled every ~10 s while online and the app is visible (paused when hidden); returns the active offer for this mechanic only (`getOpenOfferForMechanic`, 03 §3a), after expiring their own overdue offer (`advanceOwnOverdueOffers`) so the next mechanic is asked. No WebSockets (ADR-030).
- Full-screen offer modal in the partner app layout (08 "Partner — Offer"): service, area name (not the exact address), distance, slot, fee, `CountdownRing`, Accept / Reject (server action → `respondOffer`; accept opens the job). Sound + vibration (`navigator.vibrate`), respecting the device's silent mode where possible.
- Handle `OFFER_NO_LONGER_AVAILABLE` gracefully, and an offer taken away while it is on screen.
- Tests: unit (distance and countdown helpers), `test:db` (own live offer only, no customer details, overdue → next mechanic), e2e (offer appears, countdown runs out, accept → job detail, reject, taken away).

**Done when:**
- [x] An offer appears within ~10 s on the mechanic's phone (app open); the countdown expires correctly

**Depends on:** P4-T07 · **Refs:** FR-M-07, wireframe "Partner — Offer"

> **Done (2026-12-05):**
> - **Specs:** 08 "Partner — Offer" gained the behaviour (when it polls, what it shows and hides, sound and vibration, the answers, accessibility); the partner home row points to it. 03 §3a (what a mechanic may read of an offer), §4 (`advanceOwnOverdueOffers`), §5 (the offer poll route), §7 footnote; 06 §4 (the offer poll moves dispatch on).
> - **Read** `lib/data/offers.ts` `getOpenOfferForMechanic`: the mechanic's own live offer for a still-pending booking. It returns service, area + city from the address snapshot, distance, date + slot, inspection fee, `remainingMs` / `totalMs` (from the server's clock, so a wrong phone clock doesn't matter) and today's India date. Never the customer's name, phone, street or PIN.
> - **Service** `advanceOwnOverdueOffers` (dispatch.ts): the mechanic's own offers that ran out are expired and their bookings go to the next round. The poll runs it first, so the next mechanic is asked within one poll.
> - **Route** `GET /api/partner/offers` → `{ offer }`: 401 without a session, 403 if not a mechanic, 429 above 20 a minute; `private, no-store`. Accept / Reject: server action `respondOfferAction` → `respondOffer` (accept refreshes the partner screens).
> - **Partner app:**
>   - `components/partner/offer-alert.tsx` sits in the partner app layout (streamed via `partner-offers.tsx`, approved partners only). While online and visible it polls every 10 s, and at once on coming back into view or going online. A new offer opens a full-screen native dialog (`role="alertdialog"`, Escape doesn't dismiss) with service, "Vishnupur, Begusarai · 50 m away", day + slot, "Inspection ₹199 + repair" and the new `CountdownRing` (`components/shared/countdown-ring.tsx`; red in the last 10 s).
>   - Accept → the job detail. Reject → closes at once. Time up → "Time is up" and closes after 3 s. Taken away or `OFFER_NO_LONGER_AVAILABLE` → "This job is no longer available" + OK (closes after 5 s). An offer already answered or closed never comes back from a late poll. Screen readers hear the time left every 15 s and in the last 10 s.
>   - Sound: a two-tone Web Audio chime (no file), unlocked by the first tap (going online), plus `navigator.vibrate` on Android. On iPhone the silent switch mutes it; the web can't read silent mode elsewhere.
>   - Helpers `lib/partner/offer.ts` (distance "850 m" / "2.1 km", seconds left, when to announce) and `lib/partner/job-day.ts` (`jobDay` moved out of the job card so the client can use it). Messages `partner.offer` (en + hi).
> - **Tests:**
>   - Unit `lib/partner/offer.test.ts` (4).
>   - DB `260-partner-offers` (2): the offer view's exact fields and no customer details; others see nothing, customers are refused, a cancelled booking's offer disappears. An overdue offer is hidden at once, and the mechanic's own poll moves it to the next mechanic; safe to repeat.
>   - E2E `partner-offer.spec.ts` (mobile):
>     - the offer appears within ~10 s with the right details and no name / street, the countdown runs, and Accept opens the job (assigned in MySQL);
>     - Reject closes it; withdrawn on screen → "no longer available" → OK;
>     - the countdown runs out (Playwright clock) → "Time is up", then it closes;
>     - the route needs a technician's session.
>   - E2E pins the booking in MySQL and runs the dispatch cron, since there is no map picker before P4-T04.
> - **Checks:** DB suite 243/243; unit 156; related e2e (offer, partner home / job / location, M2 loop) 14 passed; both builds.
> - **Later:** the push for each offer (P6-T03). The full multi-mechanic e2e (reject → next mechanic, the customer sees the assignment) is P4-T11.

---

### [~] P4-T09 · Navigate & static map preview · `S`
**Steps:**
- Job detail: static map image (provider static URL) showing the customer pin, and a **Navigate** button → Google Maps deep link (`05-external-services §4`).
- The customer booking detail shows a static map of their own address.

**Done when:**
- [~] Navigate opens Google Maps with the right destination on Android — the link is checked (unit + e2e); one tap on a real Android phone is left to the owner

**Depends on:** P4-T02, P3-T08 · **Refs:** FR-M-10

> **Code done (2026-12-19), `[~]` until the phone check:**
> - **Specs:** 05 §4 "Navigation" (what was built, when no map is shown), 08 (customer booking detail "Address map"; partner job detail: static map + two-wheeler directions to the coordinates).
> - **Links** `lib/maps/links.ts`: `directionsUrl(pin | address)` → `https://www.google.com/maps/dir/?api=1&destination=…&travelmode=two-wheeler` (the pin's coordinates; the written address only for an address saved without a pin); `staticMapSrc(pin, mode)` → our `/api/maps/static` at 400 × 200, zoom 16, rounded to 5 decimals (one browser cache entry per pin). `mapsEnabled()` in `lib/maps/index.ts`.
> - **Component** `components/map/static-map.tsx` (client, no map library): a fixed 2:1 box (no layout shift); the PNG comes after hydration in the current colour mode (new `useColorMode()` hook, `lib/hooks/use-color-mode.ts`, also used by the header toggle now) and switches with it; `loading="lazy"`; a failed picture leaves "The map couldn't load. The address above is still correct." in the same box. Messages `map.previewAlt` / `map.previewFailed` (en + hi).
> - **Screens:** partner job detail — the map above **Navigate** when the job has a pin (none once the street is hidden, Q19); customer booking detail — under the address in the summary while the booking isn't completed / cancelled. Nothing drawn when maps are off (no server key) or there is no pin. Until P4-T04 only pins set by staff / tests exist.
> - **Tests:** unit `links.test.ts`, `use-color-mode.test.tsx`, `static-map.test.tsx` (server HTML without an image, the mode switch, failure note and retry), `mapsEnabled` in `index.test.ts`; all in the coverage list. E2E `static-map.spec.ts` (customer: no pin → no map; pin → the picture loads, dark mode asks for the dark one; cancelled → gone) and `partner-job.spec.ts` (the exact Navigate URL + the map). With the local key the picture must load; in CI (no key) the map must be absent.
> - **Owner:** on an Android phone, open a pinned job in the partner app and tap **Navigate** once: Google Maps should open at the pin with two-wheeler directions.

---

### [x] P4-T10 · Admin settings & unassigned alerts · `S`
**Steps:**
- `/admin/settings`: edit `app_settings` (offer timeout, dispatch radius, max attempts, score weights, slots, support phone, late-cancel fee) with validation — every registry key, generated from the registry (08, 09 §7.7 v1); `saveSettings` with cross-field rules, per-key concurrency and before/after audit.
- Hostinger cron → `/api/cron/unassigned-alert` (`alertUnassignedBookings`); the admin dashboard highlights those bookings (incl. `dispatch_exhausted`) with the reason and a link, refreshing every 15 s; manual assign still works and withdraws the active offer (done in P4-T07).
- Hostinger cron → `/api/cron/dispatch-future` (daily 8 AM IST, 06 §4 "Future bookings"): unassigned future bookings get another try. Decided: a new cycle (`bookings.dispatch_cycle_at`, migration) — attempts back to 0, and mechanics asked in an earlier cycle may be asked again.
- Tests: `test:db` (saveSettings rules / concurrency / audit, a new timeout on new offers, the alert job, the daily restart), e2e (settings page edit + error + saved; dashboard reason + link).

**Done when:**
- [x] Changing the timeout affects new offers; manual assign withdraws an open offer

**Depends on:** P4-T07 · **Refs:** FR-D-09

> **Done (2026-12-05):**
> - **Specs:** 03 (`bookings.dispatch_cycle_at`; staff-only events `unassigned_alert` and `dispatch_restarted`; services `saveSettings`, `alertUnassignedBookings`, `restartFutureDispatch`; cron `unassigned-alert` every 5 min and `dispatch-future` daily at 02:30 UTC = 8:00 IST). 06 §4 (candidates are mechanics not yet asked in the current cycle; the daily restart). 08 `/admin` ("Needs attention" reasons, 15 s refresh) and `/admin/settings`. 09 §7.7 v1. Guide 07 cron list.
> - **Migration** `0016_dispatch_cycle`: `bookings.dispatch_cycle_at` (nullable).
> - **Settings page** `/admin/settings` (admin only):
>   - One section per registry group (Dispatch, Bookings, Contact, Partners) and one field per key. Each key's kind comes from the registry (`group`, `input`), so a new key appears on its own. Money is entered in rupees, phone numbers are normalised, and the WhatsApp greeting has English and Hindi boxes.
>   - Save sends only the changed keys, each with the value it was loaded with.
>   - `saveSettings` (lib/services/settings.ts): admin only. An unknown key or bad value is refused with the keys, and each such field shows its error. Cross-field rules: the late-cancel fee is at most the cheapest active inspection fee; the distance + rating + acceptance weights are above 0. If someone changed a key after the form loaded → `SETTINGS_CHANGED`, nothing is saved, and the page offers "Reload". All keys in one transaction, one `setting.update` audit row per key with before / after; the `settings` cache tag expires.
> - **Alerts:** `alertUnassignedBookings` (cron `/api/cron/unassigned-alert`, every 5 min). A pending booking waiting more than 10 min, or one dispatch gave up on (all attempts used, no open offer), gets one staff-only `unassigned_alert` event with the reason and minutes waited. Never twice for the same booking. Push / WhatsApp to staff: P6-T03.
> - **Dashboard** "Needs attention" uses the same rule (`lib/bookings/attention.ts`). Each booking says why it waits and links to its page:
>   - "No map pin — assign by hand" and "Nobody accepted — assign by hand" (red);
>   - "Offering to a technician (attempt n of max)" and "No technician free nearby yet (attempt n of max)".
>   - The page refreshes every 15 s while visible (`components/shared/auto-refresh.tsx`).
> - **Daily restart** `restartFutureDispatch` (cron `/api/cron/dispatch-future`, 02:30 UTC). Pending bookings for today or later that dispatch gave up on start a new cycle: attempts back to 0, `dispatch_cycle_at` = now, event `dispatch_restarted`, and round 1 runs at once. Mechanics asked in an earlier cycle may be asked again. Past-dated bookings stay with staff. Safe to run twice.
> - **Done when:** a new timeout reaching new offers is tested in DB 270 (set to 120 s → the next offer lasts 120 s). Manual assign withdrawing the open offer was built and tested in P4-T07 (250 "withdrawals").
> - **Tests:**
>   - Unit `lib/settings/form.test.ts` (5): form values ↔ setting values, changed keys only.
>   - DB `270-settings-alerts` (5): saveSettings refusals and cross-field rules; concurrency + audit; the new timeout on the next offer; the alert job (reason, minutes, once); the daily restart (new cycle asks mechanic A again, past-dated untouched, idempotent).
>   - E2E `admin-settings.spec.ts` (desktop, 2): a bad value is marked, a good one saved and still there after reload, a change made meanwhile caught with Reload; the dashboard reason + link + staff timeline entry, and both cron routes refuse requests without the secret.
> - **Owner:** run `pnpm db:migrate` on staging / prod (0013–0016). Add Hostinger cron jobs `unassigned-alert` (every 5 min) and `dispatch-future` (daily 02:30 UTC), with the same `CRON_SECRET` header as the others.

---

### [x] P4-T11 · E2E: auto-dispatch · `S`
**Done when:**
- [x] Playwright: booking → the offer appears for the nearest mechanic context → accept → the customer sees the assignment; plus the reject → next mechanic path

**Depends on:** P4-T08 · **Refs:** guides/06

> **Done (2026-12-05):**
> - **Spec:** guide 06 §2 lists auto-dispatch as e2e critical flow 9.
> - **E2E** `tests/e2e/auto-dispatch.spec.ts` (mobile, 2 tests). Three phones: a customer and two AC technicians, online with their phone location 1 km and 3 km from the customer. Each test uses its own random spot in a region no other test uses.
>   - Nearest first: the booking made in the wizard starts dispatch by itself. Only the nearer technician gets an offer, and their phone shows it ("1 km away") on its next poll; the other phone shows nothing. Accept → the job page. The customer's page, without a reload, turns *Assigned* with the technician's name, the Call button and the start code. MySQL: booking assigned to them, their offer accepted, none for the other.
>   - Reject → next: the nearer one rejects; the farther one's phone shows the offer ("3 km away") and they accept. The customer sees them assigned. Offers in MySQL: nearer rejected, farther accepted. The one who said no is not asked again.
> - **Pin:** there is no map picker before P4-T04, so the customer's saved address gets its pin in MySQL before booking. Everything after that is the real flow: `createBooking` → round 1, the partner offer poll, `respondOffer` → the next round, the customer's status poll.
> - **Checks:** lint and typecheck; the spec passed 3 runs in a row locally. Only a test and a guide changed, so no rebuild was needed.
