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

**Done when:**
- [ ] Baseline results and mitigations are documented

**Depends on:** P0-T11 (API keys) · **Refs:** ADR-006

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
- Track `maps_lookup_failed` (autocomplete with no usable result, or the user gave up searching and dragged the pin) with `{city, query_length}` — **never the query text** (it may contain an address). This feeds the ADR-006 switch-to-Google triggers.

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

### [ ] P4-T06 · Mechanic last-known location · `S`
**Steps:**
- Migration `mechanic_locations` (`lat`/`lng` `DECIMAL(9,6)`, index on `(lat, lng)`); route `POST /api/partner/location` → service `updateMechanicLocation` (ignores calls < 30 s apart; approved + online only).
- Partner app: while **online and the app is open**, send a position every 60 s (low accuracy is fine). Stop when offline.
- Hostinger cron → `/api/cron/stale-online-mechanics` (`CRON_SECRET` header; no update for 20 min → offline + push "You were set offline").

**Done when:**
- [ ] The admin can see the last-known positions in the DB; the stale job works

**Depends on:** P3-T06 · **Refs:** 07-module-live-tracking §1, 03-data-model §7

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
