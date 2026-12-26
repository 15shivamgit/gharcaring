# 06 — Testing Strategy

## 1. Test pyramid

| Layer | Tool | What | Where |
|---|---|---|---|
| **Database** (most important) | Vitest against real MySQL (`pnpm test:db`) | Permission checks in `lib/data`, service rules in `lib/services` (state machine, OTP, dispatch, money), migrations apply cleanly | `web/tests/db/**` |
| **Unit** | Vitest | Pure logic: money/date helpers, tracking throttle, ETA, zod schemas, error mapping | `web/tests/unit/**` or `*.test.ts` next to the file |
| **Component** | Vitest + Testing Library | Complex components: OtpInput, BookingTimeline, EstimateBuilder | `*.test.tsx` |
| **End-to-end** | Playwright (Chromium, mobile viewport 360×800 + Pixel 7 + iPhone 13 profiles) | Critical user flows across roles | `web/tests/e2e/**` |
| **Performance & a11y** | Lighthouse from Playwright (`pnpm perf:audit`, project `perf`) | Budgets (guide 04), accessibility score ≥ 95 | Last project of the CI e2e job |
| **Accessibility** | axe-core from Playwright (`tests/e2e/a11y.spec.ts`, P8-T11; axe is the copy Lighthouse installs, `tests/e2e/axe.ts`) | No critical / serious axe issue (WCAG 2.0–2.2 A/AA + best practices) on the key screens of the website, customer, partner and admin apps, phone and desktop, Hindi + dark; skip link, `lang`, focus ring, keyboard-only login, 200 % zoom without sideways scrolling | Every CI e2e run; TalkBack by hand (§5) |
| **Manual device testing** | Real phones | Install, push, GPS, offline, low-end performance | Checklist §5 |

## 2. What must be tested (minimum)

### Database (`pnpm test:db`)
Each test file creates its own users/rows (or runs in a transaction that is rolled back), so tests don't depend on each other.
- For **each `lib/data` function**: the owner can; another user can't (e.g. customer A can't read customer B's booking); a signed-out call can't; admin-only functions reject non-admins.
- `createBooking`: rejects outside area, past slots, over the daily limit; snapshots the fee; creates the OTP.
- State machine: every allowed transition succeeds for the right actor; every disallowed transition raises `INVALID_TRANSITION` / `NOT_ALLOWED`.
- `respondOffer`: concurrent accepts (two parallel calls) → exactly one wins (`SELECT … FOR UPDATE`); expired offers are rejected.
- `verifyStartOtp`: wrong OTP increments attempts; locks after 5; no mechanic-facing function returns `booking_otps` data.
- `submitEstimate` / `respondEstimate`: totals are computed server-side; reject → total = inspection fee.
- Live location: only the assigned mechanic can POST and only booking parties can GET, and only during `on_the_way` / `arrived`; the row is deleted when the job ends.

### E2E (Playwright) — critical flows
1. **Customer login** with a test phone number → role select → profile.
2. **Booking** happy path: service → issue → address → slot → confirm → appears in My bookings and in admin.
3. **Admin assign** → customer sees the mechanic + OTP.
4. **Full job loop** (two browser contexts: customer + mechanic): start journey → arrived → OTP → estimate → approve → complete.
5. **Mechanic onboarding** → admin approves → mechanic can go online.
6. **Live tracking** (Phase 5): the mechanic context with `setGeolocation` moves; the customer marker updates. Until the map exists, `tests/e2e/customer-tracking.spec.ts` checks the customer's card instead: distance and ETA follow the phone, the arrival banner shows the start code, and the card goes once the job starts. A second test covers an old point, no point, a very old one, and no pin.
7. **Language toggle** persists across reloads.
8. **Cancellation** rules (free before journey, fee after).
9. **Auto-dispatch** (Phase 4, three contexts: customer + two online technicians at different distances): the booking is offered to the nearest one; Accept → the customer sees them assigned; Reject → the next nearest is asked. Until the map picker (P4-T04) the test pins the address in MySQL.
10. **Online payment** (Phase 7, `tests/e2e/online-payment.spec.ts`, against the fake Razorpay: orders from `fake-razorpay.mjs`, Checkout from `fake-checkout.ts`, the webhook signed with the e2e secret and posted to the real route): pay → webhook → paid → invoice, both ways round. (a) The phone never hears back from Checkout: Razorpay's `payment.captured` alone makes the booking paid, a retry of the event changes nothing, and the receipt shows the invoice and the PDF downloads. (b) Checkout's confirm first, then the webhook: answered `already_captured`; one payment, one `payment_recorded` event, one invoice, one ledger earning, one notification to the technician. `pay-online.spec.ts` covers close / fail / tamper, `refunds.spec.ts` refunds.

Use **seeded test data** on a freshly migrated MySQL (`pnpm db:migrate` + seed) before the e2e run in CI. Tests must not depend on each other.

## 3. Conventions

- Test names describe behaviour: `it('rejects booking when address is outside service area')`.
- Prefer real MySQL (local Docker / CI service container) over mocks for data tests. Mock only external vendors (MSG91, Razorpay, Ola) through their `lib/*` interfaces.
- Fake timers for throttling and countdowns.
- Browser APIs in component tests (GPS, Wake Lock, `navigator.onLine`): replace them with `Object.defineProperty(navigator, …, { configurable: true })` per test; the real browser run is the e2e (Playwright's `setGeolocation`, `setOffline`). A mocked `useRouter` must return the same object on every render, as Next does (`vi.hoisted`); a new one each render restarts effects that depend on it.
- Code that must stay fully tested is listed under `coverage.include` in `web/vitest.config.mts`; `pnpm test:coverage` runs the unit suite and fails below 100% (statements, branches, functions, lines). Entries: the live-location sender (P5-T02), the partner app's journey card with its wake-lock hook and journey flag (P5-T03), the ETA maths (P5-T05), Web Push (P6-T01/T02), the notification types and rules (P6-T03), the notification centre: day groups, the unread badge's polling, the rows and "Mark all read" (P6-T04), the booking reminders' timing (P6-T05), the status SMS rules, MSG91 settings and request, and the staff resend panel (P6-T10), the public track page's rules and form (P6-T11), the review rules, input and rating maths (P6-T06), the rating screens' parts: stars, the rate form, the home card and staff Hide / Show (P6-T07), the bookings kept on the phone, the service worker's private-cache rules, the offline page's parts and the offline banner (P6-T08), and the top navigation loader (P6-T12).
- Push in tests: `pnpm test:db` runs with push off (no VAPID keys), so services mark rows `skipped` without any network call; push tests pass their own key pair and a fake `fetch`, and decrypt the body like a phone (`tests/db/300-push.test.ts`, `310-notify.test.ts`). E2E can't reach a push service: `m2-job-loop.spec.ts` checks the notification rows and that the after-commit push ran. `push.spec.ts` stubs `PushManager` and the notification permission: CI runs Playwright's bundled headless Chromium, which answers "denied" whatever was granted (local runs use the installed Chrome, which doesn't).
- SMS in tests: `pnpm test:db` runs with SMS off (`MSG91_AUTH_KEY` empty), so nothing is queued and no test calls MSG91. SMS tests set their own key and template ids with `vi.stubEnv` and a fake `fetch` (`tests/db/340-sms.test.ts`, the partner welcome in `220-assisted-onboarding.test.ts`). E2E runs with SMS off: it checks that the staff booking page says SMS isn't set up and that the dashboard counts SMS.
- Public track page in tests: `tests/db/350-public-tracking.test.ts` uses its own made-up IPs and clears the `track:%` rows of `rate_limit` after each test. `tests/e2e/track.spec.ts` clears them first too, because every e2e browser comes from the same IP.
- Live tracking on a desktop: the dev GPS simulator `/en/dev/gps-sim` (`pnpm dev`, signed in as the technician) replays a ride through the real sender (07 §9). Production builds answer "not found" (smoke e2e).
- E2E with emulated GPS: the browser reports a position only when the test sets one (a real phone keeps reporting). While the journey card watches the GPS, a reading that must be recent (arrival, ≤ 10 s) needs a `setGeolocation` just before the click.
- Database tests on an empty database: after many e2e runs the everyday local database holds hundreds of old bookings and staff, and tests that walk through all of them time out or find someone else's rows (`270-settings-alerts`, `310-notify`). CI starts empty; locally, create a second database in the same MySQL and run `pnpm db:migrate`, `pnpm db:seed --demo` and `pnpm test:db` with `DATABASE_URL` set to it (a value already set wins over `.env.local`). With two such databases, `pnpm test:db --shard=1/2` and `--shard=2/2` can run at the same time: about 7 minutes for the whole suite.
- Stable selectors: `getByRole` / `getByLabel` first, `data-testid` only when needed.
- Every bug fix adds a test that fails before the fix.

## 4. CI pipeline (`.github/workflows/ci.yml`)

Three jobs run in parallel:
```
web:      install (pnpm, cache) → lint → typecheck → i18n:check → unit tests → build
database: mysql:8.4 service container → pnpm db:migrate → pnpm test:db
e2e:      mysql:8.4 service container → pnpm db:migrate → build → playwright install chromium
          → pnpm test:e2e (production `pnpm start`, Pixel 7 + desktop projects, test OTP for
            +9199999XXXXX only; last, the `perf` project: Lighthouse on the key routes, guides/04 §3,
            table in the job summary) → traces uploaded as an artifact when it fails
```
The e2e job sets a throwaway `BETTER_AUTH_SECRET` and `NEXT_PUBLIC_SITE_URL=http://localhost:3200`; the test-only auth settings (`AUTH_TEST_OTP`, `AUTH_TEST_PHONES`, `AUTH_RATE_LIMIT=off`, `UPLOADS_DIR`) come from `playwright.config.ts` and never from server env. E2E locators: Next keeps recently visited pages mounted but hidden, so use the `field()` helper (`tests/e2e/helpers.ts`, visible elements only) for form fields.
A PR can merge only when all steps pass.

## 5. Manual device checklist (end of every phase)

Devices: one low-end Android (2–3 GB RAM, Android 10–12), one mid-range Android, one iPhone (iOS 17+) if available.

- [ ] Install the PWA from Chrome (Android) and via Share → Add to Home Screen (iOS). Icon, name and splash look right
- [ ] Cold start and repeat start feel fast; no layout jumps
- [ ] Login with a real OTP (staging, after DLT approval)
- [ ] Booking flow under 60 s for a returning customer
- [ ] Offline (P6-T08, ADR-031), customer phone with an assigned booking opened once:
  - Airplane mode, open the app from the home screen → "You are offline" with the booking (status, date + slot, address, technician, Call) and its start code, and the saved time. Turn airplane mode off → the app opens by itself.
  - With the booking page open, airplane mode → the dark "You are offline" strip; Cancel / Reschedule can't be tapped. Back online → the strip goes and the page refreshes.
  - Sign out, airplane mode, open the app → no booking is shown.
- [ ] Push notifications arrive with the app closed (Android) and installed (iOS). P6-T02 check, on staging with the VAPID keys set:
  - Android Chrome: Profile → Notifications → turn on → Allow. Tap "Send a test notification" and at once close the app (swipe it away from recent apps): it arrives within a few seconds (another try is allowed after 30 s). From P6-T03, any booking event tests it too. The notification shows the GharCare icon; a tap opens the profile.
  - iPhone (iOS 16.4+): open the site in Safari → the card asks to Add to Home Screen first. Add it, open it from the Home Screen, turn on → Allow → test notification arrives with the app closed.
  - Partner app: the same from the partner home card; the notification shows the partner icon.
  - Turn the switch off → the test button goes; sign out → no more notifications on that phone.
- [ ] Booking notifications (P6-T03, 06 §13), on staging with notifications on and the app closed. Set one phone to Hindi: its text must be Hindi. Each tap opens the right page.
  - Customer phone: book → "Booking confirmed"; staff assign → "Technician assigned" with the name; start journey → "on the way"; arrive → "has arrived"; estimate → "Estimate ₹X"; complete → "Job done — how was it?" (the tap opens the rate page, P6-T07). Each one replaces the last one for that booking and still rings.
  - Technician phone, online near the booking: "New job nearby" within seconds, even locked. Staff assign → "Job confirmed". The customer approves / rejects → "Estimate approved / rejected". The customer cancels → "Job cancelled". Staff move it to someone else → "Job removed". Online with the app closed for 20+ min → "You were set offline".
  - Admin (dashboard → Notifications on): a booking with no technician for 10 min → "Booking needs staff"; 5 wrong start codes → "Start code locked".
  - Reminders (P6-T05, after the `booking-reminders` cron is added): an assigned booking for a slot later today, assigned more than an hour before it → an hour before the slot the customer gets "Technician visit today" and the technician "Job today", once each. Leave the journey unstarted → 30 min into the slot the admin gets "Technician hasn't started", once.
  - Airplane mode for a few minutes during a step, then back: the latest message arrives (the cron retries a failed push; an expired job offer is not sent late).
- [ ] Status SMS (P6-T10, 05 §3.1), on staging after the DLT templates are approved and their MSG91 ids are in the env:
  - Staff book by phone for a test number (a basic phone is fine): "Booking … confirmed" with the track link; staff assign → the technician's name and number and the start code; start journey → "on the way"; complete → "done" with the amount. One SMS per step, no push on the same phone.
  - An app customer with notifications on gets pushes, not SMS; with notifications off, the same SMS as above.
  - Staff booking page → SMS to the customer → Send SMS again → it arrives, and the timeline shows "SMS sent". Pressing it again at once says to wait a minute.
  - Staff onboard a partner and submit → the partner gets the welcome SMS with the login link.
  - Dashboard → SMS sent: this month's count matches the MSG91 dashboard (the cost is an estimate).
- [ ] Track without login (P6-T11), on any phone (logged out, or a private tab):
  - Open the link in the booking SMS → the booking ID is filled in. Type the phone number → status, visit day + slot, the technician's first name; while the technician is on the way, "arriving in about N–M min". No address, start code or map.
  - Footer → Track booking works the same without the link. A wrong phone number → "We couldn't find a booking…". After 5 wrong tries → "Too many tries" for 15 min.
- [ ] Live tracking: walk/ride test; screen stays on; switching to Google Maps and back resumes tracking
- [ ] Hindi and English screens: no truncation, correct fonts
- [ ] Text zoom 200%: still usable
- [ ] Screen reader (P8-T11), Android TalkBack (Settings → Accessibility → TalkBack; swipe right = next, double-tap = open), customer app in Hindi and English:
  - Home: every service card is read with its name; the language switch and the bottom tabs say what they are ("Alerts, 2 unread" with a badge).
  - Book a service: each step's heading, the problem choices as buttons with their names, the address radios with the address, the slot buttons with day + time; an error is read out when Continue is pressed with nothing chosen.
  - Booking page: the status change ("Technician assigned") is read out without touching the screen (it is a live region); **Call** says who it calls.
  - Login: "Mobile number" and "6-digit OTP" fields are named; a wrong OTP is read out.
  - Partner app: My jobs → a job → **Start journey** / **I've arrived** are named buttons; the start-code field is named.
  Note anything read wrongly or not at all in the task / PR.
- [ ] Battery/data: 30-min journey uses an acceptable amount (note the numbers in the PR)

### M2 run: the full job loop on two real phones (end of Phase 3)
The same flow as the e2e `tests/e2e/m2-job-loop.spec.ts`, by hand. It needs the staging URL (P0-T10) and real SMS OTP (P1-T02).
Phone A is the customer, phone B the technician (an approved partner with the AC skill, the partner app installed), and a laptop is the admin.
1. A books an AC repair for today.
2. Laptop: the admin assigns B. A shows the technician, the **Call** button and the start code without a reload.
3. B: My jobs → the job → **Start journey** (allow location when asked) → **I've arrived**. A follows each step.
4. A reads out the start code; B types it. A's code disappears.
5. B sends an estimate; A approves it. B's page moves to *In repair* by itself.
6. B: **Complete job** → takes the money → confirms. A shows the receipt; the admin shows *Completed*.

Check what only a real phone shows:
- the location prompt;
- **Call** opens the dialer on both phones; **Navigate** opens Google Maps;
- the pages keep updating while the screen is on;
- B's installed app opens straight into the job list.

### Online payment in Razorpay test mode (P7-T02, P7-T09)
The e2e runs against a fake Razorpay; this run checks the real one, by hand, once before going live and after any payments change. It needs **staging** (Razorpay must reach the webhook URL; it can't reach a laptop) with **test-mode** keys: `RAZORPAY_KEY_ID` = `rzp_test_…`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and in the Razorpay dashboard (test mode) **Payment capture → Automatic** and the webhook `https://<staging>/api/webhooks/razorpay` with `payment.captured`, `payment.failed`, `refund.processed`, `refund.failed` (guides/07 §2). Use Razorpay's own test UPI ID and test cards from their "Test card details" page; no real money moves.
1. A completed, unpaid job (the technician chose "Customer pays online"). The customer's booking shows **Pay ₹X online**; Checkout opens with the same amount.
2. **UPI:** pay with the test UPI ID (success). The receipt shows "Paid online" and **Invoice GC/INV/…**; the PDF opens in English and Hindi. Razorpay dashboard → the payment is *captured*; Webhooks → the `payment.captured` delivery answered 200. Admin booking → Payments card shows it with the Razorpay ID; the timeline has "Payment received" once. The technician's job says "Collected ₹X"; their earnings show the job.
3. **Card:** another job, pay with the test card (success, then the bank's test OTP page). Same checks.
4. **Phone closes after paying:** another job; open Checkout, pay with the test UPI ID and close the browser at once (before the page answers). Wait a minute and reopen the booking: paid by the webhook, with the invoice. The timeline's "Payment received" is by System.
5. **Failure:** pay with the test UPI ID / card that fails → "Payment didn't go through", still unpaid, **Pay online** still there; the dashboard webhook delivery for `payment.failed` answered 200.
6. **Refund:** finance staff refund ₹1 of step 2's payment (Payments card → Refund…). It shows "On its way", then "Refunded" once Razorpay's `refund.processed` arrives; the customer's receipt shows "Refunded ₹1".
7. Note the payment and refund ids and the invoice numbers in the PR / task note.
