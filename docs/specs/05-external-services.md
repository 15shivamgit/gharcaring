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
| Status SMS (phone-booked customers) | MSG91 transactional templates (DLT) | Phase 6 | — | Per SMS — watch the monthly count |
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
- **Not stated — confirm in P0-T13** (PARKING-LOT Q17): MySQL/MariaDB server version (`SELECT VERSION()`), backup frequency and retention, cron minimum interval, India data-centre availability.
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
  3. Register the **OTP template**, e.g. `{#var#} is your GharCare login OTP. Valid for 10 minutes. Do not share it with anyone. - GharCare`.
  4. Link the DLT entity ID + template ID in MSG91.

  ⏱️ This can take days to weeks — **start in Phase 0**.
- **Development:** a fixed test OTP, so no SMS is sent.
- **Fallback:** WhatsApp OTP via MSG91 or Meta Cloud API (Phase 9) is often cheaper and more reliable.
- **Docs:**
  - [Better Auth phone-number plugin](https://www.better-auth.com/docs/plugins/phone-number)
  - [MSG91 docs](https://docs.msg91.com/)

## 4. Maps — Ola Maps (primary) + Google Maps (fallback)

### Ola Maps
- **What we use:** vector map tiles (rendered with MapLibre GL JS), Autocomplete, Geocoding / Reverse geocoding, Directions / Distance Matrix (for ETA, used sparingly).
- **Free tier — sources conflict:**
  - The **official rate card** (marked effective 1 Sep 2026) lists **100,000 free calls per API per month**, then tiered per-request pricing. Examples: Geocoding ₹0.099 per request; Dynamic Maps ₹0.141 per load, at Tier 2.
  - Older Ola announcements (2024) and third-party sites say 5 M free calls per API per month.
  - **Plan using the official 100K figure.** That is plenty for the pilot.
- **ONDC offer:** startups on ONDC were offered free access for multiple years. Check eligibility.
- **Integration:** the Web SDK (`olamaps-web-sdk`) is built on MapLibre, or use `maplibre-gl` directly with the Ola style URL (`https://api.olamaps.io/tiles/vector/v1/styles/default-light-standard/style.json?api_key=…`). Verify the exact style name in the docs.
- **Docs:** [Pricing details](https://maps.olakrutrim.com/pricing/details) · [Vector map tiles](https://maps.olakrutrim.com/krutrim/docs/map-tiles/2D-tiles/vector-map-tiles) · [Web SDK setup](https://maps.olakrutrim.com/krutrim/docs/sdks/web-sdk/setup)

### Google Maps Platform (fallback / comparison)
- Since **1 Mar 2025**, the old $200 credit was replaced by **free monthly caps per SKU**.
- **India pricing (for India-billed accounts):** most **Essentials** SKUs get **70,000 free requests / month**, Map Tiles get 700,000, Pro SKUs get 35,000, and Enterprise SKUs get 7,000. Global accounts get 10K / 100K / 5K / 1K.
- Google has the best POI and address coverage. It is the fallback if Ola data quality is poor in our towns.
- **Docs:** [Pricing categories](https://developers.google.com/maps/billing-and-pricing/pricing-categories) · [March 2025 changes](https://developers.google.com/maps/billing-and-pricing/march-2025)

### Navigation (mechanic)
- Use a deep link: `https://www.google.com/maps/dir/?api=1&destination={lat},{lng}&travelmode=two-wheeler`. If two-wheeler mode isn't supported, use `driving`.
- This opens the Google Maps app. It's free and needs no API key.

### Map library choice
| Library | Size (gzip, approx.) | Notes |
|---|---|---|
| Leaflet | ~40–42 KB | Raster tiles only, lightest, works without WebGL |
| **MapLibre GL JS** | ~200–210 KB | Vector tiles, smooth rotation/zoom, required by Ola vector tiles |

→ We use **MapLibre**, but **only load it on map screens** (`next/dynamic`, `ssr:false`). Non-map pages pay nothing. Screens that just show "where" use a **static map image** (Ola Static Maps) instead of the full library.

## 5. Web Push

- **Android:** Chrome and installed PWAs support push. Note: web pages opened **inside other apps' in-app browsers** (Android WebView) can't subscribe, so prompt users to open the site in Chrome.
- **iOS:** push works on **iOS/iPadOS 16.4+** only when the web app is **added to the Home Screen**, and permission must be requested after a **user tap** (e.g. a "Turn on notifications" button). iOS 18.4+ supports **Declarative Web Push**, which is backward compatible. We keep a service worker for Chrome/Android.
- **Implementation:** VAPID keys (`web-push generate-vapid-keys`), subscription saved in `push_subscriptions`, sending from a server route.
- **Docs:**
  - [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps)
  - [WebKit: Web Push for Web Apps on iOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)
  - [WebKit: Declarative Web Push](https://webkit.org/blog/16535/meet-declarative-web-push/)

## 6. Razorpay — payments (Phase 7)

- **What we use:** Orders API + Checkout (UPI, cards, netbanking, wallets), webhooks (`payment.captured`, `payment.failed`, `refund.processed`), Refunds.
- **Later:** **Route** to split payments to mechanics' linked accounts, or **RazorpayX Payouts** (UPI payouts to the mechanic's VPA) for weekly settlements.
  - Fees and taxes must be deducted before Route transfers are created.
  - Linked-account settlement follows its own schedule.
- **Pricing:** standard MDR applies per transaction. Route/marketplace pricing is custom — **get a written quote**.
- **KYC:** business PAN, bank account, business proof, website with policies (privacy, terms, refund, contact). **Start in Phase 0** (owner task P0-T11), because online payment is required at the pilot.
- **Docs:** [Route](https://razorpay.com/docs/payments/route/) · [Route product page](https://razorpay.com/route/)

## 7. Sentry & real-user Web Vitals

- **Sentry:** Next.js SDK, source maps uploaded in CI, alerts on new errors. Mask phone numbers and addresses in breadcrumbs (`beforeSend`).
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
