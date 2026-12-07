# Phase 6 — Notifications, Ratings & Reviews

**Goal:** everyone is notified at every key moment, even with the app closed. Customers rate mechanics. (The pilot starts after **Phase 7**, because online payment is required at the pilot — ADR-010.)
**Estimate:** 6–8 days
**Specs:** FR-C-19, 22 · FR-A-07, 08 · FR-M-15 · `02-architecture §6.4` · `05-external-services §5`

---

### [x] P6-T01 · Notification tables · `S`
**Steps:**
- Migrations `notifications`, `push_subscriptions` (+ `lib/data/notifications.ts`: owner only; inserts by server services). `test:db`.

**Done when:**
- [x] `pnpm test:db` passes

**Depends on:** P1-T01 · **Refs:** 03-data-model §3

> **Done (2026-12-06):**
> - **Spec** 03 §1 / §3 / §3a:
>   - `notifications` is also the push outbox for P6-T03: `push_status` (`pending` · `sent` · `failed` · `skipped`), `push_attempts`, `push_tried_at`, index `(push_status, created_at)`. The services insert the rows in the transaction that writes the booking event; the push goes after commit.
>   - Column types written out. `params` is JSON (`{}` when none).
>   - `push_subscriptions`:
>     - The endpoint must be https on a known push service (FCM, Mozilla, Apple, Windows). The server will POST to it, so this guards against SSRF.
>     - The keys are base64url of the RFC 8291 sizes.
>     - `updated_at` added.
>     - At most 10 per user; saving an 11th drops the least recently saved one.
>     - An endpoint saved by another account moves to the new user.
> - **Migration** `0018_notifications` (two tables, FKs RESTRICT to profiles and bookings); enums `pushApps`, `pushStatuses`; schema `lib/db/schema/notifications.ts`.
> - **Validation** `lib/validation/push.ts`: `isPushEndpoint` and `pushSubscriptionInput`. It takes `PushSubscription.toJSON()` plus `app`, and stores keys without padding. Unit test (23) and coverage gate (100%).
> - **Data** `lib/data/notifications.ts` (server-only, owner only):
>   - `listOwnNotifications`: newest first, at most 50.
>   - `countOwnUnread`.
>   - `markOwnNotificationsRead(ids?)`: given ids or all; others' ids are skipped, and the first `read_at` is kept.
>   - `saveOwnPushSubscription`: upsert on the endpoint, the cap, and the user agent cut to 255 characters. It locks the profile row and retries on deadlock.
>   - `deleteOwnPushSubscription`: own endpoint only.
>   - Nothing here inserts notifications; that is left to the P6-T03 services.
> - **Tests** `tests/db/290-notifications.test.ts` (22). `deleteTestUsers` also deletes notifications and subscriptions. `pnpm test:db`: 30 files, 276 tests, all passing.
> - **Owner:** run `pnpm db:migrate` on staging/prod (adds `0018`).

---

### [ ] P6-T02 · Push subscription & service-worker handler · `M`
**Steps:**
- VAPID keys in env. A `push` event handler in `app/sw.ts` (title, body, icon, badge, `data.url`); a `notificationclick` handler that focuses or opens the URL.
- "Turn on notifications" card (customer after the first booking; partner on the home screen) → `Notification.requestPermission()` **after a tap** → `pushManager.subscribe()` → save to `push_subscriptions` (with `app` = customer/partner).
- iOS: detect "not installed" and show the Add-to-Home-Screen hint first. Android in-app browsers: suggest opening in Chrome.
- Profile toggle to turn notifications off (deletes the subscription).

**Done when:**
- [ ] Android Chrome and an installed iOS PWA both store a subscription; a test push arrives with the app closed

**Depends on:** P6-T01, P0-T07 · **Refs:** 05-external-services §5

> **Built (2026-12-06) — the "Done when" is a real-phone check (owner, guide 06 §5) on staging after the VAPID keys are set:**
> - **Spec:**
>   - 05 §5 now has the implementation details: keys, sending, message format, subscribing, whose phone, test notification.
>   - 02: push is sent by `lib/push` on node:crypto, no `web-push` library (no new dependency). §6.4 now matches the P6-T01 outbox.
>   - 08: the profile's Notifications section and the cards.
>   - Guides 01 (env) and 06 (device steps); `.env.example`.
> - **Keys:** `pnpm push:keys` (`scripts/push-keys.mjs`). Env vars are `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`, replacing `NEXT_PUBLIC_…`. They are read at request time, so changing them needs no rebuild. `lib/push/vapid.ts` `readVapidKeys` turns push off if the keys are missing, malformed or don't match.
> - **Sending** (server-only):
>   - `lib/push/encrypt.ts`: RFC 8291 aes128gcm. The test reproduces the RFC's own example byte for byte.
>   - `vapid.ts`: RFC 8292 ES256 JWT.
>   - `send.ts` `sendPush` → sent / gone (404, 410) / failed. It POSTs only to known push services, follows no redirects, and times out after 10 s.
> - **Service worker:**
>   - `lib/push/message.ts`: the Declarative Web Push format (`web_push: 8030`), which Safari 18.4+ shows by itself.
>   - `lib/push/sw-handlers.ts`, wired in `app/sw.ts`:
>     - `push` shows the notification (customer or partner icon; a plain fallback if the message is unreadable; nothing when the browser shows the declarative one itself).
>     - `notificationclick` focuses or navigates an open window, else opens a new one, always on our own site.
> - **Browser side:**
>   - `lib/push/client.ts`: availability (`ios-install`, `in-app`, `unsupported`, `denied`, `ready`), the Chrome intent link, waiting for the worker on a first visit, and who turned it on.
>   - `lib/hooks/use-push.ts`:
>     - Turn on asks permission straight from the tap and replaces a subscription made for an old key.
>     - Turn off deletes the row and unsubscribes.
>     - Test notification.
>     - Re-saves once per visit while on.
> - **UI** (strings en/hi, `push.*`):
>   - `PushCard`: customer home under the open booking, the booking detail while open, and the partner home. Hidden for 7 days after "Not now".
>   - `PushSettings`: a Notifications section in both profiles (switch, test, or why it isn't possible here).
>   - `PushSync` in both app layouts.
>   - Sign-out now sends this phone's endpoint and the server deletes that subscription. The endpoint is re-read whenever the page turns push on or off.
> - **Server:**
>   - `lib/actions/push.ts`: save, delete and test actions.
>   - `lib/services/push.ts` `sendTestPush`: own subscription only; one per 30 s (claimed atomically, so two taps send one push); in the user's language; opens their profile; 410 deletes the row.
> - **Tests:**
>   - Unit: 389, coverage gate 100% (now also `lib/push/*`, `use-push`, the push components).
>   - `tests/db/300-push.test.ts` (8): it decrypts the sent body like a phone would.
>   - `tests/e2e/push.spec.ts` (2): PushManager is stubbed, because headless Chromium has no push service. They check card → row (`app` customer / partner, user agent), switch off → row gone, sign-out → row gone, and the Hindi profile.
>   - Playwright's server gets a test-only key pair.
> - **Owner:**
>   - Run `pnpm push:keys` once per environment and put the three values in hPanel (staging and prod separately; the private key is a secret).
>   - Then do the guide 06 §5 push check on an Android phone and an iPhone.
> - **Later:** a monochrome badge icon for the Android status bar (Chrome shows its default until then).

---

### [ ] P6-T03 · Push sender & event rules · `M`
**Steps:**
- Outbox pattern (no DB webhooks): the service that writes a `booking_events` row also inserts the recipients' `notifications` rows (`push_status = 'pending'`) in the same transaction. After commit, `lib/push` sends them (best effort, inline); a Hostinger cron → `/api/cron/send-pending-push` retries failures and drops 410 Gone subscriptions.
- Recipient/template rules (hi/en by the recipient's `preferred_locale`):

  | Event | Customer | Mechanic | Admin |
  |---|---|---|---|
  | created | "Booking confirmed" | — | (dashboard only) |
  | offer_sent | — | "New job nearby" (high priority) | — |
  | assigned | "{name} will service your {appliance}" | "Job confirmed" | — |
  | journey_started | "Technician is on the way" | — | — |
  | arrived | "Technician has arrived — share code" | — | — |
  | estimate_submitted | "Estimate ₹X — please review" | — | — |
  | estimate_responded | — | "Customer approved/rejected" | — |
  | completed | "Job done — rate your technician" | "Payment recorded" | — |
  | cancelled | "Booking cancelled" | "Job cancelled" | — |
  | unassigned_alert / otp_locked | — | — | push to admins |
  | set offline by the `stale-online-mechanics` job (P4-T06) | — | "You were set offline — open the app to go online again" | — |

- Also insert a `notifications` row per recipient. Delete subscriptions that return 404/410.

**Done when:**
- [ ] Each event above produces the right notification on a real device, in the right language

**Depends on:** P6-T02 · **Refs:** FR-C-22

> **Built (2026-12-06) — the "Done when" is a real-device check (owner, guide 06 §5) on staging, after the VAPID keys and the new cron are set:**
> - **Spec:**
>   - 06 §13 (new): the rules table — who gets what for each event, the pages a tap opens, and that nobody is told about what they did themselves ("Booking confirmed" excepted).
>   - 05 §5: outbox, sending, urgency / TTL / topic per type, retry. 03: the types and statuses, the two service functions, the `send_pending_push` cron, the stale-online job per mechanic. 02 §6.4, 07, 08 / 09 (admin alerts), guides 06 (device steps, push in tests) and 07 (cron list).
>   - Changes to the table above:
>     - The technician's "Payment recorded" waits for online payments (Phase 7): today the technician records the money themselves.
>     - "Job done" asks for a rating once the rating screen exists (P6-T07).
>     - Added `job_removed` (staff reassign / unassign → the previous technician) and `job_rescheduled` (06 §2 already said the technician is told).
> - **Outbox** (`lib/services/notify.ts`):
>   - `withTxRetry` now runs `afterCommit` hooks once the outermost transaction has committed (`lib/db/retry.ts`); a rolled-back try's hooks never run.
>   - `queueNotifications` inserts the rows in the event's transaction and registers the push. In a request it goes through Next's `after()`, so a tap never waits for a push service; elsewhere it runs inline.
>   - `notifyBookingEvent` applies the rules (`lib/notifications/rules.ts`) and fills the params: code, service in both languages, date + slot, area, the technician's name, amount, distance, minutes, attempts, the offer's seconds.
> - **Types and text** (`lib/notifications/catalog.ts`): 17 types, each with its urgency, TTL, page and topic/tag (the booking). Strings `notifications.*` en/hi, rendered in the recipient's language when sent.
> - **Hooked into:**
>   - create (app and assisted), cancel, reschedule;
>   - the dispatch offer and its accept; staff assign / reassign / unassign;
>   - every job step (`move`) and the 5th wrong start code;
>   - the unassigned-alert cron; the stale-online job (now one transaction per mechanic, row lock first, then the check).
> - **Sending:**
>   - `sendNotificationPushes` claims each try (attempts + 1, only if no try in the last 2 min), sends to all the recipient's phones, deletes 404/410 subscriptions, and sets `sent` / `failed` / `skipped`.
>   - `retryPendingPushes` + `/api/cron/send-pending-push`. The service worker now re-alerts when a notification replaces one with the same tag (`renotify`).
> - **Admin:** a Notifications switch at the bottom of the dashboard (`PushSettings` with an `intro`), `PushSyncGate` in the admin layout; an admin's test push opens the dashboard.
> - **Tests:**
>   - Unit: `lib/notifications/*.test.ts` (57; every type's text in both languages has no empty placeholder), added to the 100% coverage gate.
>   - `tests/db/310-notify.test.ts` (13): each rule through the real services; a push after commit, decrypted like a phone (Hindi, job page, headers); gone / no phone / no keys; two phones; sending twice; the cron's timing, TTL and try limit. `pnpm test:db` now runs with push off.
>   - E2E: `m2-job-loop.spec.ts` checks the 8 rows of the loop and that the after-commit push ran in the production build.
>   - Totals: unit 447 (coverage 100%), `test:db` 32 files / 297, both builds; e2e on CI's browser (bundled headless Chromium): M2, push, admin dashboard / bookings / assisted, auto-dispatch, partner offer / home / job, booking status — 29 passed.
> - **CI fix (P6-T02's `push.spec.ts`, red on df821e2):** CI's bundled headless Chromium reports the notification permission as "denied" even after `grantPermissions` (checked locally: the shell says denied, Chrome says granted), so the card stayed hidden. The init script now stubs the permission as granted, next to the PushManager stub. Reproduced and fixed with `CI=1` locally.
> - **Owner:**
>   - Add the Hostinger cron `send-pending-push`, every 5 min, with the same `x-cron-secret` header as the others (guide 07).
>   - Then do the guide 06 §5 booking-notification checks on two phones (one in Hindi) and the admin dashboard.

---

### [x] P6-T04 · Notification centre · `S`
**Steps:**
- `/app/notifications` and a partner equivalent: list (grouped by day), unread dot, tap → deep link, "Mark all read". Badge count on the bottom-nav Alerts icon (60 s poll while visible).

**Done when:**
- [x] Unread counts are correct; empty state exists

> **Built (2026-12-06):**
> - **Specs:** 08 §1.3 (`/app/notifications`, the badge) and §1.4 (the partner nav is now Home · Jobs · **Alerts** · Earnings · Profile, `/partner/notifications`); 03 §5 (the two routes); 06 §13 (the centre shows the text in the page's language).
> - **Pages:** `/app/notifications` and `/partner/notifications` share `components/notifications/notification-centre.tsx`: the newest 50, grouped by India day (Today · Yesterday · "Thu, 4 Dec", `lib/notifications/centre.ts`), title + text + time, unread ones tinted with a dot. A tap opens the page from 06 §13 and marks it read without waiting (`keepalive`); **Mark all read** marks every unread one and reloads the list. Empty state with a bell. Strings `alerts.*` en/hi (the old placeholder keys `app.alertsTitle` / `alertsEmpty` are gone).
> - **Badge:** `BottomNav` items take `badge` (the read-out text); the tab shows 1–9 / "9+" and is named e.g. "Alerts, 3 unread". `useUnreadCount` asks `GET /api/notifications/unread` on open, every 60 s while visible and at once on return, pauses while hidden, stops on 401. Marking read (`POST /api/notifications/read`, `{ ids }` or `{}` for all) answers the new count and announces it (a window event), so the badge changes at once. Both routes: own rows only, 30 a minute, `private, no-store`.
> - **Tests:** unit — `centre`, `client`, `use-unread-count` (fake timers), `notification-row`, `mark-all-read`, `bottom-nav`; the new code is in the 100% coverage gate. E2E `notifications.spec.ts`: a customer's empty state → "Booking confirmed" plus yesterday's copy → badge 2 → Today / Yesterday groups → a tap opens the booking, badge 1 → Mark all read → badge gone, nothing unread in MySQL; a partner's Alerts tab, empty state, a "set offline" notice opening Home.
> - **Totals:** lint, typecheck, i18n (1410 keys), unit 481 (coverage 100%), `test:db` 32 files / 297, both builds; e2e on CI's browser: notifications (×2 runs), in-house technician, first-time, partner app / home, push, customer home — all passed.
> - Also recorded in 05 §4: the Ola Maps key test (2026-12-06) — the domain-restricted key works from a whitelisted origin, server calls need OAuth or an unrestricted key (P4-T02).

**Depends on:** P6-T03 · **Refs:** FR-A-08

---

### [x] P6-T05 · Reminders · `S`
**Steps:**
- Hostinger cron → `/api/cron/booking-reminders` (every 5 min or the minimum interval): 60 min before slot start → customer ("Technician will come between 12–3") and mechanic ("Job at 12–3 in Ward 12"); 30 min after slot start with no journey started → admin alert.

**Done when:**
- [x] Reminders fire once (idempotent via an event marker)

**Depends on:** P6-T03 · **Refs:** 03-data-model §7

> **Built (2026-12-06):**
> - **Specs:**
>   - 03 §7: the `booking_reminders` row, now every 5 min with the rules. 03 §4: the service row. 03 §3: two new staff-only events.
>   - 06 §13: two rows. 05 §5: the reminders' TTL.
>   - 09 §4: late start is a push plus an activity entry for now; Recent activity skips the reminder marker.
>   - Guide 07: the cron list and the monitoring table. Guide 06: the device check and the coverage entries (the top loader's entry from P6-T12 was missing too).
> - **When** (`lib/bookings/reminders.ts`, pure): `reminderSlot(now)` is the slot of today (India time) starting within the hour; `notStartedSlot(now)` is the slot 30 min or more in that hasn't ended. Slots start at least 2 h apart, so at most one of each is due.
> - **Cron** `/api/cron/booking-reminders` → `sendBookingReminders` (`lib/services/reminders.ts`), for `assigned` bookings in the due slot:
>   - **Reminder:** a `slot_reminder` event; the customer gets `visit_reminder` ("Technician visit today, 12 – 3 PM"), the technician gets `job_reminder` ("Job today, 12 – 3 PM", with service, area and code). Skipped for a booking assigned within that hour, because its assignment message has just said the same.
>   - **Not started:** a `not_started_alert` event (`minutesLate`); every admin gets `job_not_started` (urgent).
>   - **Once:** the marker is per booking, day and slot (payload `date`, `slot`), checked in the list query and again under the booking's row lock. Two runs at once send one, and a rescheduled booking is due again for its new slot.
>   - Up to 200 of each per run. Answers `{ reminded, alerted }`.
> - **Text:** `{slot}` in notification text is now the slot's label in the reader's language. Strings `notifications.visit_reminder` / `job_reminder` / `job_not_started` and the admin timeline labels, in en and hi (1418 keys).
> - **Who sees the events:** both are in `INTERNAL_EVENTS` (staff only). The dashboard's Recent activity leaves out `slot_reminder` (one per booking a day) but shows the alert.
> - **Tests:**
>   - Unit: `reminders.test.ts` (the windows, added to the 100% coverage gate), plus rules and catalog cases.
>   - `tests/db/320-reminders.test.ts` (6): one marker and two notifications, unchanged by later runs; not for other slots or days, before the hour, a started journey, no technician, assigned within the hour, or after the slot started; a reschedule; three runs at once; the alert with its minutes, once, not after the slot; hidden from the customer; the dashboard.
>   - E2E: `admin-settings.spec.ts` checks the route needs the secret and answers `no-store` JSON.
> - **Totals:** lint, typecheck, i18n; unit 529 (coverage 100%); `test:db` 33 files / 303; both builds. E2E on CI's browser: admin settings / dashboard / bookings, notifications, M2 job loop, booking status — 20 passed (10 are the usual "run once" skips).
> - **Owner:** add the Hostinger cron `booking-reminders`, every 5 min, with the same `x-cron-secret` header (guide 07). Then do the guide 06 §5 reminder check.
> - **Later:** a "Not started" row in the dashboard's Needs attention list, together with OTP locked (09 §4).

---

### [x] P6-T06 · Reviews data & service · `S`
**Steps:**
- Migration `reviews`; service `submitReview` (customer of a completed booking, once, within 30 days) that updates `mechanics.rating_avg/count` in the same transaction; admin `is_hidden` moderation (recomputes the aggregate). `test:db`.

**Done when:**
- [x] Rating aggregates update correctly; duplicates are rejected

**Depends on:** P3-T07 · **Refs:** 03-data-model reviews

> **Built (2026-12-06):**
> - **Specs:**
>   - 06 §14 (new): who may review and when, the tags per rating, the errors, how the rating is computed, moderation.
>   - 03: the `reviews` table written out, its access row, the two service rows, `reviewed` in the internal events.
>   - 06 §10: two error codes.
>   - **Decided (P6-T07 asked):** hidden reviews are left out of `rating_avg` / `rating_count`, and only staff and the author see them.
> - **Migration** `0019_reviews` (`lib/db/schema/reviews.ts`):
>   - Primary key = the booking, so one review per booking.
>   - FKs RESTRICT to bookings, profiles and mechanics.
>   - `CHECK (rating BETWEEN 1 AND 5)`, written without the table name so MariaDB takes it too.
>   - `comment` varchar(500); index `(mechanic_id, created_at)`.
> - **Rules** `lib/reviews/rules.ts` (pure):
>   - 30-day window from `completed_at`.
>   - Tags: 4–5★ `punctual · polite · skilled · clean_work · fair_price`; 1–3★ `late · rude · poor_work · messy · overpriced`.
>   - `reviewBlock` says why a booking can't be reviewed (for the P6-T07 card).
>   - `roundedMean`: total stars ÷ reviews to one decimal, half up, in whole numbers, so it is exact (3.75 → 3.8, 1.05 → 1.1).
> - **Input** `lib/validation/review.ts`:
>   - Whole stars 1–5.
>   - Up to 5 tags, no repeats, only the rating's set.
>   - Comment trimmed, ≤ 500, empty → none.
>   - Hide reason ≤ 200.
> - **Services** `lib/services/reviews.ts`:
>   - `submitReview`: the booking's customer only (else `NOT_FOUND`; other roles `FORBIDDEN`); `completed` (else `NOT_ALLOWED`); not reviewed (`ALREADY_REVIEWED`); within 30 days (`REVIEW_WINDOW_CLOSED`). Locks booking → technician. Writes the review, the recomputed rating and the staff-only event `reviewed`.
>   - `setReviewHidden`: staff only. Locks booking → review → technician. Hides or shows the review, recomputes the rating, writes audit `review.hide` / `review.unhide` with the reason. No change → nothing written.
>   - The rating is always recomputed from SUM/COUNT of the visible rows, never incremented.
> - **Errors and labels:** `ALREADY_REVIEWED` and `REVIEW_WINDOW_CLOSED` with en/hi messages; admin timeline label "Customer rated the technician" (1421 keys). `deleteTestUsers` also deletes reviews.
> - **Tests:**
>   - Unit: `lib/reviews/rules.test.ts` and `lib/validation/review.test.ts`, both added to the 100% coverage gate.
>   - `tests/db/330-reviews.test.ts` (6):
>     - Four reviews give 4.0 → 4.5 → 4.3 → 3.8.
>     - Duplicates are refused, one after another and two at once (one wins, the other gets `ALREADY_REVIEWED`).
>     - Who, status, the 30-day edge and bad input; nothing is written on refusal.
>     - The database refuses 6★ by itself.
>     - Hide / again / show / hide all, with the averages and one audit row per change.
>     - Staff only, and not found.
> - **Totals:** lint, typecheck, i18n; unit 544 (coverage 100%); `test:db` 34 files / 309; both builds. E2E on CI's browser (no screen yet): smoke, M2 job loop, admin dashboard / bookings — 27 passed (5 are the usual "run once" skips).
> - **Owner:** run `pnpm db:migrate` on staging/prod (adds `0019`).

---

### [x] P6-T07 · Rating UI · `M`
**Steps:**
- `/app/bookings/[id]/review`: 5 stars (big touch targets), tags (Punctual, Polite, Skilled, Clean work, Fair price / negatives for ≤ 3★), comment.
- Prompted after completion (push + a card on home).
- The mechanic card shows rating + count. Partner "My reviews" screen. Admin can hide reviews.

**Done when:**
- [x] The full review loop works; hidden reviews are excluded from averages (decide and document)

**Depends on:** P6-T06 · **Refs:** FR-C-19, FR-M-15

> **Built (2026-12-06):**
> - **Specs:**
>   - 08: the rate page written out, the booking detail's rating card, the home "How was your visit?" card, the partner profile's Ratings & reviews row and the new `/partner/profile/reviews`, the admin partner page's reviews with Hide / Show.
>   - 06 §13: `job_completed` is now "Job done — how was it?" and its tap opens the rate page. 06 §14 lists the screens and the reads.
>   - **Decided and documented (06 §14, from P6-T06):** a hidden review does not count in `rating_avg` / `rating_count`; only staff and its author see it. Hiding or showing recomputes the rating at once.
> - **Reads** `lib/data/reviews.ts` (server-only):
>   - The customer's own review (hidden or not).
>   - The home card's visit: the latest booking completed in the last 7 days with no review.
>   - The technician's visible reviews: average, count, how many of each star, the latest 50, never who wrote them.
>   - Staff: a technician's latest 20, hidden ones included, the customer's phone masked.
> - **Actions** `lib/actions/reviews.ts`: send a review (customer); hide / show (staff, then the page refreshes).
> - **Customer:**
>   - `/app/bookings/[id]/review`:
>     - The stars are a radio group of 48 px targets, each labelled "4 of 5 stars · Good"; the word shows as you choose.
>     - The tags follow the stars: what went well for 4–5★, what went wrong for 1–3★; switching between the two sets clears them.
>     - Comment with a counter (500). "Choose 1 to 5 stars first" if none.
>     - After sending it opens the booking with "Thank you for rating!". Rated already, too late or not completed shows why instead of the form.
>   - Booking detail: "Rate your technician" once completed, then "Your rating" (with a note when staff hid it). The technician card shows the new average.
>   - Home: "How was your visit?" with Rate now / Not now. Not now is remembered on the phone per booking.
>   - The "Job done" push opens the rate page.
> - **Technician:** Profile → "Ratings & reviews" (average and count) → My reviews: summary, bars 5★ → 1★, the latest reviews with service and date.
> - **Staff:** the partner page lists the latest reviews: stars, tags, comment, customer, booking code. Each has Hide (a sheet, optional reason) or Show; a hidden one has a "Hidden" badge.
> - **CI fix (P6-T06's `050-bookings`, red on 61acf5b):** "admin sees the booking but not the OTP" looked for the digits `4821` anywhere in the JSON; a random uuid can contain them. It now looks for the value `"4821"` and for no `otp` / `startOtp` field (and the technician's check does the same).
> - **Tests:**
>   - Unit: `components/reviews/*.test.tsx` (16): stars, the form (tag sets, one send, errors, offline), the home card (Not now kept, server render), Hide / Show. Added to the 100% coverage gate with the review rules. `catalog.test.ts`: the Job done tap.
>   - `tests/db/330-reviews.test.ts` (+4 reads): own review, the home card's visit, the technician's list and stars without hidden ones, staff list with the masked phone.
>   - E2E `reviews.spec.ts`: a completed booking → the home card → 2★ shows what went wrong, 4★ what went well → send → thanks, the rating on the booking and the technician card (4.0 · 1) → the technician's My reviews (no customer name) → staff hide (rating gone for the technician and the customer, "hidden" note) → show (back to 4.0), with the two audit rows.
> - **Totals:** lint, typecheck, i18n (1481 keys); unit 560 (coverage 100%); `test:db` 34 files / 313; both builds. E2E on CI's browser: reviews, notifications, M2 job loop, admin partners, customer home, booking status, partner app, smoke, my bookings — 43 passed (11 are the usual "run once" skips).
> - **Owner:** after deploying, check guide 06 §5 on a phone: the "Job done — how was it?" push opens the rate page; rate in Hindi and English.

---

### [x] P6-T08 · Offline experience upgrade · `S`
**Steps:**
- TanStack Query persistence (IndexedDB) for my bookings + booking detail (including the OTP for active bookings).
- Global offline banner; actions disabled with a clear message; auto-refetch on reconnect.

**Done when:**
- [x] In airplane mode the customer can open the app and see the active booking + OTP

**Depends on:** P2-T07 · **Refs:** FR-A-07, 02-architecture §8

> **Built (2026-12-06):**
> - **Found first (production build):** Serwist's `defaultCache` cached every same-origin GET for 24 h, including the HTML/RSC of `/app`, `/partner`, `/admin` and `/api/*` (`/api/files` too).
>   - Offline, `/en/app` opened the last customer page ("Namaste, Ravi!") and the booking page with its start code, straight from that cache.
>   - Signing out did not clear it, and anyone using the phone could see it. That broke 02 §8 ("app data is not cached by the SW").
> - **Decided — ADR-031** (changes 02 §1 and §8): no TanStack Query (the pages are Server Components; it would have meant client fetches and three packages for one list). Instead, a small copy on the phone, built like the start codes (P3-T11), and a service worker that never caches private pages.
> - **Specs:** ADR-031; 02 §1 (Client data), §8 (app data, mutations offline, offline navigation); 06 §9 (customer app offline); 08 `/offline` row and F5; guide 06 (coverage, device checks).
> - **Service worker** (`app/sw.ts`, `lib/offline/sw-cache.ts`):
>   - Network-only for `/api/*` and the pages under `/{locale}/app`, `/partner`, `/admin`, `/login`, `/track`; offline, a page falls back to the precached `/offline` in the URL's language.
>   - On activate it deletes the private entries an older worker left in `pages`, `pages-rsc`, `pages-rsc-prefetch`, `others` and `apis`.
> - **The copy on the phone** (`lib/offline/bookings.ts`, `localStorage`):
>   - Home (the open booking), My bookings (what the tab shows) and the booking detail save service, code, status, date + slot. The detail adds the address and the technician's name and number while it shows them.
>   - A list keeps the detail saved earlier; a finished booking keeps none. When the page shows all active bookings (Active tab's only page; home with no open booking), a saved active booking not among them is dropped.
>   - Up to 20 bookings, each for 30 days. A different customer signing in replaces it and the start codes; signing out clears both.
>   - `RememberBookings` (renders nothing) does the saving after the page loads.
> - **Offline page:** "Try again" reloads the page that was asked for (the service worker shows this page in its place; the URL stays). Once the connection is back it reloads by itself; on `/offline` itself it opens the home page. Below it, `OfflineBookings` lists:
>   - **Active bookings**, soonest first: service, status, booking ID, date + slot, address, the technician with Call, and the start code;
>   - start codes with no saved booking, as before;
>   - **Recent bookings** (latest 5 finished);
>   - "Saved on this phone {time}. It may have changed since."
>   - The body text now says the page reloads itself, since old pages are no longer kept.
> - **Actions while offline** (Next's `useOffline`; `experimental.useOffline` was already on):
>   - Disabled: Cancel / Reschedule and their confirms, Approve / Reject estimate, Confirm booking, Submit rating; partner Online switch, offer Accept / Decline, Start journey / Arrived / Enter code / start-code submit, Send estimate, Revise estimate, Collect payment.
>   - The global banner ("You are offline. Some actions are paused until you reconnect.") is the message. When the connection comes back it refreshes the open page.
>   - Other forms (profile, addresses, onboarding, admin) keep Next's behaviour: the request waits and is sent once the connection is back.
> - **Not done, on purpose:** the partner app keeps nothing on the phone (a job holds the customer's address and number).
> - **Tests:**
>   - Unit: `lib/offline/bookings.test.ts`, `lib/offline/sw-cache.test.ts`, `components/offline/*.test.tsx` (the offline list, saving, Try again), `components/shared/offline-banner.test.tsx`, and an offline case in the rating form's test. All are in the 100% coverage gate.
>   - E2E `offline.spec.ts` (phone): assigned booking opened once → network off on the booking page (banner, Cancel / Reschedule disabled) → `/en/app` in airplane mode shows the booking, address, Call and start code with the URL kept → the same in Hindi → back online the asked-for page loads by itself → no private entry in the service worker's caches → sign-out clears the copy.
>   - Later fix (CI run 47849216937): each offline address is opened in a fresh tab. A `page.goto` on an open tab could race Next's router there, which on unload gives up a request still waiting for the network and loads that URL in full instead.
>   - `customer-technician.spec.ts`: the offline checks now read the booking's card.
> - **Totals:** lint, typecheck, i18n (1484 keys); unit 587 (coverage 100%); `test:db` 34 files / 313; both builds. E2E on CI's browser: offline, customer technician, booking status, my bookings, customer home, smoke, booking flow, reviews, profile, journey tracker, push, M2 job loop, partner job / offer / home / estimate / payment / app, auto-dispatch, booking step 1, notifications — 82 passed (27 are the usual "run once" skips).
> - **Owner:** after deploying, do guide 06 §5 "Offline" on a real phone (airplane mode from the home-screen icon). The first visit after the deploy installs the new service worker, which also clears what the old one cached.

---

### ~~P6-T09 · Pilot readiness gate~~ → moved to **P7-T10** (ADR-010: online payment is required at the pilot)

---

### [ ] P6-T10 · SMS status updates (customers without the app) · `M`
**Steps:**
- Owner: register DLT **transactional** templates (booking confirmed with link, technician assigned with name + phone, on the way, start OTP, completed with amount, warranty re-visit approved).
- `lib/sms` (server-only): `sendTemplate(phone, templateId, vars)` via MSG91.
- Rules:
  - Send SMS when the booking `source` ≠ `app`, **or** when the customer has no active push subscription.
  - Never send both SMS and push for the same event (cost).
  - Admin can resend from the booking detail.
- Log every SMS in `booking_events` (`sms_sent`, template key, no message body).
- Partner welcome SMS after assisted onboarding (P3-T14): "Welcome to GharCare Partner — log in with this number: <link>" (its own DLT template), sent when staff submit the application.

**Done when:**
- [ ] A phone-booked test customer receives the right SMS at each step on staging; costs are visible per month in the admin report

**Depends on:** P6-T03, P2-T14 · **Refs:** FR-C-26, ADR-019

> **Built (2026-12-07). The "Done when" is a staging check by the owner (guide 06 §5), once the DLT templates are approved and their MSG91 ids are in the env:**
> - **Spec:**
>   - 05 §3.1 (new): who gets an SMS, the template table (suggested DLT text and variable names), the API, env, retry and cost.
>   - ADR-032:
>     - One channel per event, decided when the event is written.
>     - `sms_messages` as the outbox and log.
>     - The start code goes in the assignment SMS, not a sixth template.
>   - Also updated:
>     - 06 §11 and §13;
>     - 03: `sms_messages`, `sms_status`, `sms_sent` (internal), the cron row, the settings;
>     - 09 §4 / §6.1 / §6.8 and 08 (admin rows);
>     - guides 01 (env), 06 (SMS in tests, device steps) and 07 (env);
>     - `.env.example`.
> - **Changes to the steps above:**
>   - Five templates, not six:
>     - booking confirmed (with the track link);
>     - technician assigned, with the name, number **and start code**;
>     - on the way;
>     - job done (with the amount);
>     - partner welcome.
>   - The warranty re-visit SMS moves to P8-T13, which builds re-visits.
>   - Each SMS is logged in `sms_messages`, and also as the `sms_sent` booking event (template and row id, no text). The partner welcome has no booking, and failed SMS need retries, so the event alone wasn't enough.
>   - **Costs:** a monthly table on the admin dashboard (SMS sent × the new `sms_price_paise` setting). There is no separate admin report page yet.
> - **Rules** (`lib/sms/templates.ts`, `notifyBookingEvent`):
>   - The customer gets the SMS **instead of** the push when the booking's `source ≠ app`, or they have no customer-app push subscription.
>   - It only applies while `sms_status_updates_enabled` is on (new setting, Settings → SMS) and the template is set up. Otherwise the push goes as before.
>   - The notification row stays, with `push_status = skipped`.
> - **Sending** (`lib/sms/msg91.ts`, `lib/services/sms.ts`):
>   - MSG91 Flow API (`POST control.msg91.com/api/v5/flow`, header `authkey`). The body format came from MSG91's docs pages through a search, because the docs site renders client-side. The owner should compare it with the dashboard's sample.
>   - **Env:** `MSG91_AUTH_KEY` and `MSG91_TEMPLATE_<KEY>` (optional `_HI`), read at request time.
>   - **Variables:** filled from the booking when sent, in plain ASCII, ≤ 30 characters.
>   - **When:** after commit (`afterCommit` → `after()`).
>   - **Retry:** the `send-pending-push` cron also retries SMS (pending 1 min / failed 2 min, < 3 tries, ≤ 12 h). It skips "on the way" after 30 min and cancelled bookings.
>   - **Partner welcome:** sent when staff submit an assisted application for the first time (`submitMechanicApplication` with `onBehalfOf`, from draft).
> - **Staff:**
>   - **Booking page:** an "SMS to the customer" panel (`components/admin/booking-sms.tsx`). Staff pick a message that fits the status and press Send SMS again (`resendBookingSms`). It is audit-logged (`booking.sms_resend`), refused within a minute of the same one (`SMS_RECENTLY_SENT`), and says when SMS isn't set up.
>   - **Timeline:** shows "SMS sent" with the template.
>   - **Dashboard:** an "SMS sent" table for 6 months (India time) with the estimated cost (`lib/data/sms.ts`). `sms_sent` is left out of Recent activity.
> - **Migration:** `0020_sms_messages`.
> - **Tests:**
>   - **Unit:** `lib/sms/*.test.ts` (rules, formatting, config, MSG91 request and errors) and `booking-sms.test.tsx`, all added to the 100% coverage gate.
>   - **`tests/db/340-sms.test.ts` (15):**
>     - a phone booking through the real services (assigned with the code, on the way, done; no push; events without text);
>     - booking confirmed with the link;
>     - the Hindi template;
>     - app customers with and without push;
>     - WhatsApp bookings with push;
>     - setting off and template missing (push as before);
>     - steps with no SMS;
>     - failure → retry → 3-try limit;
>     - a crash after commit → the cron sends once;
>     - too late, cancelled, not configured, unknown template, missing values;
>     - staff resend rules and audit;
>     - the monthly count across the India month boundary.
>   - **Partner welcome:** checked in `220-assisted-onboarding.test.ts`.
>   - **`pnpm test:db`:** runs with SMS off.
>   - **E2E:** `sms.spec.ts`: the timeline entry, the "not set up" panel, the dashboard count matching MySQL, Settings → SMS.
>   - **Totals:**
>     - unit: 619 tests, coverage 100%;
>     - `test:db`: 35 files / 328 tests;
>     - both builds pass (the first no-DB build failed only on fetching Google Fonts, and passed on rerun);
>     - e2e (SMS, admin dashboard / bookings / settings / assisted booking / onboarding, M2, notifications): 20 passed, 11 skipped. One flaky: `admin-onboard-partner`'s customer-number test timed out closing a browser context under local load, and passed on retry.
> - **Owner:**
>   1. Register the five DLT transactional templates (text and variables in 05 §3.1; `{#url#}` for links on the whitelisted domain).
>   2. Add them in MSG91 with those variable names.
>   3. Put the ids in hPanel env (`MSG91_TEMPLATE_…`, Hindi optional) with `MSG91_AUTH_KEY`.
>   4. Set Settings → SMS → price.
>   5. Run `pnpm db:migrate` (0020) on staging/prod.
>   6. Do the guide 06 §5 "Status SMS" checks.
>   - The track link opens `/track`, which P6-T11 builds next.

---

### [x] P6-T11 · Public "Track booking" page (no login) · `S`
**Steps:**
- `/track`: booking code + phone number → `lib/data/publicTracking.ts` `trackBooking(code, phone)` (no session; matches both code and phone). It returns only status, slot, technician first name and an ETA band ("~15–20 min"); never the address, OTP or live map.
- Rate limit (5 tries / 15 min / IP + per code); generic error messages (don't reveal whether a code exists). Linked from SMS updates and the footer.

**Done when:**
- [x] A correct code + phone shows status; a wrong phone shows a generic error; the rate limit works (test)

**Depends on:** P6-T10 · **Refs:** FR-C-27

> **Done (2026-12-07):**
> - **Spec:**
>   - 08 `/track` row (as built);
>   - 01 FR-C-27 (the limit is per IP **and** per booking ID, wrong tries only);
>   - 03: §3a public read of `bookings`, `rate_limit` keys;
>   - 07 §7 (ETA band only, never the position);
>   - guide 06 (tests and the device check).
> - **Changes to the steps above:**
>   - The file is `lib/data/public-tracking.ts` (the codebase's kebab-case).
>   - Only **wrong** tries count against the limit (a right answer gives its try back), so a customer checking again and again is never locked out.
>   - The limit is kept in MySQL (the existing `rate_limit` table, keys `track:ip:…` / `track:code:…`) rather than in memory, so a restart or a second Node process doesn't reset it.
> - **Lookup** (`trackBooking`):
>   - No session. The ID is normalised (`gc2612-00042` → `GC2612-00042`) and the phone accepted as `+91…`, `0…` or with spaces. Both must match.
>   - A wrong pair → one `NOT_FOUND`, whether or not the ID exists.
>   - A malformed ID or phone → `VALIDATION`, not counted.
>   - **Answer:** code, status, date, slot, the technician's first name, and an ETA band (`lib/tracking/public.ts`). The band is only while `on_the_way` with a point under 5 min old: "under 5 min" / "about 15–20 min" / "more than an hour", from the straight line to the home.
> - **Rate limit:** each try is counted atomically and reads its own number (`LAST_INSERT_ID`, like the booking-code counter). So 12 parallel wrong tries let exactly 5 through. A sixth wrong try, and then even a right one, is refused for the rest of the 15-minute window.
> - **Page** (`app/[locale]/(marketing)/track`):
>   - Static page. The form is a Server Action (`lib/actions/track.ts`), so the phone number is never in a URL.
>   - `?code=` from the SMS link fills in the ID (read in the browser under Suspense). `/track?code=…` without a locale redirects with the query kept.
>   - **Answer card:** status chip, visit, technician, ETA, **Check again**, and a login link for the start code and details.
>   - **Links:** the footer (Help → Track booking) and the sitemap. The service worker already never caches `/track` (ADR-031).
> - **Tests:**
>   - **Unit:** `lib/tracking/public.test.ts` and `components/track/track-form.test.tsx`, added to the 100% coverage gate.
>   - **`tests/db/350-public-tracking.test.ts` (9):**
>     - the answer holds nothing private;
>     - phone forms;
>     - ETA fresh / stale / no pin;
>     - generic NOT_FOUND;
>     - VALIDATION not counted;
>     - per-IP limit and window end;
>     - per-code limit across IPs;
>     - right answers not counted;
>     - parallel tries.
>   - **E2E:** `track.spec.ts`: footer link, the SMS link filling the ID, wrong phone, right phone, nothing private, the phone not in the URL, Hindi.
>   - **Totals:**
>     - unit: 634 tests, coverage 100%;
>     - `test:db`: 36 files / 337 tests;
>     - both builds pass (`/en/track` is static);
>     - e2e (track, SMS, offline, smoke, support): 20 passed, 6 skipped.

---

### [x] P6-T12 · Top navigation loader · `S`
Owner request (2026-12-06): a loading bar at the top of every screen, so a slow page change visibly does something.
**Steps:**
- `TopLoader` in the root layout (guides/03 §6): internal link taps start it, the new page finishing (history push/replace, back/forward) completes it. No new dependency.

**Done when:**
- [x] It shows on slow page changes in the website, customer, partner and admin apps, and not on instant ones, new tabs, downloads or other sites

> **Built (2026-12-06):**
> - `components/shared/top-loader.tsx` in the root layout (`app/[locale]/layout.tsx`), so every screen has it. A click listener in the capture phase (Next's `<Link>` cancels the default before it bubbles) starts it for plain left clicks on links to another page of this site; the router's `history.pushState` / `replaceState` (wrapped, then passed on) and back/forward finish it.
> - `lib/navigation/top-loader.ts`: which clicks count (no new tabs, downloads, `/api/`, other sites, tel:/mailto:, `#` jumps, the page you are on, modifier keys) and the bar itself — hidden for changes under 150 ms, creeps to at most 90 %, fills and fades in 250 ms, gives up after 10 s. 3 px orange-500, `aria-hidden`, no animation with reduced motion. No new dependency.
> - **Tests:** unit `top-loader.test.ts` + `top-loader.test.tsx` (in the 100% coverage gate); e2e `top-loader.spec.ts` holds the router's `_rsc` requests back so the change is slow: the bar shows, the service page opens, the bar goes.
> - **Totals:** lint, typecheck, i18n, unit 500 (coverage 100%), both builds; e2e on CI's browser: top loader, smoke, booking flow, notifications, my bookings, login, admin dashboard, partner job — 55 passed.
> - Why the site felt slow (2026-12-06): the local `pnpm dev` server was answering 500 on every route (needs a restart), and dev mode compiles each page on first visit. The production build of the same code answered in 0.2–0.4 s on a first visit and ~15 ms after.
