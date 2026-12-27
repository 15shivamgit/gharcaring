# Phase 9 — Post-launch Growth (backlog)

**Goal:** remove the PWA's limits for mechanics and add growth features. Each epic below is **broken into small tasks (like Phases 0–8) at the start of the phase**, based on pilot feedback and data. The order is a suggestion; re-prioritise using real usage.

Source: `specs/PARKING-LOT.md`

---

### [ ] P9-E1 · Native partner app with background location (Capacitor) · `L`
**Why:** a PWA can't share location with the screen off or while Google Maps is open (`07-module-live-tracking §5`).
**Outline:**
- Capacitor Android project wrapping `/partner` (remote URL or static export).
- Background-geolocation plugin with a foreground-service notification; POST positions to the same `/api/bookings/[id]/location` endpoint (native HTTP keeps working in the background).
- Native push (FCM) for offers, with a loud alert sound.
- Google Play listing: background-location permission declaration + demo video, privacy policy, data-safety form.

**Exit:** a mechanic can navigate in Google Maps while the customer still sees live movement.

### [x] P9-E2 · WhatsApp notifications · `M`
- WhatsApp OTP came earlier, in P8-T16 (ADR-038).
- Meta-approved templates (booking confirmed, technician assigned, on the way, invoice) through MSG91 or the Meta Cloud API; only to users who opted in (`profiles.whatsapp_opt_in_at`, P8-T01, guides/05 §5.2); fallback order WhatsApp → push → SMS.
- Broken into tasks 2026-12-24: MSG91 (already used for SMS and the WhatsApp OTP), spec 05 §3.3.

#### [x] P9-T05 · WhatsApp booking updates for customers · `M`
**Steps:**
- Spec first (05 §3.3; 03 `sms_messages.channel` / `fallback_sms` + two settings; 09 §4 dashboard column).
- Migration: `sms_messages.channel` (`sms` | `whatsapp`) and `fallback_sms`.
- Settings `whatsapp_status_updates_enabled` (default off) and `whatsapp_price_paise` (draft 15). The Settings → SMS tab becomes "SMS & WhatsApp".
- `lib/sms/whatsapp-updates.ts`: config from `MSG91_WHATSAPP_TEMPLATE_<KEY>` (+ `_HI`), the ordered body values, and the send.
- `notifyBookingEvent`: an opted-in customer gets a WhatsApp row for the five updates; it replaces the SMS (`fallback_sms` = they would have got it); push unchanged.
- Sending: the same claim and retry; a refused WhatsApp with `fallback_sms` sends the SMS at once; the booking event `whatsapp_sent`.
- Dashboard WhatsApp column; SMS health and the SMS report count SMS only.

**Done when:**
- [x] An opted-in customer gets the WhatsApp update (MSG91 stubbed) and no SMS; when MSG91 refuses it, the SMS goes instead; with the setting off, nothing changes
- [x] Unit (100 %) and DB tests; browser-checked (settings, dashboard, staff timeline)

**Depends on:** P8-T01, P8-T16

_Done 2026-12-24: migration 0057 (`sms_messages.channel`, `fallback_sms`); `lib/sms/whatsapp-updates.ts`; Settings → **SMS & WhatsApp** → "WhatsApp updates to customers" (off) and the price of one (draft ₹0.15); the dashboard table has a WhatsApp column; the staff timeline shows "WhatsApp sent". Owner: run `pnpm db:migrate` (0057); in MSG91 → WhatsApp create the five **Utility** templates of 05 §3.3 (variables in that order, a Hindi translation if wanted), wait for Meta's approval, set `MSG91_WHATSAPP_TEMPLATE_<KEY>` (+ `_HI`) on the server (the number is the OTP's `MSG91_WHATSAPP_NUMBER`), send one test, then switch the setting on. Delivery reports are not tracked yet._

#### [x] P9-T06 · WhatsApp job updates for partners · `S`
**Steps:**
- Spec first (05 §3.3 Partners; 03 setting + template values).
- Partners who ticked "Also send my job updates on WhatsApp": job assigned by staff, job rescheduled, job cancelled or given to another technician (not offers: they expire in seconds and stay push only). In addition to the push; no SMS.
- Setting `whatsapp_partner_updates_enabled` (default off); three templates `PARTNER_JOB_*` (+ `_HI`); the same outbox. Assigned/rescheduled are skipped when the job is no longer theirs.
- Staff timeline names the partner templates.

**Done when:**
- [x] An opted-in technician gets the WhatsApp message for each of the three (MSG91 stubbed), the push still goes, and nothing with the setting off or without opt-in
- [x] Unit (100 %) and DB tests; browser-checked (settings, timeline)

**Depends on:** P9-T05

_Done 2026-12-24: Settings → SMS & WhatsApp → "WhatsApp job updates to partners" (`whatsapp_partner_updates_enabled`, off). Templates `PARTNER_JOB_ASSIGNED`, `PARTNER_JOB_RESCHEDULED`, `PARTNER_JOB_CANCELLED` (05 §3.3; `job_removed` uses the cancelled one); the staff timeline names them. No migration. Owner: create the three Utility templates in MSG91 (Hindi translation recommended), set `MSG91_WHATSAPP_TEMPLATE_PARTNER_JOB_*` (+ `_HI`), send a test, then switch it on. P9-E2 complete._

### [ ] P9-E3 · Masked calling · `M`
- A virtual number bridge (e.g. Exotel) so the customer and mechanic don't see each other's real numbers. Active only during the booking window.

### [x] P9-E4 · AMC / subscription plans · `L`
- Plans (e.g. "AC care: 2 services/year"), purchase via Razorpay subscriptions or one-time payment, auto-created bookings and reminders, plan management in admin.
- Broken into tasks 2026-12-24 after the owner's choices (ADR-041): paid once, visit fee waived, the customer books each visit after a reminder, a fixed technician pay per visit. Spec 06 §18.

#### [x] P9-T07 · Plans in Admin · `M`
**Steps:**
- Spec first (06 §18.1; 03 `plans`; 09 Admin → Plans; permission `plan.manage`).
- `plans` table + migration. `savePlan` service (validation, `PLAN_MARGIN`, audit). Admin → Plans list (with margin) and new/edit form. Nav entry.
- Seed two DRAFT plans, switched off.

**Done when:**
- [x] Staff with `plan.manage` create and edit plans; others can't see the page; a negative margin is refused
- [x] Unit (100 %), DB and e2e tests; browser-checked

_Done 2026-12-24: Admin → Plans (`plan.manage`: super admin, ops manager; granted in migration 0058) with the list, new/edit form and "GharCare keeps" shown as it is typed; `PLAN_MARGIN` refuses a plan that loses money; every save is audited; no delete (switch off). Customers can't buy plans yet (P9-T08). Owner: run `pnpm db:migrate` (0058) and `pnpm db:seed` on production — it adds the DRAFT "AC Care" and "RO Care" plans, off; set real prices before switching them on._

#### [x] P9-T08 · Buying a plan · `L`
- Customer: the plans list, pick an address, Razorpay Checkout for the plan (order, confirm, webhook), My plans with a receipt. Staff: sell by phone (UPI / cash). `customer_plans` with a snapshot. Spec 06 §18.2 first.

**Steps:**
- Spec first (06 §18.2 detailed; 03 `customer_plans`; 08 `/plans`, `/app/plans…`; 09 `plan.sell` + customer Plans tab).
- Migration (table, `plan.sell` grants). `lib/plans/dates` (end day). Services `startPlanPurchase` / `confirmPlanPurchase` / `sellPlan`; the webhook finds plan orders.
- Customer `/app/plans`, buy page with Checkout, receipt; Home card, Profile link. Public `/plans` (cached, `plans` tag) + sitemap. Admin customer **Plans** tab with Sell a plan.

**Done when:**
- [x] A customer buys a plan online (Checkout or only the webhook) and sees its receipt; staff sell one by UPI / cash; each check of 06 §18.2 fails with its error
- [x] Unit (100 %), DB and e2e tests; browser-checked on phone and desktop

**Depends on:** P9-T07

_Done 2026-12-25: Care plans at `/app/plans` (Home card, Profile → My plans), buy page with Razorpay Checkout (order note `customer_plan_id`, webhook activates when the phone never hears back), receipt `GCP-…` (not a tax invoice); public `/plans` (cached, tag `plans`, in the sitemap only while a plan is on; reserved slug). Staff with `plan.sell` (super admin, ops manager, ops agent; their cities) sell by UPI / cash on the customer's Plans tab, audited. Activation locks the customer first; a payment that arrives when the home already has that plan is kept as `cancelled` "Refund due" (the owner refunds in Razorpay). Migration 0059. Owner: run `pnpm db:migrate` (0059) on production; plans stay off until real prices are set; refunds through the Razorpay dashboard._

#### [x] P9-T09 · Booking a plan visit · `M`
- The wizard's "Use my plan — no visit fee", `bookings.customer_plan_id`, a visit used / given back on cancel, the `plan_visit` ledger credit, staff phone bookings. Spec 06 §18.3 first.
- Owner (2026-12-25): a late cancel gives the visit back and the late fee applies; a visit with nothing to repair closes with **Finish visit — nothing to repair**.

**Steps:**
- Spec first (06 §18.3 detailed, §7/§8/§10; 03 `bookings.customer_plan_id`, `plan_visit`, services; 08 + 09 rows).
- Migration 0060 (column + index, ledger enum). `usablePlan` / `planVisitReturns` rules. `insertBookingTx` (lock, checks, visit +1), `cancelBooking` (visit back), `rescheduleBooking` (end day), `finishPlanVisit`, `postJobLedger` `plan_visit`, earnings, invoice text.
- Wizard step 3 choice, staff phone booking checkbox, plan receipt **Book a visit**; the plan visit shown on the customer, partner (offer, job, estimate builder, earnings) and admin screens; bookings CSV column.

**Done when:**
- [x] A customer books a plan visit (₹0 visit fee, no coupon), cancelling gives it back, a ₹0 visit is finished with nothing to repair and the partner gets the plan pay; staff book one by phone; each check of 06 §18.3 fails with its error
- [x] Unit (100 %), DB and e2e tests; browser-checked on phone and desktop

**Depends on:** P9-T08

_Done 2026-12-25: step 3 of the wizard offers "Use my plan — no visit fee" for the chosen home (on by default; hides the coupon, keeps the days up to the plan's last day); the plan receipt has **Book a visit**; staff phone booking has a "Use plan" checkbox. `bookings.customer_plan_id` (migration 0060, FK restrict, index; ledger enum `plan_visit`). A visit is used at booking with the plan row locked after the customer and their bookings (`PLAN_NOT_USABLE` / `PLAN_NO_VISITS` / `PLAN_AFTER_END` / `PLAN_WITH_COUPON`) and given back on a cancel before the start code (late fee still applies on the way). An unpaid late-cancel fee still rides on a plan visit. The technician sees the plan banner and pay (partners only, not once cancelled); **Finish visit — nothing to repair** (`finishPlanVisit`, inspecting → completed, cash / UPI) closes a visit with no repair. The ledger credits `plan_visit` (the purchase's technician pay, no commission) on every finished partner visit; the invoice's inspection line names the plan receipt; earnings, offer, estimate, admin booking (badge, timeline, amounts, cancel note) and the bookings CSV (`plan_receipt`) show it. Owner: run `pnpm db:migrate` (0060) on production._

#### [x] P9-T10 · Plan reminders, renewal and expiry · `S`
- Cron `plan-reminders`: visit due, renew 15 days before the end, expire after it. Admin → Plans totals. Spec 06 §18.4 first.
- Owner (2026-12-25): renew = buy the plan again once it has ended; reminders by in-app notification + push only.

**Steps:**
- Spec first (06 §18.4 detailed + §13 row; 03 columns + cron row; 08 receipt / Admin → Plans; guides/07 cron list).
- Migration 0061 (`visit_reminders_sent`, `end_reminded_at`). `lib/plans/reminders.ts` (due visit, ending window — pure). Notification types `plan_visit_due` / `plan_ending` / `plan_ended` (page = the plan's receipt), texts en + hi, template sample values.
- `runPlanReminders` (expire → ending → due; locked, re-read, paged, 60 s) + route `/api/cron/plan-reminders` + `CRON_JOBS`. Receipt **Buy again**; Admin → Plans totals.

**Done when:**
- [x] The cron expires an ended plan (and tells the customer while it is on sale), sends "ends soon" once 15 days before, and reminds each due visit once only while it isn't booked; a second run sends nothing; an ended plan's receipt offers Buy again; Admin → Plans shows sold, active, revenue and refund due
- [x] Unit (100 %), DB and e2e tests; browser-checked

**Depends on:** P9-T09

_Done 2026-12-25: cron `plan-reminders` (`/api/cron/plan-reminders`, daily 04:30 UTC = 10:00 IST) runs `runPlanReminders`: (1) an active plan past `ends_on` → `expired`, with `plan_ended` only while the plan is on sale and the home hasn't bought it again; (2) `plan_ending` once, 0–15 days before the last day ("{left} of {visits} visits left"); (3) `plan_visit_due` for the latest due visit (`starts_on + max(7, floor(k × L / visits))`) while it isn't booked, each visit once (`visit_reminders_sent`). Each plan in its own transaction (profile then plan locked, re-read), plans with nothing due skipped without one, pages of 200, 60 s. Blocked / deleted customers get nothing (reminder waits, plan still expires). Push topic = the customer plan, so two plans don't replace each other; a tap opens the plan's receipt. The ended receipt shows **Buy again** while the plan is on sale; Admin → Plans shows Sold, Active now, Revenue (before payment fees), Refund due and per-plan columns. Migration 0061 (`visit_reminders_sent`, `end_reminded_at`). Owner: run `pnpm db:migrate` (0061) on production and add the Hostinger cron `/api/cron/plan-reminders` (daily 04:30 UTC, with the cron secret). P9-E4 complete._

### [x] P9-E5 · Referrals & coupons · `M`
- Referral codes, first-booking discount, coupon engine (flat/percent, limits, expiry), abuse checks (one per phone/device).
- Owner chose it as the first Phase 9 feature (2026-12-23). Broken into tasks; spec 06 §17, ADR-040.

#### [x] P9-T01 · Coupons · `M`
**Steps:**
- Spec first (06 §17.1, 03 `coupons` + booking columns + `discount_credit`, 08, 09 permission `coupon.manage`, ADR-040).
- Migration; `lib/coupons/rules` (code rules, discount math); `checkCoupon` + apply inside `createBooking`; recompute on estimate approve / reject; release on cancel.
- Ledger `discount_credit` and commission on paid + discount; invoice "Discount" line.
- Wizard code field; discount on the customer's booking, receipt, estimate total, partner job page, admin booking; Admin → Coupons list + form.

**Done when:**
- [x] A customer applies a flat and a percent coupon, the bill and invoice show the discount, the partner's balance equals the no-coupon case; every check of 06 §17.1 fails with its error
- [x] Unit (100 %), DB and e2e tests; browser-checked on phone and desktop

_Done 2026-12-23: Admin → Coupons (`coupon.manage`: super admin, ops manager), wizard code box, discount on the booking, estimate, receipt, partner job, admin booking, invoice and GST export (`discount_inr`). A percent discount is whole rupees; "Pay online" is hidden below ₹1 due. Owner: run `pnpm db:migrate` (0054) on production, then add coupons in Admin → Coupons._

#### [x] P9-T02 · Referrals · `M`
**Steps:**
- Settings (`referral_*`), `profiles.referral_code`, `referrals`; `/app/refer` page with WhatsApp share; referral code in the wizard field; reward coupon when the referee's booking is paid; monthly cap; release on cancel.

**Done when:**
- [x] Friend A's code gives B ₹X off B's first booking; when it's paid A gets a reward coupon that works once; own code, a second referral and a non-first booking are refused; the cap stops rewards
- [x] Unit (100 %), DB and e2e tests; browser-checked

**Depends on:** P9-T01

> Done 2026-12-23: Profile → Refer a friend (`/app/refer`, REF code, Copy, WhatsApp share, rewards list); a REF code in the wizard's coupon field gives a flat snapshot and a pending `referrals` row; when the booking is paid the friend gets a one-use RW coupon (past the monthly cap the row is `capped`); a cancel deletes the pending row. Switched OFF by default and the amounts are DRAFT. Owner: run `pnpm db:migrate` on prod (0055), set the real amounts, then switch it on in Admin → Settings → Referrals. Local full `test:db` once timed out in `670-warranty-revisit` (local DB has 650+ old e2e bookings); it passes alone.

### [x] P9-E6 · Mechanic weekly schedule & slot capacity · `M`
- Mechanics set working days/hours; slots show availability per city based on capacity; dispatch respects schedules (FR-M-16).
- Broken into tasks 2026-12-23; spec 06 §3.1.

#### [x] P9-T03 · Weekly working slots · `M`
**Steps:**
- Spec first (03 `mechanic_weekly_off` + `setWeeklySchedule`, 06 §3.1 + §4 candidates + staff Assign / Offer, 08 `/partner/profile/schedule`, 09 picker + partner detail).
- Migration; `lib/mechanics/schedule.ts` (weekday of a date, form ↔ rows, summary); `setWeeklySchedule` + `getOwnWeeklyOff`.
- Partner Profile → **Working hours** grid (day × slot, Save); dispatch skips an off slot; staff Offer refuses it and staff Assign needs a reason (`MECHANIC_OFF_SCHEDULE`); the picker shows "Off this slot"; admin partner detail shows the working hours.

**Done when:**
- [x] A technician turns off Sunday and Monday 3–6 PM: a booking in those slots is never offered to them, staff see "Off this slot" and need a reason to assign; other slots work as before; with nothing saved every slot is on
- [x] Unit (100 %), DB and e2e tests; browser-checked on phone and desktop

_Done 2026-12-23: partner Profile → **Working hours** (`/partner/profile/schedule`, a toggle per day and slot, Day off / Work all day), `mechanic_weekly_off` (migration 0056). Dispatch skips an off slot; staff Offer refuses it and staff Assign needs a reason (`MECHANIC_OFF_SCHEDULE`); the picker shows "Off this slot"; the dispatch queue's picks leave them out; admin partner page shows the working hours. Nothing saved = every slot, so nothing changes for current technicians. Owner: run `pnpm db:migrate` (0056) on production. Also: the perf audit now budgets only scripts loaded by the load event (link prefetches are shown separately, guides/04 §3)._

#### [x] P9-T04 · Slot capacity per city · `M`
**Steps:**
- Spec first (06 §3.2, 03 setting + `rescheduleBooking`). Setting `slot_capacity_enabled` (default off). Per city, date, slot and service: technicians with the skill in that city who work that slot and are free, minus that service's unassigned bookings in that slot. 0 → the slot shows **Full** in the wizard and reschedule, and `createBooking` / `rescheduleBooking` answer `SLOT_FULL`; staff phone bookings can override.

**Done when:**
- [x] With capacity on, a slot fills up and shows Full; turning it off removes the limit
- [x] Unit (100 %), DB and e2e tests; browser-checked

**Depends on:** P9-T03

_Done 2026-12-24: Admin → Settings → Bookings & fees → **Limit bookings to free technicians** (`slot_capacity_enabled`, off by default). On: wizard step 3 and the reschedule sheet label a slot **Full** (a day with none open says "This day is full"), and `createBooking` / `rescheduleBooking` answer `SLOT_FULL`; staff phone bookings and warranty re-visits are not limited. Counting in `lib/bookings/capacity.ts` + `lib/data/slot-capacity.ts`. No migration. Owner: turn it on only after technicians have set their skills and working hours, otherwise a city shows every slot Full. P9-E6 complete._

### ~~P9-E7 · Customer app on Play Store (TWA)~~ → moved before the pilot as **P7-T11** (ADR-029)

### [ ] P9-E8 · Automated payouts · `M`
- RazorpayX UPI payouts or Razorpay Route linked accounts for weekly mechanic settlements, with reconciliation reports.

### [x] P9-E9 · In-app chat · `M`
- Customer ↔ mechanic chat per booking (polling on Hostinger; instant realtime is one of the triggers for the Supabase move in ADR-030), with photo sharing, available only during the booking window, and moderation tools.
- Owner's choices (2026-12-26, ADR-042): open from assignment until 24 h after completion / cancellation; photos allowed; staff read the chat and can hide a message. Spec 06 §19.

#### [x] P9-T11 · Chat messages (text) · `M`
- `booking_messages` + `booking_chat_reads`; `sendChatMessage`; the polled read route; the chat panel on the customer booking page and the partner job page; unread badge; `chat_message` / `job_chat_message` notifications. Spec 06 §19.1–19.3.

**Steps:**
- Spec first (06 §19, ADR-042, 03 tables + service row, 08 rows; privacy policy text mentions the chat).
- Migration 0062. `lib/bookings/chat-rules.ts` (pure window rules). Service `sendChatMessage`; data `listChatMessages` / `chatUnreadCount`; `GET /api/bookings/[id]/chat` (and `?unread=1` for the badge).
- Client chat panel (poller, optimistic send with retry, Enter rules, day lines), on both pages (`?chat=1` opens it). Notification types `chat_message` + `job_chat_message` (topic per booking, one unread row).

**Done when:**
- [x] The customer and the assigned technician exchange messages (each sees the other's within a few seconds, with an unread badge and a push); a double tap stores one message; outside the window, another booking, another technician, a blocked customer and the rate limits are refused with their errors; after 24 h the chat is read-only
- [x] Unit (100 %), DB and e2e tests; browser-checked on phone and desktop

Done 2026-12-26: migration `0062_booking_chat`; `lib/bookings/chat-rules.ts`, `lib/services/chat.ts` (`sendChatMessage` / `readChat` / `chatUnread`; ids always grow within a booking so the poll never skips one), `GET /api/bookings/[id]/chat` (+ `?unread=1` for the badge, instead of the status poll — spec updated), `ChatButton` + `ChatThread` on `/app/bookings/[id]` (technician card) and `/partner/jobs/[id]` (next to Call); notices `chat_message` / `job_chat_message` (topic `c` + booking, one unread row, not templates); privacy policy lists chat messages (180 days — the cleanup comes in P9-T13). Tests: `tests/db/800-chat`, `tests/e2e/chat.spec.ts`.

#### [x] P9-T12 · Photos in chat · `S`
- One photo per message (browser-compressed, `files` kind `chat_photo`), shown as a thumbnail; read rules for both parties and staff. Spec 06 §19.4.

**Done when:**
- [x] Each side sends a photo and sees the other's; a stranger, a previous technician and a too-big / wrong file are refused; the 20-photo cap holds
- [x] Unit (100 %), DB and e2e tests; browser-checked

**Depends on:** P9-T11

Done 2026-12-27: migration `0063_chat_photos` (`files.kind` + `chat_photo`; `booking_messages.photo_file_id` unique → files restrict, `photo_width` / `photo_height` from the header so the thumbnail keeps its space). `sendChatPhoto` + `sendChatPhotoAction(formData)`: bytes checked again (≤ 400 KB, WebP/JPEG by magic bytes, sides 1–1600 px), party / client id / window before the file is written, then one transaction shared with `sendChatMessage` (20 photos per booking → `LIMIT_REACHED` "photos"); a failed transaction or a reused client id removes the written file. Read rule `chat_photo` in `canReadFile` with no uploader shortcut (a previous technician can't open even their own). Panel: camera button, picked photo with ×, optional words, the phone's copy shown at once and kept after it is stored (no second download), a full-size viewer on the page (not a new tab: an iPhone app has no sign-in in the browser; its `close` doesn't reach the chat panel). Notice body "📷 Photo" without words. Privacy policy now says "chat messages and photos". Tests: `tests/db/800-chat` (4 new), `tests/e2e/chat.spec.ts` (photos both ways).

#### [x] P9-T13 · Chat for staff: read, hide, report, retention · `M`
- Admin booking page Chat card (audited view); hide / unhide with a reason (`chat.moderate`); Report from the app → dashboard Needs attention; cron `chat-cleanup` (180 days) and erasure. Spec 06 §19.5.

**Done when:**
- [x] Staff read a chat (audited), hide a message (both parties see "removed") and unhide it; a reported message shows on the dashboard; the cron deletes old chats and an erased account's messages are gone
- [x] Unit (100 %), DB and e2e tests; browser-checked

**Depends on:** P9-T12

Done 2026-12-27: migration `0064_chat_moderation` (`booking_messages` + hidden / reported / report checked / deleted / changed columns; `chat.moderate` for super admin, ops manager and support agent). `lib/services/chat-moderation.ts`: `openBookingChat` (audit `chat.view` once per person, booking and India day), `hideChatMessage`, `showChatMessage`, `checkChatReport`; `reportChatMessage` in `lib/services/chat.ts`; `lib/services/chat-cleanup.ts`: `cleanUpChats` (cron `/api/cron/chat-cleanup`, daily 20:45 UTC) and `eraseChatMessages` (called by the account erasure). The poll also sends `since` (the last answer's `rev`), so an open panel learns of a hidden, shown or deleted message. Screens: a flag beside each message of the other side → **Report this message** sheet; a Chat card on `/admin/bookings/[id]`, closed until **Read the chat**; **Reported chat messages** in the dashboard's Needs attention. A hidden photo is served to staff only. The data export has the person's own messages, and their chat notifications without the other side's words. Both terms texts have a line on the chat (draft legal text).
**Bug from P9-T11, fixed:** a message of the other side stored just before one I sent was never shown or counted as unread until the panel was opened again (the poll asked for messages after my own, and sending moved my read mark). Only polls move the panel's place now, and sending leaves the read mark alone.
Tests: `tests/db/810-chat-moderation` (new), `800-chat`, `520-account-deletion`, `tests/e2e/chat.spec.ts` (report → dashboard → read → hide → show again → cron, with axe on the sheet, the panel and the staff card).

#### [x] P9-T14 · Block in chat (needed for the Play Store) · `M`
- Google Play's user-content policy asks every app with a one-to-one chat for a way to **block the other person** inside the app (docs/store/play-listing.md §4). Found while writing P9-T13; the website and PWA don't need it, the two Play apps do.
- **Owner's choice (2026-12-27):** a block closes the chat for both, also in later bookings, **and** the two aren't matched again until the one who blocked undoes it. Staff can still assign by hand; the running job, calls and the start code go on. Spec 06 §19.6.
- `chat_blocks` (one row per pair and side), `setChatBlock` / `removeOwnChatBlock`; the chat, dispatch, staff Offer / Assign and the dispatch queue look at it; **Block** in the panel, **Blocked in chat** in both profiles and on the admin booking page; erasure, export, policy and terms.

**Done when:**
- [x] The customer or the technician blocks the other in the chat (clearly labelled); neither can send until it is undone by the one who blocked; staff see who blocked whom
- [x] While it stands the two aren't matched: dispatch passes the pair over, an offer made before can't be accepted, staff need a reason to assign
- [x] Unit (100 %), DB and e2e tests; browser-checked; docs/store/play-listing.md §4 updated

**Depends on:** P9-T13, the owner's choice

Done 2026-12-27: migration `0066_chat_blocks` (one row per customer, technician and side; erased with either account, kept without its booking). `lib/services/chat-block.ts`: `setChatBlock` (from the chat; the customer's page sends the assignment it shows, so a block never falls on a technician who has just replaced the one they mean) and `removeOwnChatBlock` (from the profile). `lib/data/chat-blocks.ts` holds the reads. A block closes the chat in `lib/services/chat.ts`; the pair is left out in `findNearbyMechanics` and the queue's "Offer to…", an open offer can't be accepted (`offer_withdrawn`, reason `chat_blocked`), staff Offer answers `PAIR_BLOCKED` and Assign wants a reason. Only the one who blocked is told (`blockedByMe`); the other side just sees "Chat closed".
Screens: **Block** under the chat's title → a sheet that says what happens; "You blocked Raju…" with **Unblock** in place of the box; **Blocked in chat** in both profiles, only when there is someone; who blocked whom on `/admin/bookings/[id]`, and a **Blocked in chat** mark in its assign list. The assign sheet now also shows the reason box when the server refuses for something that changed after the list was loaded. Data export: the blocks the person made. Both policy and terms texts have a line on it (draft legal text).
Tests: `tests/db/830-chat-block` (new), `250-dispatch`, `400-dispatch-queue`, `520-account-deletion`, `tests/e2e/chat-block.spec.ts` (new: the customer blocks → staff assign with a reason → undone in the profile; a technician blocks and undoes it in the chat; axe on each screen). P9-E9 complete.

### [ ] P9-E10 · Google Maps provider · `M`
- Add `lib/maps/google.ts` behind the existing provider interface (ADR-006): Places Autocomplete (New), Geocoding, Routes, and optionally Map Tiles.
- A config switch per capability, e.g. Ola tiles + Google autocomplete.
- Pull this earlier if the ADR-006 switch triggers fire (`maps_lookup_failed` > 15%, complaints).

---

**How to start this phase:** review pilot metrics (`00-overview §6`), support tickets and mechanic feedback. Pick the top 2 epics, write their module specs (`specs/09-module-*.md`), then create `tasks/phase-9.md` sub-tasks in the same format as earlier phases.
