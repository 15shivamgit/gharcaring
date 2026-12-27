# 05 — External Services (data sources & vendors)

Researched on **2026-12-02**. Prices and limits change often. **Re-check the linked official page before you sign up or launch.** Where sources disagreed, both values are noted.

---

## Summary

| Need | Service | Used from | Dev cost | Launch cost (approx.) |
|---|---|---|---|---|
| Hosting: app + database + files + cron | **Hostinger Business** web hosting (Node.js app + MySQL, ADR-030) | Phase 0 | Local: MySQL 8.4 in Docker (₹0) | **≈ ₹250–600 / month equivalent**, prepaid at the intro price; renewal is higher (confirm on hostinger.in) |
| Auth (phone OTP, sessions) | Better Auth (open-source library, runs in our app) | Phase 1 | Free | Free |
| OTP SMS | MSG91 (called from Better Auth `sendOTP`) | Phase 1 | Fixed dev test OTP (₹0) | Per-SMS price, from the MSG91 dashboard |
| Maps, geocoding, autocomplete, directions | Ola Maps (primary), Google Maps (fallback) | Phase 4 | Free tier | Free tier likely enough for the pilot |
| Map rendering | MapLibre GL JS (open source) | Phase 4 | Free | Free |
| Turn-by-turn for mechanics | Google Maps app deep link | Phase 4 | Free | Free |
| Push notifications | Web Push (VAPID, `web-push` lib) | Phase 6 | Free | Free |
| Payments | Razorpay | Phase 7 (**before the pilot** — ADR-010) | Test mode free | % per transaction (get a quote) |
| Error monitoring | Sentry | Phase 0 | Free developer tier | Free / Team plan as needed |
| Real-user performance | Next.js `useReportWebVitals` → first-party events (sampled) | Phase 0 | Free | Free |
| Page-view analytics | First-party events table (`analytics_events`, ADR-018) | Phase 0 | Free | Free |
| Sign-in code on WhatsApp | MSG91 WhatsApp template (§3.2) | P8-T16 | Off locally (test OTP) | Per message (Meta authentication price) |
| Sign-in code by e-mail | Resend HTTPS API (§11) | P8-T16 | Test OTP locally | Free up to 3 000 e-mails / month |
| Sign in with Google | Google OAuth client (§12) | P8-T16 | — | Free |
| Status SMS (customers push can't reach) | MSG91 transactional templates (DLT), §3.1 | Phase 6 | Off locally (no key) | Per SMS — the admin dashboard counts them per month |
| Domain | Any registrar (`.in` / `.com`) | Phase 0 | — | ~₹800–1,500 / year |
| *Later:* managed backend | Supabase (only when an ADR-030 trigger is hit) | — | — | **Pro ~$25 / month** (≈ ₹2,100) — ₹0 during the pilot |

**Rough monthly running cost at pilot:** Hostinger Business (≈ ₹250–600 / month equivalent, paid upfront) + SMS (≈ ₹200–1,000) ≈ **₹450–1,600 / month**, plus the domain (~₹800–1,500 / year). Maps should stay within free tiers at pilot scale. Details and totals: `11-cost-estimate.md`.

---

## 1. Hostinger Business — hosting, database, files, cron (ADR-030)

- **What we use:** one **Business ("Unlimited")** web hosting plan:
  - the Next.js app as a **Node.js app**, deployed from GitHub;
  - **MySQL** databases on the same plan (production + staging);
  - the disk for private uploads (outside `public/` and the app directory);
  - **cron jobs** calling `/api/cron/<job>` with a secret header.
- **Plan choice:** only Business and Cloud plans run Node.js apps. **Single/Premium can't run Next.js.** Business is enough for the pilot; Cloud is the next step up.
- **Price:** ≈ ₹250–600 / month equivalent at the intro price when prepaid for 12–48 months (≈ ₹6,000–12,000 upfront); renewal is higher. **Confirm on hostinger.in** before buying.
- **Limits that shape the design** (plan v6, 22 Sep 2026; full table in `02-architecture.md §9`):
  - 2 CPU cores, 3 GB RAM, 120 processes/threads shared by all sites (one Next.js app ≈ 10–11), 60 entry processes, 50 GB disk, 600k inodes.
  - Every request is stopped after **120 s**.
  - **No inbound WebSockets**, no always-running workers, no own ports, no Docker/Redis → live tracking uses HTTP polling (`07-module-live-tracking.md`), scheduled work uses cron.
  - MySQL only: 3 GB per database, 75 connections per user, 120 s max query time.
- **Known since 2026-12-27** (ADR-030): the database is MariaDB, cron runs every minute at best, backups are daily (7 days) or weekly (7 weeks). **To confirm on our plan in P0-T13** (PARKING-LOT Q17): the MariaDB version (`SELECT VERSION()`), which backups we get, an India data centre.
- **Local development:** MySQL 8.4 in Docker (`docker compose up -d`). SQL stays portable between MySQL 8 and MariaDB 10.11+ until the server version is confirmed.

## 2. Supabase — later, when the business grows

- **Not used in the pilot (₹0).** ADR-030 lists the triggers for moving: many simultaneous live trackings, 503s from the process limit, the database nearing 3 GB, a need for instant realtime, more than one developer.
- **Then:** Supabase **Pro ~$25 / month** (≈ ₹2,100), Mumbai region. Postgres + Realtime replace MySQL + polling; the move is contained in `lib/db`, `lib/data`, `lib/services` (`02-architecture.md §10`). The Free plan pauses inactive projects, so it is not for production.
- **Docs:** [Pricing](https://supabase.com/pricing) · [Realtime limits](https://supabase.com/docs/guides/realtime/limits)

## 3. MSG91 — OTP SMS (India)

- **Why MSG91?** India-focused, supports DLT templates, cheaper than global providers (Twilio, Vonage) for Indian numbers.
- **How it works (ADR-030):** the Better Auth phone-number plugin generates the OTP and calls our `sendOTP({ phoneNumber, code })` function on the server → `lib/sms/msg91.ts` calls the MSG91 API with our **DLT-approved template** → SMS is delivered. OTP rate limits (per phone, per IP) are stored in MySQL.
- **India DLT (TRAI) is mandatory:**
  1. Register the business entity on a DLT portal (e.g. Jio, Airtel, Vi, BSNL).
  2. Register a **Sender ID / header** (e.g. `GHRCRE`).
  3. Register the **OTP template** (category: OTP / service implicit), e.g. `{#var#} is your GharCare login OTP. Valid for 10 minutes. Do not share it with anyone. - GharCare @gharcare.in #{#var#}` — the last line `@<domain> #<code>` lets Android Chrome fill the code in by itself (WebOTP, P1-T03); use the real domain.
  4. Link the DLT entity ID + template ID in MSG91, and add the template in MSG91 with the variable named **`otp`** (both `{#var#}` are the same code).
  5. Put the key and the MSG91 template id on the server (hPanel env): `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`. Nothing else changes: the code is ready (P1-T02).

  ⏱️ This can take days to weeks — **start in Phase 0**.
- **Code (P1-T02, `lib/sms/index.ts` `sendOtpSms`):** Flow API (`POST https://control.msg91.com/api/v5/flow`, header `authkey`, `{ template_id, short_url: "0", recipients: [{ mobiles: "91XXXXXXXXXX", otp }] }`), 10 s timeout, after the per-number limit (5 / hour, 10 / day, P8-T05). Not set up, or MSG91 refuses → 503 and the sign-in screen says "We couldn't send the OTP"; the server log says why (`not set`, `http_401_error`, `timeout` …) without the number or the code.
- **Development:** a fixed test OTP, so no SMS is sent.
- **WhatsApp OTP:** since P8-T16 the sign-in screen can send the same code on WhatsApp instead (§3.2).
- **Docs:**
  - [Better Auth phone-number plugin](https://www.better-auth.com/docs/plugins/phone-number)
  - [MSG91 docs](https://docs.msg91.com/)

### 3.2 WhatsApp OTP (P8-T16, ADR-038)

- **What:** the **WhatsApp OTP** button sends the same sign-in code (same Better Auth record, same per-number and per-IP limits) as a WhatsApp authentication template instead of an SMS. Resend sends it on WhatsApp again.
- **Code (`lib/sms/whatsapp.ts`):** MSG91 "Send WhatsApp Template" — `POST https://control.msg91.com/api/v5/whatsapp/whatsapp-outbound-message/bulk/`, header `authkey`, body `{ integrated_number, content_type: "template", payload: { messaging_product: "whatsapp", type: "template", template: { name, language: { code, policy: "deterministic" }, to_and_components: [{ to: ["91XXXXXXXXXX"], components: { body_1: { type: "text", value: <code> } } }] } } }`. Authentication templates usually have a **Copy code** button that also takes the code: with `MSG91_WHATSAPP_OTP_BUTTON=on` the request adds `button_1: { subtype: "url", type: "text", value: <code> }` (MSG91's documentation doesn't show this part — confirm with one test send). 10 s timeout; any failure → 503 "We couldn't send the OTP"; the log says why without the number or code. The browser asks for WhatsApp with the header `x-otp-channel: whatsapp`; anything else is SMS.
- **Owner setup:** in MSG91 → WhatsApp: connect a WhatsApp Business number, create an **Authentication** template (e.g. `gharcare_login_otp`, English, "{{1}} is your verification code." + Copy code button), wait for Meta's approval. Then on the server: `MSG91_WHATSAPP_NUMBER` (the connected number, digits with 91), `MSG91_WHATSAPP_OTP_TEMPLATE` (template name), `MSG91_WHATSAPP_OTP_LANGUAGE` (default `en`), `MSG91_WHATSAPP_OTP_BUTTON=on` if the template has the button. Without them the button is hidden (shown in test-OTP mode, where nothing is sent).
- **Cost:** MSG91 / Meta authentication-message price per message (dashboard).

### 3.1 Status SMS (P6-T10, FR-C-26, ADR-032)

- **Who gets one:** the booking's customer, **instead of** the push (never both), when push can't reach them:
  - the booking came by phone, WhatsApp or at the counter (`source ≠ app`), **or**
  - they have no push subscription on the customer app.

  This is decided when the event is written (`notifyBookingEvent`). The notification row still goes in, so the in-app list is complete, but with `push_status = skipped`. It only applies while the setting `sms_status_updates_enabled` is on and the template is set up on the server. Otherwise the push goes as before, so a missing template never leaves the customer with nothing.
- **Templates** (owner registers them on DLT as **transactional** and adds them in MSG91, with these variable names):

  | Template (`MSG91_TEMPLATE_…`) | Sent for | Variables | Suggested English text |
  |---|---|---|---|
  | `BOOKING_CONFIRMED` | `booking_created` | `code`, `date` ("8 Dec"), `slot` ("12-3 PM"), `link` | `GharCare: Booking {#var#} confirmed for {#var#}, {#var#}. Track: {#url#}` |
  | `TECHNICIAN_ASSIGNED` | `booking_assigned` (also reassigned) | `code`, `name`, `phone` (10 digits), `otp` | `GharCare: {#var#} ({#var#}) will service booking {#var#}. Share start code {#var#} only when the technician arrives.` |
  | `ON_THE_WAY` | `journey_started` | `code`, `name` | `GharCare: {#var#} is on the way for booking {#var#}.` |
  | `JOB_COMPLETED` | `job_completed` | `code`, `amount` ("1,250") | `GharCare: Booking {#var#} done. Amount: Rs. {#var#}. Thank you!` |
  | `REVISIT_APPROVED` | `revisit_approved` (P8-T13) | `code`, `date`, `slot` | `GharCare: Free re-visit {#var#} approved for {#var#}, {#var#}. We will send the technician's details.` |
  | `PARTNER_WELCOME` | staff submit an assisted partner application (first time, P3-T14) | `link` | `Welcome to GharCare Partner. Log in with this number: {#url#}` |

  - **The start code goes in the assignment SMS.** That is one SMS, not two, and it arrives before the visit (06 §11). It has no separate template.
  - **No SMS for:**
    - the estimate (staff call and approve on the customer's behalf, 06 §11);
    - "arrived" (the technician is at the door);
    - reminders;
    - cancellations (staff cancel on a call; a customer who cancels knows).

  - **Hindi (optional):** `MSG91_TEMPLATE_<KEY>_HI`, used for customers whose language is Hindi. Without it they get the English one.
  - **Variable values:**
    - Always plain ASCII ("Rs.", "-" instead of "₹" and "–"), so an English SMS stays one 160-character credit. A Hindi template is Unicode: 70 characters per credit.
    - DLT allows 30 characters per `{#var#}`. Names are cut to fit, and a name with no Latin letters becomes "Technician".
    - `link` is the track page with the code filled in (`/track?code=…`, P6-T11), so it needs a `{#url#}` on a whitelisted domain.
- **API (`lib/sms/msg91.ts`):**
  - `POST https://control.msg91.com/api/v5/flow` with header `authkey`.
  - Body: `{ template_id, short_url: "0", recipients: [{ mobiles: "91XXXXXXXXXX", <variables> }] }`.
  - Success is a 2xx with `type: "success"`. Its `message` is MSG91's request id, kept as `provider_ref`.
  - Timeout 10 s. The variables are never logged.
  - Check the body against the sample in the MSG91 dashboard once the account exists.
- **Env (server only, read at request time):**
  - `MSG91_AUTH_KEY` (shared with the login OTP).
  - `MSG91_TEMPLATE_<KEY>`, plus optional `…_HI`: MSG91's template ids.
  - No key means SMS is off; no id means that template is off.
- **Outbox and retry (`lib/services/sms.ts`):**
  - A `sms_messages` row goes in inside the event's transaction, and the SMS goes after commit.
  - The cron `send-pending-push` also retries:
    - rows still `pending` after 1 min, and `failed` ones whose last try was 2+ min ago;
    - fewer than 3 tries, at most 12 h old.
  - When a row is tried, it is skipped if:
    - "on the way" is older than 30 min;
    - the booking was cancelled meanwhile;
    - SMS or the template is off.
  - Each sent SMS also writes the staff-only booking event `sms_sent` (payload `template`, `smsId`). Neither the text nor the code is ever stored.
- **Staff:**
  - **Send SMS again** on the booking page (09 §6.1).
  - **Status SMS on/off** and the **price of one SMS** in Settings → SMS.
  - **SMS sent per month** with the estimated cost on the dashboard (09 §4).
- **Cost:** about 4 SMS per phone booking (confirmed, assigned + code, on the way, done) ≈ ₹1 at ~₹0.25 each. MSG91's bill is exact.

### 3.3 WhatsApp booking updates (P9-T05, P9-E2)

- **Who gets one:** the booking's customer, for the same five updates as the status SMS (`booking_confirmed`, `technician_assigned`, `on_the_way`, `job_completed`, `revisit_approved`; not `partner_welcome`), when all of these hold:
  - they ticked **"Also send my booking updates on WhatsApp"** (`profiles.whatsapp_opt_in_at` set, guides/05 §5.2);
  - the setting `whatsapp_status_updates_enabled` is on (default **off**; Settings → SMS & WhatsApp);
  - the WhatsApp number and that update's template are set up on the server.
- **Order (the epic's "WhatsApp → push → SMS"):**
  - The in-app notification and the push go exactly as before. The box says "Also", so WhatsApp never replaces the push.
  - WhatsApp **replaces the status SMS**: a customer who would get the SMS (§3.1) gets the WhatsApp message instead, never both.
  - **SMS is the fallback.** If MSG91 refuses the WhatsApp message or doesn't answer, the SMS goes at once (when the customer would have got it). The same happens if the template was removed before sending. The WhatsApp row stays `failed` and is not tried again. A customer who gets push gets no fallback SMS; their failed WhatsApp is retried like an SMS (3 tries).
  - "Sent" means MSG91 took it. Delivery reports (read, or not on WhatsApp) are not tracked yet.
- **Templates** (owner creates them in MSG91 → WhatsApp as **Utility** templates, waits for Meta's approval, adds a Hindi translation if wanted). The body variables go in this order:

  | Template (`MSG91_WHATSAPP_TEMPLATE_…`) | Body variables `{{1}}…` | Suggested English text |
  |---|---|---|
  | `BOOKING_CONFIRMED` | code, date ("8 Dec"), slot ("12–3 PM"), link | `Your GharCare booking {{1}} is confirmed for {{2}}, {{3}}. Track it here: {{4}}` |
  | `TECHNICIAN_ASSIGNED` | name, phone (10 digits), code, start code | `{{1}} ({{2}}) will service your GharCare booking {{3}}. Share the start code {{4}} only when the technician arrives.` |
  | `ON_THE_WAY` | name, code | `{{1}} is on the way for your GharCare booking {{2}}.` |
  | `JOB_COMPLETED` | code, amount ("₹1,250") | `Your GharCare booking {{1}} is done. Amount: {{2}}. Thank you!` |
  | `REVISIT_APPROVED` | code, date, slot | `Your free GharCare re-visit {{1}} is approved for {{2}}, {{3}}. We will send the technician's details.` |

  Unlike DLT SMS, values may be Unicode (a name in Hindi stays as it is, "₹", "–"). A value has no line breaks and is cut to 60 characters.
- **Env (server only, read at request time):**
  - `MSG91_AUTH_KEY` and `MSG91_WHATSAPP_NUMBER` (shared with the WhatsApp OTP, §3.2).
  - `MSG91_WHATSAPP_TEMPLATE_<KEY>`: the template's name. `MSG91_WHATSAPP_LANGUAGE` is its language code (default `en`).
  - Optional `MSG91_WHATSAPP_TEMPLATE_<KEY>_HI`: the template name with a Hindi (`hi`) translation, for customers who use the app in Hindi. It is often the same name. Without it they get the English one.
  - No number means WhatsApp updates are off; no template name means that update is off.
- **API (`lib/sms/whatsapp-updates.ts`):** the same "Send WhatsApp Template" request as the OTP (§3.2). The components are `body_1…body_n` (`{ type: "text", value }`). Success is a 2xx with `status: "success"` and no `hasError`. `request_id`, if present, is kept as `provider_ref`. Timeout 10 s; the values are never logged. Confirm the body with one test send.
- **Outbox (`lib/services/sms.ts`):**
  - The same `sms_messages` table with `channel = whatsapp` and `fallback_sms` (whether the SMS goes if WhatsApp fails).
  - It uses the same claim, retry cron, too-late and cancelled rules as the SMS.
  - Each sent one writes the staff-only booking event `whatsapp_sent` (payload `template`, `smsId`).
  - Staff **Send SMS again** stays SMS only.
- **Staff:**
  - The **WhatsApp updates on/off** switch and the **price of one WhatsApp message** (`whatsapp_price_paise`, default 15 = ₹0.15, a draft; check MSG91's utility rate) are in Settings → SMS & WhatsApp.
  - The dashboard's monthly table gets a WhatsApp column (09 §4).
  - SMS health and the SMS report count `channel = sms` only.
- **Partners (P9-T06):**
  - **Who:** the technician the notification is for, when they ticked **"Also send my job updates on WhatsApp"** (`whatsapp_opt_in_at`), the setting `whatsapp_partner_updates_enabled` is on (default **off**), and the template is set up.
  - **What:** it goes in addition to the push, and never replaces or falls back to anything. Partners get no status SMS.
  - **Not sent for:** job offers (they expire in seconds and stay push only, with the loud alert), reminders, estimates, payments or scrap.
  - **Templates** (Utility, same env pattern, `_HI` recommended because many partners use Hindi):

    | Template (`MSG91_WHATSAPP_TEMPLATE_…`) | Sent for | Body variables | Suggested English text |
    |---|---|---|---|
    | `PARTNER_JOB_ASSIGNED` | `job_assigned` (staff assigned or reassigned the job to them) | code, service, date, slot, area, link | `New GharCare job {{1}}: {{2}} on {{3}}, {{4}} in {{5}}. Open it: {{6}}` |
    | `PARTNER_JOB_RESCHEDULED` | `job_rescheduled` | code, date, slot, link | `GharCare job {{1}} has moved to {{2}}, {{3}}. Details: {{4}}` |
    | `PARTNER_JOB_CANCELLED` | `job_cancelled`, `job_removed` | code, date, slot | `GharCare job {{1}} on {{2}}, {{3}} is no longer yours (cancelled or given to another technician). Please don't go.` |

  - **Values:**
    - `service` is in the technician's app language.
    - `area` is the booking's area, or its city when there is none.
    - `link` is their job page (`/{locale}/partner/jobs/{id}`).
  - **Checked again when sending:** an "assigned" or "rescheduled" message is skipped if the booking was cancelled or is no longer theirs (`not_theirs`). "Cancelled" always goes. Each is skipped after 12 h.

## 4. Maps — Ola Maps (primary) + Google Maps (fallback)

### Ola Maps
- **What we use:** vector map tiles (rendered with MapLibre GL JS), Autocomplete, Geocoding / Reverse geocoding, Directions / Distance Matrix (for ETA, used sparingly).
- **Free tier — sources conflict:**
  - The **official rate card** (marked effective 1 Sep 2026) lists **100,000 free calls per API per month**, then tiered per-request pricing. Examples: Geocoding ₹0.099 per request; Dynamic Maps ₹0.141 per load, at Tier 2.
  - Older Ola announcements (2024) and third-party sites say 5 M free calls per API per month.
  - **Plan using the official 100K figure.** That is plenty for the pilot.
- **ONDC offer:** startups on ONDC were offered free access for multiple years. Check eligibility.
- **Integration:** the Web SDK (`olamaps-web-sdk`) is built on MapLibre, or use `maplibre-gl` directly with the Ola style URL (`https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json?api_key=…`). Verify the exact style name in the docs.
- **Docs:** [Pricing details](https://maps.olakrutrim.com/pricing/details) · [Vector map tiles](https://maps.olakrutrim.com/krutrim/docs/map-tiles/2D-tiles/vector-map-tiles) · [Web SDK setup](https://maps.olakrutrim.com/krutrim/docs/sdks/web-sdk/setup) · [Authentication](https://maps.olakrutrim.com/docs/auth) · [Autocomplete](https://maps.olakrutrim.com/krutrim/docs/places-apis/autocomplete-api) · [Geocoding](https://maps.olakrutrim.com/krutrim/docs/geocoding/geocoding-api) · [Reverse geocoding](https://maps.olakrutrim.com/krutrim/docs/geocoding/reverse-geocoding-api)
- **REST basics (from the guides, checked 2026-12-05):** `GET https://api.olamaps.io/places/v1/autocomplete?input=…&location=<lat>,<lng>`, `GET …/places/v1/geocode?address=…[&language=hi]`, `GET …/places/v1/reverse-geocode?latlng=<lat>,<lng>`. Auth is `api_key=<key>` in the query (or an OAuth client-credentials token from `POST https://api.olamaps.io/auth/v1/token` as `Authorization: Bearer …`). The samples send an `X-Request-Id` header. The guides don't document the response JSON; the full reference (`/krutrim/apidocs`) is a JS app, so P4-T01's raw answers are the reference for P4-T02. Credentials are made in Krutrim Cloud → Ola Maps → Maps Credentials, and **domains must be whitelisted** for them.
- **Two keys:** `NEXT_PUBLIC_OLA_MAPS_API_KEY` (browser: map tiles only, restricted to our domains) and `OLA_MAPS_API_KEY` (server only: geocoding, autocomplete and directions behind `/api/maps/*` from P4-T02, and `pnpm maps:baseline`). If Ola can't issue a key usable without a browser referrer, use the OAuth token on the server instead — P4-T01 finds out. **Checked 2026-12-06:** a Maps Credentials key with whitelisted domains answers `403 "Domain  is not allowed."` to a server call (no `Origin`), and works when the request comes from a whitelisted origin (`http://localhost:3000` → 200). So the browser key is fine as is. The server needs the OAuth client-credentials token, or a second key without a domain list if Ola allows one. Decide in P4-T02; `pnpm maps:baseline` needs the same server credential. A Krutrim Cloud key from Administration → API keys (models/SDK) is not a Maps key (401).

### Ola quality baseline (P4-T01)
**Status:** run on **2026-12-18** (P4-T01 done). Verdicts below are provisional, judged from the names and distances in the answers; the owner may correct any row from local knowledge.

**Method**
1. Put `OLA_MAPS_API_KEY` in `web/.env.local`, then run `pnpm maps:baseline` in `web/` (`scripts/maps-baseline.mjs`). For each place in `scripts/maps-baseline-places.json` it calls Autocomplete (biased to the city centre), Geocode, and Reverse geocode of the best point. It writes `baseline.md` (one row per place, with a Google Maps link to the point) and the raw JSON to the OS temp folder, never the repo. The key is stripped from everything it saves. About 45 calls, inside the free tier.
2. A person who knows the town marks each row's **Verdict**: ✅ right place · ⚠️ right area, > 300 m off · ❌ wrong or missing. Anything more than 15 km from the city centre already counts as not found.
3. **Lane detail, by eye:** at zoom 16–18 around Vishnupur and Kali Asthan (Begusarai) and Rajendra Nagar (Patna), do the small lanes (galis) show and have names? Use the Krutrim Cloud map playground or the first MapView build (P4-T03).
4. Note the median latency, and whether Hindi-script queries work.

**Places** (public places only, 15): Begusarai — Begusarai Junction (station), Kali Asthan (temple), Sadar Hospital, GD College, Kachahari Chowk, Vishnupur (mohalla), "Ward 12 Vishnupur" (ward), "काली स्थान बेगूसराय" (Hindi), "begusaray pokharia" (misspelt). Patna — Gandhi Maidan, Mahavir Mandir, PMCH (abbreviation), Kankarbagh (mohalla), "Rajendra Nagar Road No 5" (lane), "बोरिंग रोड पटना" (Hindi). The owner may swap in places they know better.

**Results (2026-12-18)** — 15 places, 45 calls, all answered within 0.5 s:

| Measure | Begusarai | Patna |
|---|---|---|
| Autocomplete found within 15 km | 8 / 9 | 6 / 6 |
| Autocomplete right place in the top 3 (✅ / ⚠️ / ❌) | 4 / 3 / 2 | 4 / 2 / 0 |
| Geocode (text → point) right place | 3 / 9 (station → Marwar Junction, Rajasthan; Kali Asthan → 92 km away) | 3 / 6 |
| Reverse geocode names the mohalla (`neighborhood` / `sublocality`) and PIN | yes (Vishnupur, Ulao, Chitragupta Nagar; 8511xx) | yes (Kankarbagh, Rajendra Nagar; 8000xx) |
| Hindi-script query | autocomplete ❌ (results 40–160 km away), geocode HTTP 500 | autocomplete ✅ (Boring Road), geocode HTTP 500 |
| Lanes at zoom 17 (Ola static map) | drawn, densely, but **unnamed**; many shops / banks / schools as POIs | drawn **and named** (Road No. 1, 2, 7…), building outlines |
| Median latency | autocomplete 258 ms · geocode 173 ms · reverse 158 ms | (same run) |

Per place (autocomplete): ✅ Begusarai Junction, Sadar Hospital, Vishnupur, "begusaray pokharia" (misspelt), Gandhi Maidan, Mahavir Mandir, Rajendra Nagar Road No 5, "बोरिंग रोड पटना" · ⚠️ Kali Asthan (several Kali temples; the 8 km one ranked first), GD College (the road, not the college), Kachahari Chowk (the road), PMCH (an unrelated clinic ranked first; PMCH second), Kankarbagh (a hospital in Kankarbagh, not the mohalla) · ❌ "Ward 12 Vishnupur" (Ward 12 of Ulao, 4 km off), "काली स्थान बेगूसराय".

**Outcome: build as planned (Ola for everything).** Landmarks are found; mohallas come back as nearby places; wards and Begusarai Hindi queries fail — the second case under "What the results decide": the pin carries the job and search only gets the customer near it. No new ADR.

**What this changes for P4-T02 / P4-T03:**
- **No forward Geocode on what the customer types**: it returned other states for plain landmark names and HTTP 500 for every Devanagari query. Search = Autocomplete only. Each prediction carries `geometry.location`, so no Place Details call is needed (one call per search).
- **Drop suggestions farther than 15 km from the chosen city** (Autocomplete is only biased by `location`, not limited): e.g. "Begusarai Railway Station … Ajhour" 12 km and "Sadar Hospital, Hasanpur Bagar" 14 km came back next to the right ones; ordering by distance puts the right one first.
- **Reverse geocode: read `address_components`**, not `formatted_address`: the first result is the nearest POI ("Mega Shop, Vishnupur…"). Suggest `neighborhood` → `sublocality` → `locality` as the area and `postal_code` as the PIN.
- **Two keys**: the server key (`OLA_MAPS_API_KEY`, for `/api/maps/*`, static maps and this script) must have **no domain restriction** — a domain-restricted key answers 403 "Domain is not allowed" to server calls. The browser key (`NEXT_PUBLIC_OLA_MAPS_API_KEY`) stays restricted to our domains (+ `localhost` for development).
- **Static maps** (booking summary, job card) work with the server key at `GET /tiles/v1/styles/default-light-standard/static/{lng},{lat},{zoom}/{w}x{h}.png`; serve them through our own route so the key never reaches the browser.

**What the results decide**
- Autocomplete ✅ for ≥ 10 of 15, and landmarks reliably found → build as planned (Ola for everything).
- Landmarks fine but mohallas/wards/lanes poor → as planned: the pin carries the job, so search is only a way to get near the right spot (see the mitigations).
- Fewer than 8 of 15, or Begusarai mostly ❌ → mixed provider from the start (Ola tiles, Google Places Autocomplete via `lib/maps/provider.ts`; ADR-006 allows this). Record it as a new ADR.

**UX mitigations (build these whatever the results)** — the house is found by the **pin and the landmark**, not by geocoding:
1. The picker opens on the city with **"Use my current location"** first. Most customers book from home, so GPS is the most accurate route. Search comes second.
2. When search finds nothing useful: "Can't find it? Move the map so the pin is on your house" under the search box, and the pin stays draggable all the time.
3. The **Landmark** field ("near Durga Mandir") stays prominent on the address form, with an example in the placeholder. Technicians use it together with a call to the customer.
4. Autocomplete is biased to the chosen city (`location` = city centre), starts at 3 characters, 300 ms debounce, and accepts Hindi script.
5. Reverse geocode only **suggests** locality and pincode. It never overwrites what the customer typed (house, ward, landmark).
6. The booking summary and the technician's job card show the pin on a small static map, so a wrong pin is noticed before the visit.
7. Technicians navigate to the **coordinates** (Google Maps deep link), never to the geocoded text, so a bad geocode can't send them wrong.
8. If Ola is down (errors or timeouts), the picker still saves a GPS or typed address. The booking is flagged "location not confirmed", and support confirms it by phone. **Built in P4-T04:** a GPS fix is a pin as usual; with no map and no pin the address saves as `addresses.location_unconfirmed`, its bookings get the `location_unconfirmed` flag (shown on the admin booking) and are never auto-dispatched (no pin). Staff (assisted booking) may book without a pin the same way.
9. A Hindi-script search that finds nothing in the city adds "Try the name in English letters (e.g. Kali Asthan)" to the "Can't find it?" hint (baseline: Hindi worked in Patna, not in Begusarai).

**Measuring the ADR-006 switch triggers (analytics plan, built in P4-T03)** — first-party events, allow-listed, no address text (ADR-018):
- `maps_lookup_failed` `{ surface: "address_picker", outcome: "no_results" | "error", city, query_length }` — one per failed search string (after the debounce): no usable suggestion within 15 km of the city, or the provider failed. `query_length` is a number, never the text. New allowed prop key: `query_length`.
- `address_pin_set` (new event) `{ method: "search" | "drag" | "gps", outcome: "found" | "not_found" | "no_search", city }` — once when the customer saves the pin. `found`: they picked a suggestion; `not_found`: they typed a search but didn't pick one; `no_search`: they never searched.
- **Trigger 1 (ADR-006):** per city and week, with at least 30 pins: `not_found` ÷ (`found` + `not_found`) > **15%** → plan the Google switch (P9-E10). `maps_lookup_failed` with `error` > 2% of searches → check Ola's availability (trigger 3). Shown in the Phase 8 funnel report.

### Maps provider layer (P4-T02)
Screens never call Ola. Everything goes through `web/lib/maps/` (02-architecture §3 rule 7):
- **`provider.ts`** — the interface every vendor implements, and the shared types:
  - `autocomplete(query, near)` → suggestions `{ id, title, subtitle, lat, lng }` (Ola: `GET /places/v1/autocomplete?input&location`; each prediction carries its point, so no Place Details call).
  - `reverseGeocode(point)` → `{ area, locality, district, pincode }` from the first result's `address_components` (`neighborhood` → `sublocality` → `locality` for the area; the POI name and `formatted_address` are ignored), or null when nothing is there.
  - `directions(from, to)` → `{ distanceM, durationS, path, steps }` (Ola: `POST /routing/v1/directions?origin&destination&mode=bike` — technicians ride two-wheelers; `overview_polyline` decoded at precision 5; `steps` = each leg step's `maneuver` and `start_location`, e.g. `depart`, `turn-right`, `turn-slight-left`, `arrive` — checked against a live answer 2026-12-19), or null when there is no route.
  - `staticMap({ center, zoom, width, height, mode })` → PNG bytes with a pin at the centre (Ola: `GET /tiles/v1/styles/default-{light|dark}-standard/static/{lng},{lat},{zoom}/{w}x{h}.png?marker=`).
  - `styleUrl(mode)` → the vector style for MapLibre (`/tiles/vector/v1/styles/default-{light|dark}-standard/style.json`); the browser adds the public key (P4-T03).
  - No `geocode(text)`: the baseline showed forward geocoding of typed text is unreliable.
  - Every call answers `{ ok: true, value } | { ok: false, error }` (`timeout`, `network`, `http_<status>`, `bad_answer`) and never throws. 8 s timeout, an `X-Request-Id` per call, `cache: "no-store"`. The key is never logged or returned; nothing the customer typed or where they are is logged.
- **`ola.ts`** — the Ola implementation (`createOlaProvider(key, { fetchImpl })`).
- **`index.ts`** — `getMapsProvider()`: the Ola provider when `OLA_MAPS_API_KEY` is set (read per request), else null (maps off: the routes answer 503 and screens fall back to typed addresses). **Switching vendor = this file** (plus the new implementation).
- **`cached.ts`** — server caches (`"use cache"`): autocomplete per (city, normalised query) for **1 day**; reverse geocode per point rounded to **5 decimals** (~1 m) for **30 days** (profiles `mapsSearch`, `mapsPlaces` in `next.config.ts`). A failed answer is kept only for a minute (`cacheLife("seconds")`), so a short Ola outage doesn't stick.
- **`geo.ts`** (pure) — polyline decoding, rounding, the city filter: suggestions farther than **15 km** from the chosen city's centre are dropped, the rest sorted by distance, at most 5.

**Routes** (`app/api/maps/*`, GET, signed-in users only — `getActiveSession`; 401 otherwise; answers `Cache-Control: private`):

| Route | Input | Answer | Limits |
|---|---|---|---|
| `/api/maps/autocomplete` | `city` (a key from `lib/catalog/cities.ts`), `q` (3–80 characters after trimming) | `{ suggestions: [{ id, title, subtitle, lat, lng, distanceM }] }` | 60 / min per user, 120 / min per IP |
| `/api/maps/reverse` | `lat`, `lng` (inside India's box: 6–37 °N, 68–98 °E) | `{ place: { area, locality, district, pincode } \| null }` | 30 / min per user |
| `/api/maps/static` | `lat`, `lng`, `zoom` 12–18, `w` / `h` 80–640 px, `mode` light / dark | PNG, `private, max-age=86400` | 60 / min per user |

Bad input → 400; over a limit → 429; maps off or Ola failed → 503 `{ error: "MAPS_UNAVAILABLE" }` (the picker then shows "Search isn't working right now — move the pin or type your address", mitigation 8).

**Directions has no public route:** the server asks for a route for a booking (07-module-live-tracking §4: ≤ 6 calls per booking, counted by the server in `booking_routes`, P5-T04), so `provider.directions` is called from server code only. The booking's route is read through `GET /api/bookings/[id]/route` (07 §5).

### Google Maps Platform (fallback / comparison)
- Since **1 Mar 2025**, the old $200 credit was replaced by **free monthly caps per SKU**.
- **India pricing (for India-billed accounts):** most **Essentials** SKUs get **70,000 free requests / month**, Map Tiles get 700,000, Pro SKUs get 35,000, and Enterprise SKUs get 7,000. Global accounts get 10K / 100K / 5K / 1K.
- Google has the best POI and address coverage. It is the fallback if Ola data quality is poor in our towns.
- **Docs:** [Pricing categories](https://developers.google.com/maps/billing-and-pricing/pricing-categories) · [March 2025 changes](https://developers.google.com/maps/billing-and-pricing/march-2025)

### Navigation (mechanic)
- Use a deep link: `https://www.google.com/maps/dir/?api=1&destination={lat},{lng}&travelmode=two-wheeler`. If two-wheeler mode isn't supported, use `driving`.
- This opens the Google Maps app. It's free and needs no API key.
- Built in P4-T09: `directionsUrl()` in `lib/maps/links.ts` (the pin's coordinates; the written address only for an address saved without a pin). The job detail and the customer's booking show the pin on a static map (`components/map/static-map.tsx` → `/api/maps/static`, 400 × 200 at zoom 16, light / dark with the colour mode, lazy-loaded, fixed 2:1 box so nothing moves). Not shown when maps are off (`mapsEnabled()`), the address has no pin, or the technician's street is hidden (Q19).

### Map library choice
| Library | Size (gzip, approx.) | Notes |
|---|---|---|
| Leaflet | ~40–42 KB | Raster tiles only, lightest, works without WebGL |
| **MapLibre GL JS** | ~200–210 KB (v4); **v6.21: ~300 KB + a ~150 KB worker** (measured 2026-12-19) | Vector tiles, smooth rotation/zoom, required by Ola vector tiles |

→ We use **MapLibre**, but **only load it on map screens** (`next/dynamic`, `ssr:false`). Non-map pages pay nothing. Screens that just show "where" use a **static map image** (Ola Static Maps) instead of the full library.

**How it is wired (P4-T03):**
- `maplibre-gl` ~6.21 (owner approved 2026-12-19). `components/map/map-view.tsx` is the only file that imports it; `components/map/location-picker.tsx` loads it with `next/dynamic` (`ssr: false`) when the picker is on screen.
- **Worker:** MapLibre 6 starts its worker from a URL. `scripts/maplibre-worker.mjs` (run by `predev` / `prebuild`) copies it to `public/maplibre/worker-<version>.js` (git-ignored) and the map points there (`setWorkerUrl`), so it comes from our origin: CSP `worker-src 'self'`, no `blob:` workers.
- **CSP:** `connect-src` gains `https://api.olamaps.io` — style, sprite, fonts, tile JSON and tiles all come from there; `transformRequest` adds the browser key (`NEXT_PUBLIC_OLA_MAPS_API_KEY`, domain-restricted) to those URLs only (`lib/maps/style.ts`).
- **Offline precache:** the service worker skips files over 400 KB (`maximumFileSizeToCacheInBytes`), so installing the app never downloads the map library or its worker.
- No browser key, no WebGL, or the style fails to load → the picker shows "The map isn't available right now…" and still takes GPS or a typed address (mitigation 8).

**Location picker (P4-T03)** — on the address form (first section; optional until P4-T04 makes it required):
- Order on screen: title + help, **Use my current location** (high accuracy, 15 s; denied → "Location is blocked…", failed → "Couldn't get your location…", accuracy > 100 m → "approximate (about N m) — check the pin"), the search box (our six cities only; "Other" city → no search), the map (fixed 256 px box, centre pin that the map moves under; no rotate / tilt; bounded to India), and a status line ("No pin yet…", "Pin set near Vishnupur, Begusarai, 851101.").
- Opens on the saved pin (zoom 17) or on the chosen city's centre (zoom 13); changing the city before a pin moves the map there. Before the customer moves the map, searches or uses GPS there is **no pin** (the city centre is never saved as a pin).
- Search: combobox (arrows + Enter, tap), 3+ characters, 300 ms after the last key, up to 5 suggestions from `/api/maps/autocomplete`; picking one moves the map there at zoom 17 (the customer then fine-tunes). No results → "Can't find it? Move the map so the pin is on your house." (+ "Try the name in English letters…" for a Hindi-script query); 503 / offline → "Search isn't working right now…".
- 700 ms after the pin rests, `/api/maps/reverse` names the place under the status line and fills the form's **Area** and **PIN** only when they are empty (mitigation 5).
- The pin goes into the form as hidden `lat` / `lng` (6 decimals). No pin sent → an edited address keeps its saved pin; otherwise the form refuses to save (P4-T04), unless the map wasn't available — then the picker sends `pinUnavailable=1` and the address is saved as `location_unconfirmed`.
- Events: `maps_lookup_failed` once per failed search string; `address_pin_set` once per form, on submit with a pin set there (`method` = the last way it was moved: `gps`, `search` or `drag`).

## 5. Web Push

- **Android:** Chrome and installed PWAs support push. Note: web pages opened **inside other apps' in-app browsers** (Android WebView) can't subscribe, so prompt users to open the site in Chrome.
- **iOS:** push works on **iOS/iPadOS 16.4+** only when the web app is **added to the Home Screen**, and permission must be requested after a **user tap** (e.g. a "Turn on notifications" button). iOS 18.4+ supports **Declarative Web Push**, which is backward compatible. We keep a service worker for Chrome/Android.
- **Implementation (P6-T02):**
  - **Keys:** `pnpm push:keys` prints a VAPID pair (node:crypto). Env: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (secret), `VAPID_SUBJECT` (`mailto:support@<domain>`).
    - All three are read at request time; the public key reaches the page from the server, so changing keys needs no rebuild.
    - Missing, malformed or not a pair → push is off: no card, no profile section, nothing sent.
    - One pair per environment. A new pair means every phone turns notifications on again (old subscriptions are tied to the old key).
  - **Sending:** `lib/push` (server-only, no library) on node:crypto, checked byte for byte against the RFC 8291 example.
    - Encryption: RFC 8291 `aes128gcm`, one record, body ≤ 4096 bytes.
    - VAPID: RFC 8292, an ES256 JWT for the push service's origin, valid 12 h.
    - Headers: `TTL`, `Urgency` (`high` for new job offers), `Topic`.
    - POST only to an endpoint on a known push service, redirects not followed, 10 s timeout.
    - Answers: 201 = sent; 404 / 410 = the subscription is gone (delete its row); anything else = try again later (P6-T03 cron).
  - **Message format:** Declarative Web Push: `{"web_push": 8030, "notification": {title, body, navigate, lang, tag}}`.
    - Safari 18.4+ shows it itself. Every other browser passes it to our service worker (`app/sw.ts` → `lib/push/sw-handlers.ts`), which shows it with the customer or partner icon (partner for `/…/partner` pages).
    - A tap focuses the app on that page, or opens it. Only the URL's path is used, always on our own site.
    - An unreadable message still shows a plain "GharCare" notification, because browsers require one.
  - **Subscribing:**
    - The "Turn on notifications" card (customer: home and booking detail while a booking is open; partner: home) or the profile switch.
    - `Notification.requestPermission()` runs only from that tap, then `pushManager.subscribe()`. The result is saved to `push_subscriptions` with `app` (customer / partner) and the user agent.
    - iPhone/iPad outside the Home Screen app → the Add-to-Home-Screen hint. An Android app's built-in browser (WebView, Facebook, Instagram…) → "Open in Chrome" (an `intent://` link).
    - Blocked → the profile says how to allow it; the cards stay quiet.
    - "Not now" hides the card for 7 days.
  - **Whose phone:** the browser remembers which user turned notifications on.
    - Another account on the same phone sees "off" until they turn it on themselves; that moves the subscription to them.
    - While on, the app re-saves the subscription once per visit (new keys or a changed endpoint reach the server).
    - Sign-out deletes this phone's subscription.
  - **Test notification:** profile → "Send a test notification". It goes to this phone only, at most once per 30 s, in the user's language, and opens their profile (admins: the dashboard). A 404/410 answer deletes the row and turns the switch off.
- **Booking notifications (P6-T03):** who gets what is in 06 §13.
  - **Outbox:** the row is inserted in the event's transaction (`push_status = pending`).
    - `withTxRetry` runs the commit hooks (`afterCommit`, `lib/db/retry.ts`) once the transaction has committed. The hook hands the rows to Next's `after()`, so the push goes after the response and a tap never waits for a push service.
    - Outside a request (cron, scripts, tests) it is sent inline. A transaction without the hook still leaves `pending` rows for the cron.
  - **Sending** (`sendNotificationPushes`, `lib/services/notify.ts`):
    - Each row is claimed first (`push_attempts` + 1, `push_tried_at`), so the inline send and the cron never make the same try twice.
    - It goes to every subscription of the recipient (≤ 10), in their language.
    - `sent` if at least one phone accepted it; 404/410 deletes that subscription. No subscription left → `skipped`; every phone failed → `failed`. No VAPID keys → `skipped`.
  - **Per type** (`lib/notifications/catalog.ts`):
    - Urgency `high` for offers, on the way, arrived and the admin alerts.
    - TTL: the offer's own seconds for offers; 1 h for on the way, arrived, the admin alerts, set offline and the slot reminders (P6-T05); 12 h for the rest. A retry sends only the time left.
    - `Topic` = the booking, so a phone that was offline gets only the latest message about it.
    - The notification `tag` = the booking too: a newer one replaces the older on screen and still alerts (`renotify`).
  - **Retry:** Hostinger cron `/api/cron/send-pending-push`, every 5 min (03 §7).
    - It takes rows that are `pending` or `failed`, 1 min – 12 h old, with fewer than 5 tries and no try in the last 2 min.
    - 200 per run; it stops after 60 s. Rows past their TTL → `skipped`.
- **Docs:**
  - [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps)
  - [WebKit: Web Push for Web Apps on iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
  - [WebKit: Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/)

## 6. Razorpay — payments (Phase 7)

- **What we use:** Orders API + Checkout (UPI, cards, netbanking, wallets), webhooks (`payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`), Refunds.
- **Later:** **Route** to split payments to mechanics' linked accounts, or **RazorpayX Payouts** (UPI payouts to the mechanic's VPA) for weekly settlements.
  - Fees and taxes must be deducted before Route transfers are created.
  - Linked-account settlement follows its own schedule.
- **Pricing:** standard MDR applies per transaction. Route/marketplace pricing is custom — **get a written quote**.
- **KYC:** business PAN, bank account, business proof, website with policies (privacy, terms, refund, contact). **Start in Phase 0** (owner task P0-T11), because online payment is required at the pilot.
- **Docs:** [Route](https://razorpay.com/docs/payments/route/) · [Route product page](https://razorpay.com/route/)

### 6.1 How P7-T01 builds the provider layer
- **No SDK:** we call Razorpay's REST API with `fetch` (no new package), like MSG91 and Web Push. Server only (`server-only`); keys never reach the browser except the public **key id** that Checkout needs.
- **Settings** (read at request time, `lib/payments/config.ts`):
  - `RAZORPAY_KEY_ID` (`rzp_test_…` or `rzp_live_…`) + `RAZORPAY_KEY_SECRET` → online payments on. Missing or malformed → off (the app offers cash / UPI only).
  - `RAZORPAY_WEBHOOK_SECRET` → webhooks can be verified (P7-T03). Missing → every webhook is refused.
  - **Live keys only on the production app:** a `rzp_live_` key needs `NODE_ENV=production` **and** `RAZORPAY_LIVE=on` (set only in the production app's hPanel settings); otherwise payments are off. `NODE_ENV` alone isn't enough, because `pnpm start` on a laptop (and the e2e server) runs as production and reads `.env.local`. Laptops and staging use test keys.
- **Interface** (`lib/payments/provider.ts`, `getPaymentsProvider()` → provider or `null` when off):
  - `createOrder({ bookingId, amountPaise, notes })` → `{ orderId, amountPaise, currency: "INR" }`. The caller (P7-T02's service) passes the amount it read from the database; the provider never takes an amount from the client. `receipt` = the booking id. The amount must be whole paise, ₹1 – ₹5,00,000. Razorpay's answer is checked: an `order_` id, the same amount, INR.
  - `verifyPayment({ orderId, paymentId, signature })` → true/false. Signature = HMAC-SHA256 (hex) of `order_id|payment_id` with the key secret.
  - `verifyWebhook(rawBody, signature)` → true/false. Signature = HMAC-SHA256 (hex) of the **raw** request body with the webhook secret (never a re-serialised JSON).
  - `refund({ paymentId, amountPaise, notes })` → `{ refundId, amountPaise, status: "pending" | "processed" | "failed" }` (normal speed).
  - Comparisons are constant-time. API calls time out after 15 s, never throw (they answer `{ ok: false, error }` with a short code such as `timeout`, `network`, `http_400`, `bad_response`) and never log keys or customer details.
- **Tests:** signature checks use Razorpay's own published vectors (razorpay-node `test/utils/razorpay-utils.spec.js`: payment `order_IEIaMR65cu6nz3|pay_IH4NVgf4Dreq1l`, webhook `{"a":1,"b":2,"c":{"d":3}}`; razorpay-python `fake_order_id|fake_payment_id`). API calls are tested with a fake `fetch`.

### 6.2 How P7-T02 takes a payment (Pay online)
- **When:** a `completed` booking that is still unpaid: the technician chose "Customer pays online" when completing (06 §2), or the customer rejected the estimate and owes the inspection fee. Cash / UPI to the technician stays available until it's paid (`recordPayment`). Prepayment at estimate approval: not offered (business default "no").
- **Start** (`startOnlinePayment`, `lib/services/online-payments.ts`): the server reads `total_due_paise` from the database; the browser sends only the booking id. It reuses this booking's newest `created` Razorpay row when the amount is the same and it is less than 12 h old (a second tap or a retry opens the same order, so taps can't make a pile of orders); otherwise it creates a Razorpay order (outside the transaction: no row lock held during the API call), then locks the booking, checks again that it is still completed, unpaid and owes the same amount, and inserts the `payments` row (`created`, `razorpay`, paid to `company`, `razorpay_order_id`). It answers what Checkout needs: the public key id, the order id, the amount, the booking code and the customer's name and phone to prefill.
- **Checkout:** loaded only after the tap (`https://checkout.razorpay.com/v1/checkout.js`, injected once, then reused). No Razorpay code in the page bundle before that. The service worker never caches anything from `razorpay.com` (NetworkOnly), so Checkout is always Razorpay's current script. A closed popup changes nothing; a failed payment shows "didn't go through" (Razorpay returns any money taken for a failed payment by itself).
- **Confirm** (`confirmOnlinePayment`): Checkout gives `razorpay_order_id`, `razorpay_payment_id` and `razorpay_signature`. The server checks the signature with the key secret (§6.1). The order must be one of **this booking's** `payments` rows. Then, in one transaction with the booking locked, the row becomes `captured` with the payment id and `captured_at`, the booking becomes `paid`, an event `payment_recorded` (actor customer) is written and the technician gets `payment_received`. The webhook (P7-T03) later confirms the same row; a second confirm with the same payment id changes nothing.
  - **Tampering:** the amount is never taken from the browser. A changed amount, order id, payment id or signature fails the signature check (`PAYMENT_INVALID`), and the booking stays unpaid.
  - **Paid twice** (the technician recorded cash while the customer was paying online): the online payment is still saved as `captured` (the money was taken), the booking gets the flag `double_payment` and a staff-only `flagged` event, so staff refund one (P7-T08). The same flag (`payment_mismatch`) marks an online amount that no longer equals the total due.
- **Razorpay account setting:** payments must be **captured automatically** (Dashboard → Account & Settings → Payment capture → Automatic). A signed Checkout result then means the money is taken.
- **E2E without Razorpay:** the e2e server gets test keys made for the tests and `RAZORPAY_API_URL=http://127.0.0.1:3299/v1`, a small fake Razorpay (`tests/e2e/fake-razorpay.mjs`) that creates orders. `RAZORPAY_API_URL` is accepted only with a `rzp_test_` key and only for `http://127.0.0.1` / `http://localhost`, so production always talks to Razorpay. The test serves its own `checkout.js` that signs the result with the test secret; a tampered result is refused. `fake-checkout.ts` holds that Checkout for every payment spec; `online-payment.spec.ts` (P7-T09) posts Razorpay's signed `payment.captured` to the real webhook route, with and without Checkout's confirm first, and follows it to the invoice. A real test-mode UPI and card payment, with webhooks, needs staging with `rzp_test_` keys and is checked by hand (guides/06 §5 "Online payment in Razorpay test mode").

### 6.3 How P7-T03 handles webhooks
- **Route:** `POST /api/webhooks/razorpay` (outside the locale proxy, no session). In the Razorpay dashboard: Webhooks → URL `https://<domain>/api/webhooks/razorpay`, a secret (→ `RAZORPAY_WEBHOOK_SECRET`), events `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed`.
- **Checks, in order:** payments on and a webhook secret set (else `503`, Razorpay retries); body ≤ 64 KB (`413`); `X-Razorpay-Signature` = HMAC of the **raw** body (§6.1, else `400`); JSON with an `event` (else `400`). The event id is the `X-Razorpay-Event-Id` header (the same on Razorpay's retries); without it, the SHA-256 of the body.
- **Idempotent:** each event is handled in one transaction that also inserts its `webhook_events` row (unique event id). A repeat finds the row and answers `200 {duplicate: true}` with no change. A crash rolls both back, so Razorpay's retry (it retries any non-2xx for 24 h) does the work again. A refund is also applied once per refund id (`rfnd_…`), even under another event id.
- **`payment.captured`** — the `payments` row is found by `order_id` (an order we made, P7-T02). The amount must be the row's amount in INR; otherwise nothing changes (outcome `ignored`, note `amount_mismatch`).
  - Row `created` or `failed` (a later try in the same Checkout succeeded): becomes `captured` (payment id, `captured_at`). The booking is handled as in P7-T02 confirm: unpaid with the same total → `paid` + `payment_recorded` (actor `system`; the technician gets `payment_received`); already paid another way → `double_payment` flag; other total → `payment_mismatch` flag.
  - Row already `captured` with this payment id (Checkout confirmed it first): nothing to do (`ignored`, note `already_captured`).
  - Captured with a different payment id (a second payment on the same order): a new `captured` row records that money too, and the booking is flagged `double_payment` (note `other_payment`).
  - The payment id is already on another row: `ignored` (`payment_id_used`).
- **`payment.failed`** — a `created` row becomes `failed` (the next tap makes a new order; a later success on the same order still settles it, from the webhook or Checkout). Each failed try gives the booking a staff-only `payment_failed` event with Razorpay's error code and reason. The booking stays unpaid, and Cash / UPI or another try remain open.
- **`refund.processed`** — the row is found by `payment_id`. `payments.refunded_paise` += the refund (never past the amount); fully refunded → row `refunded`. The booking's status follows the money it still holds (captured minus refunded, over all its rows):
  - still ≥ the total due (e.g. one of two payments refunded) → stays `paid`;
  - nothing left → `refunded`;
  - otherwise → `partially_refunded`;
  - an unpaid booking stays `unpaid`.
  - The booking gets a `refunded` event (refund id, amount). The refund itself is started by staff in P7-T08 (§6.4), which also changes how the row is found.
- **Anything else** (other event types, an order or payment we don't know): `200`, outcome `ignored` with a note, so Razorpay stops retrying.
- **Stored:** `payments.raw` keeps only `{ event, id, status, method, amount, currency, order_id, error_code, error_reason }`: never the email, phone, VPA or card details in Razorpay's payload. Logs carry the event id, the booking code and the outcome, never the body.
- **Logged failures:** a bad signature or body is logged with no content (`console.warn`); `payment.failed` and `ignored` events stay in `webhook_events` (note); a processing error is logged and answered `500`.

### 6.4 How P7-T08 refunds (ADR-035)
- **Who and where:** staff with `payment.refund` (finance, super admin) in the booking's city, on the admin booking page's **Payments** card (09 §6.1). Only a `captured` **Razorpay** payment can be refunded in the app; cash and UPI paid to the technician or to GharCare's UPI ID are given back outside the app (a ledger adjustment, AC-T15, if the technician's share changes).
- **`startRefund(paymentId, { amountPaise, reason })`** (`lib/services/refunds.ts`):
  1. One transaction, booking and payment locked: the checks (03 §4), then a `refunds` row `requested` for the amount and audit `payment.refund`. What can still be refunded = amount − refunded − refunds `requested` / `pending`, so two staff refunding at once can't give back more than was paid.
  2. `provider.refund({ paymentId: razorpay_payment_id, amountPaise, notes: { gc_refund: <row id>, booking_code } })`, normal speed, outside any lock.
  3. Second transaction: Razorpay's `rfnd_…` id is saved and the row becomes `pending` (staff-only event `refund_started`: amount, reason), or is applied at once when Razorpay already says `processed`. Refused (`http_4xx`, `bad_response`) or Razorpay says `failed` → row `failed` (the amount can be refunded again), staff-only event `refund_failed`, `PAYMENT_PROVIDER_ERROR`. `timeout` / `network`: the same, but `REFUND_UNSURE`: the screen says to check Razorpay's dashboard before trying again (the refund may have gone through; its webhook then still applies it).
- **Applying a refund** (`applyRefund`, shared by the service and the webhook, booking locked): `payments.refunded_paise` += the amount (never past the payment); fully refunded → row `refunded`; refund row `processed` + `processed_at`; booking status from the money it still holds (§6.3); a `double_payment` flag is removed once the money kept is no more than the total due; event `refunded` (refund id, amount) → the customer gets `refund_processed` "Refund of ₹X processed — it reaches your account in 5–7 working days" (06 §13).
- **Webhooks:**
  - `refund.processed`: the refund row is found by `rfnd_…` id, else by its `gc_refund` note (the API answer was lost); already `processed` → `ignored` (`already_refunded`). None found (a refund made in Razorpay's dashboard) → a new row (no staff, no reason), then applied.
  - `refund.failed`: the row → `failed` with Razorpay's reason, staff-only `refund_failed`; nothing else changes. Unknown refund → `ignored`.
  - Dashboard: subscribe to `refund.failed` too (guides/07).
- **Not changed by a refund:** the invoice (credit notes later, 09 §6.5) and the partner ledger (03 §`mechanic_ledger`: staff add an adjustment when the technician's share should change).
- **Customer:** the receipt keeps showing (paid / partially refunded / refunded) with "Refunded ₹X" and "Refund of ₹X on its way" for a pending one. Never the staff's reason.
- **E2E without Razorpay:** the fake Razorpay (`tests/e2e/fake-razorpay.mjs`) answers `POST /v1/payments/{id}/refund` with a `pending` refund; the test then posts a signed `refund.processed` webhook, as Razorpay would.

## 7. Sentry & real-user Web Vitals

- **Sentry (as built, P8-T08 — no SDK, owner's choice: no new package, no client JS):** server errors from `instrumentation.ts` `onRequestError`, browser errors (uncaught, unhandled rejections, the error boundary) beaconed to our own `POST /api/client-errors` (same-origin, ≤ 8 KB, 20/min per IP). Both become Sentry events in `lib/monitoring/sentry.ts` and go to Sentry's envelope endpoint with `fetch` (DSN from `SENTRY_DSN`; nothing is sent without it). Before sending, `lib/monitoring/scrub.ts` masks phone numbers, e-mails, coordinates, 6-digit numbers (OTPs, PIN codes) and long tokens, drops values under personal keys, and cuts query strings. At most 20 events a minute per process, the same error once per 5 min. Next's redirect / notFound are not errors. No source maps (browser stacks show built file names) and no tracing; `SENTRY_ENVIRONMENT` (default `production`) and `APP_VERSION` (release) tag events. CSP unchanged (the browser only talks to our origin). Alert rules are set in Sentry (guides/09).
- **Web Vitals:** Next.js `useReportWebVitals` sends LCP/INP/CLS per route as sampled first-party events (`analytics_events`).

## 8. Native wrapper for the partner app (Phase 9)

- **Why:** a PWA **cannot reliably track location in the background or with the screen off**. Browsers pause `watchPosition`; Android O+ doesn't deliver it in the background; iOS doesn't run websites in the background.
- **Options:**
  - **Capacitor** + a background geolocation plugin: `@capacitor-community/background-geolocation`, or [Capawesome background-geolocation](https://capawesome.io/docs/sdks/capacitor/background-geolocation/), which has a native queue + HTTP upload.
  - Transistorsoft's plugin is the most robust option, but it is commercial.
- **Docs:** [capacitor-community/background-geolocation](https://github.com/capacitor-community/background-geolocation)

## 9. Legal / compliance sources

- **DPDP Rules 2025** were notified on **13 Nov 2025**, with a phased rollout:
  - Board rules took effect immediately.
  - Consent-manager rules take effect at ~12 months (13 Nov 2026).
  - Most data-fiduciary obligations (notice, consent, rights, security, breach reporting) take effect at **~18 months (13 May 2027)**. Timelines may be accelerated.
  - Since our public launch is close to that date, **we build compliant from day 1**.
- **Sources:**
  - [PIB / MeitY document](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf)
  - [YourStory summary](https://yourstory.com/2025/11/digital-personal-data-protection-dpdp-rules-2025-rollout-over-18-months)
- This is not legal advice. Have a lawyer review the privacy policy, terms and partner agreement.

## 10. Other references used

- [Core Web Vitals thresholds — web.dev](https://web.dev/articles/defining-core-web-vitals-thresholds): LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 at p75.
- [Serwist for Next.js (Turbopack)](https://serwist.pages.dev/docs/next/turbo): `@serwist/turbopack`. Fallback: `@serwist/next` with `next build --webpack`.
- [Next.js 16 release](https://nextjs.org/blog/next-16): Turbopack is the default for dev and build.
- [shadcn/ui + Tailwind v4](https://ui.shadcn.com/docs/tailwind-v4).
- Industry pattern (home-services apps): a **start-job OTP** is entered by the professional to start the job. If the professional is far from the booked address, the customer must approve.

## 11. Resend — sign-in codes by e-mail (P8-T16, ADR-038)

- **Why Resend:** chosen by the owner (2026-12-21): an HTTPS API (no SMTP library), free up to 3 000 e-mails / month and 100 / day, good deliverability once the domain is verified.
- **Code (`lib/email/resend.ts`, `lib/email/otp.ts`):** `POST https://api.resend.com/emails`, headers `Authorization: Bearer <RESEND_API_KEY>` and `Idempotency-Key` (one per code), body `{ from, to: [email], subject, text, html }`; success answers `{ id }`. 10 s timeout; any failure → 503 "We couldn't send the code"; the log has the status only (no address, no code). Better Auth's `emailOTP` plugin makes the code (6 digits, 10 min, 5 tries, stored hashed) after the per-address limit (5 / hour, 10 / day).
- **The e-mail:** subject "Your GharCare sign-in code", the code large, "valid for 10 minutes, don't share it", and "If you didn't ask for it, ignore this e-mail." English and Hindi, in the language of the screen.
- **Owner setup:** create a Resend account → **Domains** → add `gharcare.in` (or a subdomain like `mail.gharcare.in`) → add the DNS records it shows (SPF, DKIM) in the domain's DNS → wait for "Verified" → **API keys** → a *sending-only* key for this domain. On the server: `RESEND_API_KEY`, `EMAIL_FROM` (e.g. `GharCare <no-reply@gharcare.in>`). Without them the Email tab is hidden (shown in test-OTP mode).
- **Docs:** [Send email](https://resend.com/docs/api-reference/emails/send-email), [Errors](https://resend.com/docs/api-reference/errors).

## 12. Google — "Continue with Google" (P8-T16, ADR-038)

- **Code:** Better Auth's built-in Google provider (`socialProviders.google`, scopes `openid email profile`, account chooser every time). The browser posts to `/api/auth/sign-in/social` and follows the returned Google URL; Google returns to `/api/auth/callback/google`, which then opens `/login/continue` (or `/login/phone` when no number is attached yet). Only a verified Google e-mail can link to an existing account automatically (Better Auth default: the local e-mail must be verified too).
- **Owner setup:** Google Cloud console → a project → **OAuth consent screen** (External, app name GharCare, support e-mail, the privacy-policy URL, scopes email + profile) → **Credentials → Create OAuth client ID → Web application** → Authorised JavaScript origin `https://gharcare.in` (and `https://staging.gharcare.in` in its own client) → Authorised redirect URI `https://gharcare.in/api/auth/callback/google`. On the server: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Publish the consent screen ("In production") so any Google account can sign in. Without them the button is hidden.
- **Docs:** [Better Auth Google](https://www.better-auth.com/docs/authentication/google).
