# Phase 4 — Maps, Address Pin, Nearby Search & Auto-Dispatch

**Goal:** customers pin their exact home on a map. Bookings outside service areas are blocked. The system **automatically offers** each booking to the nearest suitable mechanics, and mechanics navigate with one tap.
**Estimate:** 8–10 days
**Specs:** FR-C-03, 04, 09 · FR-M-07, 10 · FR-D-08, 09 · `06-module-booking.md §4` · ADR-006, ADR-030 (geo, cron) · `05-external-services.md §4`

---

### [ ] P4-T01 · Spike: Ola Maps quality baseline · `S`
**Goal:** Ola Maps is decided (ADR-006). Know its weak spots in our towns before building on it.
**Steps:**
- Take 15 real addresses/landmarks in Begusarai and Patna (mohallas, wards, landmarks like temples and schools).
- Test Ola autocomplete hits, reverse-geocode quality, and the map detail of small lanes.
- Record the results in a new "Ola quality baseline" section in `05-external-services.md §4`, plus UX mitigations (e.g. "Can't find it? Drag the pin and type a landmark").
- Plan a `maps_lookup_failed` analytics event to measure the Google switch triggers in ADR-006.
- Tooling: `pnpm maps:baseline` (`web/scripts/maps-baseline.mjs` + `maps-baseline-places.json`) runs the 15 places against Ola and writes a report to fill in.

**Done when:**
- [ ] Baseline results and mitigations are documented

**Depends on:** P0-T11 (API keys) · **Refs:** ADR-006

> **Progress (2026-12-05) — blocked on the Ola key (P0-T11):**
> - **Done:** the "Ola quality baseline" section in 05 §4 — method, the 15 places, the results table to fill in, what the results decide, eight UX mitigations, and the analytics plan (`maps_lookup_failed` + new `address_pin_set`, the 15% trigger formula; ADR-006 and P4-T03 updated). The REST basics from Ola's guides (endpoints, `api_key`, `X-Request-Id`, domain whitelisting) and the two-key setup (`OLA_MAPS_API_KEY` added to `.env.example` and guides/01).
> - **Tooling:** `pnpm maps:baseline` (`web/scripts/maps-baseline.mjs`, places in `maps-baseline-places.json`). It was tried with faked Ola answers: errors, non-JSON answers, results in the wrong city, no results, and the key stripped from the saved files.
> - **To finish:** the owner adds `OLA_MAPS_API_KEY` to `web/.env.local`; run `pnpm maps:baseline`; someone who knows the towns fills in the Verdicts and checks lane detail; copy the numbers into the results table and pick the outcome under "What the results decide".

---

### [ ] P4-T02 · Maps provider layer · `M`
**Steps:**
- `lib/maps/provider.ts` interface: `autocomplete(q, near)`, `geocode(text)`, `reverseGeocode(lat,lng)`, `directions(from,to)`, `staticMapUrl(points)`, `styleUrl()`.
- Ola implementation (`lib/maps/ola.ts`).
- Server route handlers `/api/maps/*` proxy geocode/autocomplete/directions (hides usage patterns, adds caching, rate-limits per user). Tiles use the referrer-restricted public key.
- Cache: reverse-geocode results by rounded coordinate (5 decimals) for 30 days; autocomplete 1 day.

**Done when:**
- [ ] Unit tests with a mocked fetch; switching provider needs changes in one file only

**Depends on:** P4-T01 · **Refs:** 02-architecture §3 rule 7

---

### [ ] P4-T03 · MapView & LocationPicker components · `M`
**Steps:**
- `components/map/MapView.tsx`: MapLibre + provider style, loaded with `next/dynamic` (`ssr:false`), fixed-height container (no CLS), attribution.
- `LocationPicker`: centre pin (the map moves under a fixed pin), "Use my current location" (Geolocation API, permission UX), reverse geocode → suggested area/city/pincode, search box with debounced autocomplete (300 ms).
- Verify the map chunk is **not** in the first-load JS of other routes.
- Track `maps_lookup_failed` `{surface, outcome, city, query_length}` for each failed search and the new `address_pin_set` `{method, outcome, city}` when the pin is saved — **never the query text** (it may contain an address). Add `address_pin_set` to the event allow-list and `query_length` to the allowed prop keys (`lib/analytics/events.ts`, 03 §`analytics_events`). Definitions and the trigger formula: 05-external-services §4 "Ola quality baseline". Build the UX mitigations listed there.

**Done when:**
- [ ] Picker works on a low-end phone; the map chunk loads only on this screen (checked in build output/analyzer)

**Depends on:** P4-T02 · **Refs:** guides/04 rule 5, FR-C-03, FR-C-04

---

### [ ] P4-T04 · Address form with pin + migration of old addresses · `S`
**Steps:**
- The address form gets the LocationPicker as its first step; `lat`/`lng` become required for new addresses.
- Existing addresses without a location: the booking step 2 prompts "Set exact location on map" before continuing.
- `createBooking` now copies `lat`/`lng` and rejects addresses without them.

**Done when:**
- [ ] No new booking can be created without coordinates

**Depends on:** P4-T03 · **Refs:** FR-C-03

---

### [ ] P4-T05 · Service areas & serviceability · `M`
**Steps:**
- `isServiceable(lat, lng)` in `lib/data/areas.ts` (bounding-box prefilter + haversine distance in SQL against active `service_areas` centre/radius), used in `createBooking` (`AREA_NOT_SERVICEABLE`) and in the UI before step 3.
- "Notify me when you launch here" button → `leads` row with `type = 'area_interest'` (city + coarse location; table from AC-T23, which replaces the separate `area_interest` table).
- `service_pincodes` table + "Do we serve my area?" pincode check widget on home/service pages (FR-A-12); admin pincode list with CSV import under Cities & areas.
- `/admin/areas`: list + map editor (centre pin + radius circle), active toggle.

**Done when:**
- [ ] A booking just outside the radius is refused with a friendly message; interest is recorded; `test:db` for `isServiceable` (inside, on the edge, outside)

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

### [ ] P4-T07 · Dispatch engine · `M`
**Steps:**
- Migration `booking_offers` (+ partial unique index for one active offer per booking).
- `lib/services/dispatch.ts`: `findNearbyMechanics` (bounding-box + haversine in SQL, filters + score per 06-module-booking §4, including the in-house bonus while `dispatch_prefer_in_house` is on — ADR-028, setting added in P3-T15), `dispatchNextOffer`, `respondOffer` (`SELECT … FOR UPDATE`, expiry check).
- `createBooking` calls dispatch after its transaction commits. Offer expiry is enforced **lazily** (every read/respond checks `expires_at`; the mechanic's offer poll and the admin views advance expired offers) plus a Hostinger cron → `/api/cron/expire-offers` at the minimum interval allowed (P0-T13). After max attempts → admin alert event.
- `test:db`: ordering (an in-house technician beats an equal partner while the setting is on, not when it's off), exclusions (busy, offline, no skill, already offered), concurrent accept (two parallel calls), expiry.

**Done when:**
- [ ] With 3 seeded online mechanics, a new booking is offered to the nearest one; rejecting moves it to the next; accepting assigns it

**Depends on:** P4-T06, P3-T07 · **Refs:** 06-module-booking §4

---

### [ ] P4-T08 · Partner offer screen · `M`
**Steps:**
- `GET /api/partner/offers` polled every ~10 s while online and the app is visible (paused when hidden); returns the active offer for this mechanic only. No WebSockets (ADR-030).
- Full-screen offer modal: service, area name (not the exact address), distance, slot, fee, `CountdownRing`, Accept / Reject. Sound + vibration (`navigator.vibrate`), respecting the device's silent mode where possible.
- Handle `OFFER_NO_LONGER_AVAILABLE` gracefully.

**Done when:**
- [ ] An offer appears within ~10 s on the mechanic's phone (app open); the countdown expires correctly

**Depends on:** P4-T07 · **Refs:** FR-M-07, wireframe "Partner — Offer"

---

### [ ] P4-T09 · Navigate & static map preview · `S`
**Steps:**
- Job detail: static map image (provider static URL) showing the customer pin, and a **Navigate** button → Google Maps deep link (`05-external-services §4`).
- The customer booking detail shows a static map of their own address.

**Done when:**
- [ ] Navigate opens Google Maps with the right destination on Android

**Depends on:** P4-T02, P3-T08 · **Refs:** FR-M-10

---

### [ ] P4-T10 · Admin settings & unassigned alerts · `S`
**Steps:**
- `/admin/settings`: edit `app_settings` (offer timeout, dispatch radius, max attempts, score weights, slots, support phone, late-cancel fee) with validation.
- Hostinger cron → `/api/cron/unassigned-alert`; the admin dashboard highlights those bookings; manual assign still works and withdraws the active offer.

**Done when:**
- [ ] Changing the timeout affects new offers; manual assign withdraws an open offer

**Depends on:** P4-T07 · **Refs:** FR-D-09

---

### [ ] P4-T11 · E2E: auto-dispatch · `S`
**Done when:**
- [ ] Playwright: booking → the offer appears for the nearest mechanic context → accept → the customer sees the assignment; plus the reject → next mechanic path

**Depends on:** P4-T08 · **Refs:** guides/06
