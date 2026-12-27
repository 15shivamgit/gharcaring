# Phase 7 — Online Payments, Invoices & Mechanic Earnings (→ Pilot)

**Goal:** at completion, customers choose **Cash, UPI or Online (Razorpay)** and can download an invoice. Mechanics see their earnings, and admins manage payouts. After this phase (+ L1–L3), we **launch the pilot** in Begusarai.
**Milestone:** M3 — Pilot-ready · **Estimate:** 8–10 days
**Specs:** FR-C-18 (online), FR-C-20 · FR-M-14 · FR-D-11 · `02-architecture §6.5` · `05-external-services §6` · ADR-010, ADR-012
**Prerequisite (owner):** Razorpay account + KYC approved (**started in Phase 0**, P0-T11). Use test mode until then.

---

### [x] P7-T01 · Payments provider layer · `S`
**Steps:**
- `lib/payments/provider.ts` interface: `createOrder(bookingId)`, `verifyPayment(payload)`, `refund(paymentId, amount)`; Razorpay implementation (server-only).
- Env keys (test mode for staging).

**Done when:**
- [x] Unit tests for signature verification (known test vectors)

**Depends on:** — · **Refs:** 05-external-services §6

> **Done 2026-12-10.**
> - **Spec first:** 05 §6.1 "How P7-T01 builds the provider layer". `createOrder` takes `{ bookingId, amountPaise }`: the caller (P7-T02's service) reads the amount from the database; the provider never sees a client amount.
> - **Code (`lib/payments/`, no SDK, no new package):**
>   - `config.ts`: `RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET` (well-formed) → on, else off (cash / UPI only); `RAZORPAY_WEBHOOK_SECRET` optional (unset → webhooks refused).
>   - **Live keys need `NODE_ENV=production` and `RAZORPAY_LIVE=on`.** `NODE_ENV` alone isn't enough: a laptop's `pnpm start` (and the e2e server) runs as production and reads `.env.local`.
>   - `signature.ts`: HMAC-SHA256 hex, constant-time compare; payment = `order_id|payment_id` with the key secret, webhook = the raw body with the webhook secret.
>   - `razorpay.ts`: orders (`receipt` = booking id, `booking_id` note always kept, 15-note / 256-character limits, ₹1 – ₹5,00,000 whole paise, the answer must be an `order_` id with the same amount in INR) and normal-speed refunds (`rfnd_` id, same amount, pending / processed / failed) over REST with Basic auth; 15 s timeout; never throws, answers short codes (`timeout`, `network`, `http_<status>`, `bad_response`, `invalid_*`); never logs keys or notes.
>   - `provider.ts`: the `PaymentsProvider` interface and `getPaymentsProvider()` (null when off).
> - **Tests:** 19 new, 100% coverage of `lib/payments/*.ts` (added to the coverage list). Signature checks use **Razorpay's own published vectors**, checked locally before use: razorpay-node `test/utils/razorpay-utils.spec.js` (payment `order_IEIaMR65cu6nz3|pay_IH4NVgf4Dreq1l`, webhook `{"a":1,"b":2,"c":{"d":3}}` with `123456`) and razorpay-python `test_verify_payment_signature`. Also RFC 4231 case 2 for the HMAC itself. They cover wrong, swapped, re-serialised and junk inputs. Orders and refunds are tested with a fake `fetch`: body, auth header, limits, odd answers, HTTP errors, timeout, offline.
> - **Docs:** `.env.example` and guides/01 explain test keys only outside production and `RAZORPAY_LIVE`.
> - **No UI yet**, so no e2e (Pay online comes with P7-T02).

---

### [~] P7-T02 · Pay online (customer) · `M`
**Steps:**
- "Pay ₹X online" on the booking detail when `completed` + unpaid (and optionally on estimate approval if the business wants prepayment — default no).
- The server action creates a Razorpay order with the **amount from the DB** (`total_due_paise`), stores a `payments` row (`created`), and returns the order id.
- Load Razorpay Checkout lazily (`next/script`, only on click). On success, the server verifies the signature and marks `captured` (pending webhook confirmation).
- Cash/UPI-to-mechanic remains available.

**Done when:**
- [~] Test-mode UPI and card payments mark the booking paid; a tampered amount fails verification — *the whole flow passes against a fake Razorpay (unit, DB and e2e), and tampering is refused in all three. Still to do: one payment by hand with Razorpay's own test UPI ID and test card. That needs real `rzp_test_` keys in `web/.env.local`, and that file still has a live key (so payments are off locally).*

**Depends on:** P7-T01, P3-T10 · **Refs:** 02-architecture §6.5

> **Done 2026-12-11 (except the manual test-mode payment above).**
> - **Spec first:**
>   - 05 §6.2 "How P7-T02 takes a payment".
>   - 06 §2: "Customer pays online" on `completeJob`, plus the `startOnlinePayment` → `confirmOnlinePayment` row; §10 new codes; §13 `payment_due` / `payment_received`.
>   - 03: `payments.captured_at` and the service rows.
>   - 08: Pay online on the booking and the collect sheet's online option.
> - **When:** FR-C-18 has the customer choose at completion, so the technician's **Complete job** sheet now offers **Customer pays online** while Razorpay keys are set (`completeJob(…, "razorpay", …)`). The job completes **unpaid** with no `payments` row; the event payload says `method: "razorpay"`, and the customer gets `payment_due` (same SMS twin as `job_completed`) instead of "how was it?". A completed, unpaid booking (online chosen, or the estimate rejected) shows **Pay ₹X online**. The technician can still record cash / UPI. Prepayment at estimate approval: not offered (default no).
> - **Server (`lib/services/online-payments.ts`, actions in `lib/actions/payments.ts`):**
>   - **Start:** the browser sends only the booking id; the amount is `total_due_paise` read here. A `created` order with the same amount, younger than 12 h, is reused (repeat taps make no new orders). Otherwise the Razorpay order is made outside any lock, then the booking is re-checked under its row lock before the `created` row is saved (cash recorded or total changed meanwhile → refused, no row).
>   - **Confirm:** checks the signature, and the order must be one of this booking's rows. Then, in one transaction: row `captured` (+ `razorpay_payment_id`, `captured_at`), booking `paid`, event `payment_recorded` (actor customer), and the technician gets `payment_received`. The same payment id again changes nothing.
>   - **Edge cases:** cash recorded meanwhile → online row still `captured` + flag `double_payment` (staff refund, P7-T08). An order for an old total → `payment_mismatch`, still unpaid.
>   - New codes: `PAYMENTS_OFF`, `PAYMENT_PROVIDER_ERROR`, `PAYMENT_INVALID`, `ALREADY_PAID` (en + hi).
> - **Browser (`components/booking/pay-online.tsx`, `lib/payments/checkout-client.ts`):**
>   - checkout.js is added only on the tap, once, and a failed load can retry.
>   - Prefills name + phone; Checkout's accent is read from the navy token.
>   - Outcomes: closed → nothing; failed → "didn't go through" (money comes back by itself); refused → `PAYMENT_INVALID`; paid → the receipt ("Paid online", "Paid on" = `captured_at`).
>   - The service worker never caches `razorpay.com` (NetworkOnly).
> - **Partner:** the unpaid line says "Waiting for ₹X — the customer can pay online…, or collect cash / UPI". Admin timeline labels for `payment_recorded` / `flagged`.
> - **Migration 0028:** `payments.captured_at`, backfilled from `created_at` for captured cash / UPI rows; cash / UPI rows now set it.
> - **Tests:**
>   - **Unit:** Pay online button (11 tests, 100%); checkout loader; config `RAZORPAY_API_URL` (local + test key only); rules / catalog / SMS mapping.
>   - **DB:** `tests/db/460-online-payments.test.ts`, 13 tests: online completion; order from the DB amount, reuse / stale / re-priced; every refusal; Razorpay down; races during the API call; signed confirm, receipt, notifications, repeat. **Tampering:** a really signed ₹1 order of another booking, changed ids, a forged signature, an order that isn't ours, junk input. Cash meanwhile → `double_payment`; an old total → `payment_mismatch`.
>   - **E2E:** `pay-online.spec.ts` against `tests/e2e/fake-razorpay.mjs` (e2e-only test keys in `playwright.config.ts`, `RAZORPAY_API_URL` = the fake). The technician completes "Customer pays online"; the customer closes, fails and tampers (refused, still unpaid, one order reused), then pays; checks the receipt, DB rows, the technician's notification and the paid line.
>   - Existing payment specs follow the online option. `partner-payment` now runs its two tests one after the other: they share the company UPI ID, which already raced before.

---

### [x] P7-T03 · Razorpay webhooks · `M`
**Steps:**
- `/api/webhooks/razorpay`: verify `X-Razorpay-Signature`; handle `payment.captured`, `payment.failed`, `refund.processed`; idempotent (unique `razorpay_payment_id`, event id log); update `payments` + `bookings.payment_status`; write `booking_events`.

**Done when:**
- [x] Replaying the same webhook twice changes nothing the second time (test); failure paths are logged

**Depends on:** P7-T02 · **Refs:** guides/05 §4

> **Done 2026-12-11.**
> - **Spec first:** 05 §6.3 "How P7-T03 handles webhooks"; 03 `webhook_events` + `payments.refunded_paise` / `raw` / order index; 06 events (`payment_recorded` by `system`, `refunded`, staff-only `payment_failed`) and §13; guides/05 retention, guides/07 dashboard setup (URL, secret, events, automatic capture).
> - **Route** `POST /api/webhooks/razorpay` → `handleRazorpayWebhook` (`lib/services/payment-webhooks.ts`):
>   - **Checks, in order:** 503 without a webhook secret; 413 over 64 KB; 400 for a bad signature on the raw body; 400 for a bad body.
>   - **Event id:** `X-Razorpay-Event-Id`, or the body's SHA-256.
>   - **One transaction per event**, including its `webhook_events` row (unique provider + event id). A replay → `200 {duplicate: true}`, no change; two deliveries at once → one change, both 200; a crash → both rolled back → Razorpay retries.
> - **`payment.captured`:**
>   - Order found by id; amount and INR must match.
>   - A `created` or `failed` row settles exactly like Checkout's confirm (shared `settleCaptured`): paid + `payment_recorded` (actor system, technician told), or `double_payment` / `payment_mismatch` flags.
>   - Already confirmed by Checkout → only Razorpay's facts kept. A second payment on the same order → its own captured row + `double_payment`. Unknown order / mismatch / used payment id → `ignored` with a note.
> - **`payment.failed`:** row `failed` (the next tap makes a new order; a later success on that order still settles, and Checkout's confirm now accepts a `failed` row). Staff-only `payment_failed` event (code, reason), `console.warn`.
> - **`refund.processed`:** applied once per refund id, even under a new event id. `refunded_paise` is capped at the amount; a full refund makes the row `refunded`. The booking's status follows the money it still holds: paid / partially_refunded / refunded, and unpaid stays unpaid.
> - **Privacy:** `payments.raw` keeps only event, id, status, method, amount, currency, order id and error code / reason (never email, phone, VPA or card details). Logs carry the event id, booking code and outcome, never the body.
> - **Tests:**
>   - **DB:** `tests/db/470-payment-webhooks.test.ts`, 12 tests: checks; captured + **replay changes nothing** (rows, booking, events, notifications, one log row); both orders with Checkout; double payments; every ignored case with its warn log; hash ids; concurrent delivery; failed (+ log, replay, retry success, late failure); refunds (partial → full, same refund under a new id, cap, the extra of a double payment, unpaid).
>   - **Unit:** rules (system → technician told), `webhooksOn`.
>   - **E2E:** `razorpay-webhook.spec.ts` on the real route: unsigned and forged calls → 400; signed → paid; retry → duplicate, one event, no PII in `raw`.

---

### [x] P7-T04 · Mechanic ledger & commission · `M`
**Steps:**
- Migration `mechanic_ledger`; when the booking becomes paid (inside the `completeJob` / `recordPayment` transaction for cash and UPI, inside `settleCaptured` for online): `job_earning` (+ total), `commission` (− commission %) and, when the technician kept the money, `collected` (− total) entries (03 §`mechanic_ledger`). For online payments the company holds the money (the mechanic is owed the earning); for cash the mechanic holds the money (they owe the commission). Model both with signed entries and a clear balance query (`lib/data/ledger.ts`).
- In-house technicians (`employment_type = 'in_house'`, ADR-028) get no ledger entries: they are salaried and never hold their own UPI money (P3-T15). Their cash is handed in at the store (cash handover report later).
- `test:db` for the cash vs online scenarios, and an in-house job that writes no ledger entry.

**Done when:**
- [x] Balances are correct for mixed cash/online test data

**Depends on:** P3-T10 · **Refs:** 06-module-booking §8

> **Done 2026-12-11.**
> - **Spec first:** 03 §`mechanic_ledger` (columns, sign convention, the three job entries, unique key, indexes) and the `ledger_entry` enum (+ `collected`); 06 §8 (entries are written when the booking becomes paid, partners only).
> - **Decision: entries follow the money, not the status.** Cash / UPI are paid at completion, so they post in `completeJob` / `recordPayment`. "Customer pays online" posts only when the payment is captured (`settleCaptured`, via Checkout confirm or webhook), so GharCare never owes a share of money it hasn't received. A `double_payment` or `payment_mismatch` posts nothing.
> - **Model:** balance = `SUM(amount_paise)`. Positive → GharCare owes the partner; negative → the partner owes GharCare.
>   - `job_earning` + total.
>   - `commission` − round(total × `commission_percent` / 100); the setting is read in the transaction and the percent is kept in `note`.
>   - `collected` − total, when `paid_to = mechanic` (cash, or UPI to their own account).
>   - Online / UPI to GharCare → + earning; cash → − commission.
>   - Nothing is posted for in-house technicians, a job without a technician, or a 0 total.
> - **Migration 0030:** `mechanic_ledger` (signed int; `payment_id` FK with unique `(payment_id, entry_type)` so a payment posts once; `(mechanic_id, created_at)` and `booking_id` indexes). `created_at` is the money's time from the service clock.
> - **Code:**
>   - `lib/services/ledger.ts`: `postJobLedger`, `commissionOf`.
>   - `lib/data/ledger.ts`:
>     - `getMyLedger` (the partner only: balance + newest entries with booking code; in-house → `NOT_ALLOWED`; optional `until` cut-off);
>     - `getLedgerBalancesForAdmin` (`payout.manage`, the staff's cities; for P7-T06).
> - **Tests:**
>   - **DB:** `tests/db/480-mechanic-ledger.test.ts`, 11 tests:
>     - rounding;
>     - cash, UPI to the technician, UPI to GharCare, and online (nothing at completion; posted at capture, once, a repeat confirm adds nothing);
>     - `recordPayment`; an online payment after cash (`double_payment`, cash entries only);
>     - percent changes, 0 % and a 0 total;
>     - in-house writes nothing;
>     - **mixed cash / online balance** with cut-offs;
>     - access and city scope; the unique key.
>   - **E2E:** `partner-payment` (UPI to GharCare, cash fee) and `pay-online` now also check the ledger rows. The percent comes from the entry's note, because `admin-settings.spec` may change the setting meanwhile.
>   - **Browser check:** a cash completion on the phone; screenshots of the collect sheet, the completed job and the customer's receipt. Ledger for ₹4,099 at 20 %: +409 900, −81 980, −409 900 → balance −81 980.

---

### [x] P7-T05 · Partner earnings screen · `M`
**Steps:**
- `/partner/earnings`: today / week / month totals, per-job list (amount, method, commission, net), current balance ("GharCare owes you ₹X" / "You owe GharCare ₹Y"), payout history.

**Done when:**
- [x] Numbers match the ledger; a lightweight chart only if it fits the JS budget (else a simple bar list)

**Depends on:** P7-T04 · **Refs:** FR-M-14

> **Done 2026-12-11.**
> - **Spec first:** 08 §1.4.1 (the screen's six parts, India-time periods with weeks Monday–Sunday, no client JS).
> - **Screen** `/partner/earnings` (`components/partner/earnings-view.tsx`, a Server Component; in-house technicians still go to Home):
>   - **Balance card:** "GharCare owes you ₹X" (green) / "You owe GharCare ₹Y" (amber, commission on cash and UPI collected) / "All settled".
>   - **Not paid yet:** completed, unpaid jobs ("Jobs waiting for payment: N (₹X)"), which join the ledger once the money comes in.
>   - **Period tabs** Today / This week / This month as `?period=` links, with the period's summary: jobs, amount, commission, your share, and who holds the money.
>   - **Last 7 days:** plain CSS bars of your share, **no chart library** (no JS added).
>   - **Jobs:** newest first, up to 100: service, code, paid time, amount + method, commission, share; a row opens the job.
>   - **Payouts & adjustments:** latest 20; P7-T06 writes them.
> - **Code:**
>   - `lib/partner/earnings.ts` (pure, 100 % covered): periods, jobs from ledger entries, totals, the 7 days, bar widths, method names.
>   - `getMyEarnings` in `lib/data/ledger.ts`: one read of the needed ledger window joined to payments, bookings and services, plus balance, unpaid and payouts. Partner only.
> - **Tests:**
>   - **Unit:** `lib/partner/earnings.test.ts` (7).
>   - **DB:** `480-mechanic-ledger` + 2: today / week / month totals, the bars, the jobs, unpaid and the payout for mixed cash / online / UPI data at a fixed clock; the balance equals `getMyLedger`; empty partner; access.
>   - **E2E:** `partner-earnings.spec.ts`: empty → two jobs collected in the app → balance, summary, rows and shares equal the ledger rows; payout row; tabs; a row opens its job; Hindi.
>   - **Browser check:** screenshots (phone, en + hi) of the empty screen and of today / this week with a cash job, an online job, an unpaid job and a payout. Balance ₹180.20 = −819.80 + 2,000 − 1,000. Two fixes came from it: the unpaid line's wording, and "−₹819.80" no longer breaks after the minus in Hindi.

---

### [x] P7-T06 · Admin payouts · `M`
**Steps:**
- `/admin/payouts`: balances per mechanic for a period, "Mark paid" (creates a `payout` ledger entry with a reference/UTR), CSV export.
- (Later: RazorpayX/Route automation — PARKING-LOT.)

**Done when:**
- [x] A weekly payout run can be done and recorded in < 10 min for 20 mechanics

**Depends on:** P7-T04 · **Refs:** FR-D-11

> **Done 2026-12-11.**
> - **Spec first:** 09 §6.5 (the run, directions, cut-off, reference, CSV, Finance card), 03 §mechanic_ledger (`reference`, `created_by`, unique `(mechanic_id, reference)`, `recordPayout`), 08 `/admin/payouts`.
> - **Migration 0031:** `mechanic_ledger.reference` (UTR, ≤ 40) and `created_by` (staff), unique per partner.
> - **Screen** `/admin/payouts` (`payout.manage`: finance and super admin; the staff member's cities):
>   - **Cut-off** "Jobs up to" an IST date, default last Sunday (payouts run on Mondays). Due = job entries up to the end of that day + every payout / adjustment, so a recorded payout clears the row while later jobs wait for next week ("Balance now" shows them).
>   - **Tabs** To pay / To collect / All, search by name or mobile, a summary of both directions; biggest first; UPI ID and bank (last 4 + IFSC) on each row.
>   - **Mark paid / Mark received** per row: amount (starts at the full due; less = part payment) + reference, Enter submits; the row leaves the list when settled.
>   - **Recent payouts** (latest 50) with direction, reference and who recorded it; **Export CSV** of the list as filtered (10-digit phones, bank details, direction, rupees, cut-off).
>   - **Dashboard:** the Finance card's "Payouts due" shows partners and amount at this week's cut-off, linking to the run. Menu: Payouts (Finance).
> - **Partner earnings:** a payout row now says "for jobs up to Sun, 6 Dec" in the partner's language (the ledger note stays "up to 2026-12-06").
> - **Code:**
>   - `lib/payouts/rules.ts` (pure, 100 % covered): tabs, default / parsed cut-off, cut-off instant, the payout note and its date, reference pattern, input schema, rupees typed by staff.
>   - `lib/data/payouts.ts`: `dueAt`, `listPayoutsDue`, `listRecentPayouts`.
>   - `lib/services/payouts.ts` `recordPayout`: one transaction, the partner row locked `FOR UPDATE`, due recomputed; nothing due → `NOT_ALLOWED`, more than due → `PAYOUT_TOO_MUCH`, a used reference → `PAYOUT_REFERENCE_USED`, a future cut-off → `VALIDATION`, in-house / other city → `NOT_FOUND`; the entry is −amount when GharCare pays, +amount when the partner pays; audit `payout.record`.
>   - `lib/export/payouts.ts` (audit `payout.export`), `lib/actions/admin-payouts.ts`, `components/admin/payout-row-form.tsx`.
> - **Tests:**
>   - **Unit:** `lib/payouts/rules.test.ts` (9), `components/admin/payout-row-form.test.tsx` (3), `lib/export/payouts.test.ts` (2), admin nav + 1.
>   - **DB:** `tests/db/490-payouts.test.ts` (10): due at a cut-off, list / tabs / totals / search / city scope, part payment then the rest, too much, used reference (another partner may reuse it), money in from a partner, recent payouts, the partner's earnings show it, bad input / in-house / other city / unknown, permissions, CSV + audit.
>   - **E2E:** `admin-payouts.spec.ts`: finance staff, 20 partners owed + 1 who kept cash, set in MySQL; menu and Finance card; search; summary; a missing reference pointed out; all 20 marked paid, then ₹100 + ₹200 received from the cash partner; **the whole run took 12 s** (limit 10 min); the ledger has 22 payouts with the right signs and 22 audit rows.
>   - **Browser check:** screenshots of Payouts (desktop + phone, en + hi), the amount error, the Finance card ("7 partners · ₹8,480") and the partner's earnings with a payout. Two fixes came from it: the summary's two halves ran together (now two coloured parts), and the earnings payout line showed the raw English note with an ISO date.

---

### [x] P7-T07 · Invoices (PDF) · `M`
**Steps:**
- Invoice numbering (`GC/INV/2026-27/00001`, financial-year sequence), business details from `app_settings` (name, address, GSTIN if registered — Q6), line items (inspection fee, estimate items), payment method, warranty note (Q8).
- Generate on the server (route handler, lightweight PDF lib) and cache in the private upload folder (served via an authorised route); customer download/share button; included in the completion notification.

**Done when:**
- [x] The PDF renders Hindi + English correctly (embedded Devanagari font) and is under 200 KB

**Depends on:** P3-T10 · **Refs:** FR-C-20

> **Done 2026-12-13.**
> - **Spec first:** 03 §invoices + §invoice_counters, the access rule, `issueInvoice` / `ensureInvoice`, §6 (invoice PDFs are a cache in the private folder), the `business_*` settings; 08 booking detail + admin booking; 09 (Business settings tab, booking detail); 06 §13 (`job_completed` mentions the invoice); **ADR-034** (pdfkit + Noto fonts).
> - **Library (owner approved):** `pdfkit` + `@types/pdfkit`. Tried first in a scratch project: `pdf-lib` crashed while shaping Devanagari; pdfkit matched the browser's Hindi (ि before the consonant, क्ष, श्र, द्ध, the reph). Fonts: Noto Sans + Noto Sans Devanagari, Regular + Bold, in `web/assets/fonts/` with the OFL licence; embedded as subsets. `serverExternalPackages: ["pdfkit"]`.
> - **Migration 0032:** `invoices` (one per booking; number, FY, seq, amount, frozen `details` json, `issued_at`) and `invoice_counters` (per FY, the `LAST_INSERT_ID` counter like booking codes).
> - **Issuing:** `issueInvoice` runs in the transaction that makes the booking paid, next to `postJobLedger` (complete with cash / UPI, record payment, online capture by Checkout or webhook): `GC/INV/2026-27/00001`, no gaps within a year, a new year starts at 1 (31 Mar → 1 Apr IST). Details frozen: seller (business name, address, GSTIN if set, support phone), service in en + hi, inspection fee, the approved estimate's lines with rate-card names in both languages (one "Repair" line if they're missing or don't add up), a carried-over late-cancel fee, payment method + time, warranty days. Lines that don't match the money are logged and the payment goes through without an invoice, so a payment is never blocked. A booking paid before this task gets its invoice on its first download (`ensureInvoice`). The customer's name and address are read when the PDF is made, not copied.
> - **PDF** `GET /api/bookings/{id}/invoice?lang=en|hi`: the booking's customer and `payment.view` staff in its city; anyone else, signed out or unpaid gets 404. Made once per invoice and language, then served from `UPLOADS_DIR/invoices/…` (`private, no-store`, file name `GC-INV-2026-27-00001.pdf`). A4: seller, title / number / date, billed to, booking ID / service / job date, lines, total paid, payment, the labour warranty "until <date>" (only when there's labour), footer; Hindi runs use the Devanagari font on the Latin baseline; 20+ lines flow onto a second page headed with the number. **Sizes: about 11 KB (en) and 18 KB (hi)**, well under 200 KB.
> - **Screens:** the customer's receipt card shows "Invoice GC/INV/…", **Download invoice (PDF)** in the page's language and **Share** (the phone's share sheet with the PDF, only where the browser can share files). Admin booking detail: an Invoice block with the number and English / हिंदी PDF for `payment.view`. Settings: a **Business** tab (business name, address, GSTIN with a format check). The `job_completed` notification now says the invoice is ready in the app.
> - **Code:** `lib/invoices/details.ts` (numbering, FY, schema, lines), `scripts.ts` (script runs), `view.ts` (every word on the PDF), `pdf.ts` (drawing) — all 100 % covered; `lib/services/invoices.ts`, `lib/data/invoices.ts`, `components/booking/invoice-share.tsx`.
> - **Tests:**
>   - **Unit:** `lib/invoices/*.test.ts` (19, incl. real en / hi / 2-page renders checked for size and embedded fonts), settings registry + tabs.
>   - **DB:** `tests/db/500-invoices.test.ts` (9): cash after an approved estimate, consecutive numbers and the FY change, record payment after a rejected estimate, online, settings frozen at issue, a repair line, a mismatch never blocks the payment, `ensureInvoice`, who may read it (customer, finance, city-scoped ops manager; another customer, the technician, another city's finance, ops agent → not found). Test cleanup deletes invoices before payments.
>   - **E2E:** `invoice.spec.ts`: the partner records cash; the customer sees the number and downloads the English and Hindi PDFs (200, PDF, < 200 KB, fonts embedded, same bytes the second time); signed out and the partner get 404; finance staff open it from the admin booking page.
>   - **Browser check:** the receipt card (en + hi, phone), the admin Invoice block, the Settings tab (en + hi) and the server-made PDFs rendered with pdf.js. Fixes from it: Hindi sat higher than Latin on the same line (baseline fixed), page 2 had no heading (now the number), and the English tab row pushed SMS out of view (tab renamed "Business" / "व्यवसाय").
> - **Not done here (needs the CA, Q11):** tax lines on the invoice. With a GSTIN set it is printed, but no GST is worked out; credit notes for refunds come later (09 §6.5).

---

### [x] P7-T08 · Refunds & cancellation-fee collection · `S`
**Steps:**
- Admin refund action (full/partial) through the provider → webhook updates the status.
- Late-cancel fee: an online payment link on the cancelled booking, or added to the next booking (configurable).

**Done when:**
- [x] A test-mode refund updates the payment + booking status and appears in the timeline

> **Done 2026-12-13.**
> - **Spec first:** 03 (§refunds, `bookings.fee_carried_to`, `payments.refunded_paise`, the `late_cancel_fee_next_booking` setting, `startRefund` / `waiveCancellationFee`, createBooking / cancelBooking / startOnlinePayment), 05 §6.4 + the webhook event list (`refund.failed` added, also in guide 07), 06 §7 (collection) / §10 (`REFUND_TOO_MUCH`, `REFUND_UNSURE`) / §13 (`refund_processed`), 08 (wizard step 3, customer booking detail, admin Payments card), 09 §6.1 / §6.5; **ADR-035** (refunds through Razorpay; the late-cancel fee is paid online by default; a refund changes neither the invoice nor the partner ledger).
> - **Migration 0033:** `refunds` (payment, booking, amount, `requested → pending → processed | failed`, unique `razorpay_refund_id`, reason, error code, who, when) and `bookings.fee_carried_to`.
> - **Refund flow (`lib/services/refunds.ts`):** `startRefund` (finance `payment.refund`, city-scoped; ops manager sees payments but can't refund) locks the booking and payment, checks the amount is ₹1 (Razorpay's minimum) up to what's still refundable (locking reads, so two staff can't both refund the last rupees), saves a `requested` row + audit `payment.refund`, then calls Razorpay outside the transaction with the row id in the notes. Razorpay says no → row `failed` + staff event `refund_failed`; a timeout → `REFUND_UNSURE` (the webhook settles it later by the note); otherwise `pending` + event `refund_started`, or applied at once if Razorpay already processed it. `applyRefund` (shared with the webhook): payment `refunded_paise` / `refunded`, booking `partially_refunded` / `refunded` from the money it still holds, the `double_payment` flag cleared when the extra is back, event `refunded` and the customer's `refund_processed` notification. Webhook: `refund.processed` matches by refund id or note (a dashboard refund gets its own row), a replay changes nothing; `refund.failed` marks the row failed.
> - **Late-cancel fee:** setting **off (default)** — the cancelled booking shows "Late-cancel fee: ₹49. You can pay it online here." with **Pay ₹49 online** (Checkout allows a cancelled booking's fee; no "payment received" message for it; paying a fee already carried is flagged `double_payment`). Setting **on** — creating the customer's next booking adds every unpaid, uncarried fee to it (`cancellation_fee_paise`, total due), the old booking says "added to booking GC…", step 3 of the wizard tells the customer before Confirm, and cancelling that booking keeps the carried part. Finance can **Waive fee…** with a reason (`waiveCancellationFee`, event `fee_waived`, audit `booking.fee_waive`). A paid fee posts to the ledger like any job (the partner gets their share); the invoice of a cancelled booking has only the late-cancel line.
> - **Screens:** admin booking detail **Payments** card (each payment, refunds with status / reason / who / rfnd id, refund amount + **Refund…** with a reason confirm, late-cancel fee + **Waive fee…**), timeline lines with amounts; customer receipt "Refunded ₹100" / "Refund of ₹100 on its way"; Settings → Bookings & fees switch.
> - **Code:** `lib/services/refunds.ts`, `lib/data/refunds.ts`, `lib/actions/admin-refunds.ts`, `components/admin/refund-actions.tsx` (100 % covered), changes in `payment-webhooks.ts`, `online-payments.ts`, `bookings.ts` (`owedLateFees`), `lib/bookings/state.ts` (`feePayableOnline`), invoices, notifications.
> - **Tests:**
>   - **Unit:** `feePayableOnline`, cancelled invoice lines, `refunded` notification rule + catalog, the setting, `pay-online` hint, `refund-actions.test.tsx` (5). Coverage 100 %, 1075 tests.
>   - **DB:** `tests/db/510-refunds.test.ts` (11): full refund + webhook + replay, partial + two at once, processed at once, refused, timeout then a late webhook by note, `refund.failed`, a dashboard refund, double payment clears the flag, permissions (other city, ops manager, ops agent, cash, < ₹1), fee off / on (carry, cancel keeps it, carried again), waive. Cleanup deletes refunds and unlinks `fee_carried_to`.
>   - **E2E:** `refunds.spec.ts`: finance refunds ₹100 of an online payment → pending → signed `refund.processed` → partially refunded, in the timeline, on the customer's receipt and in their notifications; the customer sees Pay ₹49 online on a late-cancelled booking and finance waives it. The fake Razorpay answers `POST /v1/payments/{id}/refund`. `my-bookings.spec.ts` now expects the fee block.
>   - **Browser check:** admin Payments card, refund dialog, started state, the Hindi page after the webhook, the waive card, Settings; customer receipt (en + hi), cancelled booking fee (en + hi, off and on), wizard step 3 (en + hi). Fix from it: the step-3 note said "Includes ₹49…" under "Inspection fee ₹199", which read as if the ₹199 included it; now "Your unpaid ₹49 late-cancel fee from an earlier booking will be added to this booking's bill."
> - **Owner to do:** in the Razorpay dashboard webhook, also tick **refund.failed**.

**Depends on:** P7-T03 · **Refs:** 06-module-booking §7

---

### [~] P7-T09 · E2E: online payment · `S`
**Done when:**
- [~] Playwright with Razorpay test mode (or a mocked provider in CI + a manual test-mode run) covers pay → webhook → paid → invoice — *the mocked-provider half runs in CI. Still to do: the manual test-mode run (guides/06 §5 "Online payment in Razorpay test mode"). It needs staging with `rzp_test_` keys and the dashboard webhook, because Razorpay can't reach a laptop; it also covers P7-T02's hand payment.*

**Depends on:** P7-T07 · **Refs:** guides/06

> **Done 2026-12-13 (except the manual test-mode run above).**
> - **No app code changed:** the flow already worked (P7-T02 Checkout, P7-T03 webhook, P7-T04 ledger, P7-T07 invoice). This task tests it end to end.
> - **`tests/e2e/fake-checkout.ts`:** the fake Checkout moved out of `pay-online.spec.ts` so every payment spec shares it, plus a `lost` mode (Razorpay takes the money, the page never hears back) and `capturedWebhook()` (Razorpay's `payment.captured` body, signed with the e2e webhook secret).
> - **`tests/e2e/online-payment.spec.ts` (phone):** a completed ₹4,099 job of a fresh partner.
>   - *The phone never hears back:* the customer pays; Razorpay has it but the booking is still unpaid with no invoice. The signed webhook → `applied / paid`; Razorpay's retry of the same event → `duplicate`. Then one captured payment, one `payment_recorded` event, one invoice for ₹4,099 (`GC/INV/…`), one ledger earning for the partner, one `payment_received` notification to them. The customer reopens the booking: "Paid online", **Invoice GC/INV/…**, and the PDF downloads (200, `application/pdf`, the invoice file name). The partner's job says "Collected ₹4,099".
>   - *Confirm first, then the webhook:* paid by Checkout's confirm, then the webhook for the same payment → `ignored / already_captured`; the same single payment, event, invoice (same number), earning and notification; receipt and PDF as above.
>   - Passed on the first run and twice more with `--repeat-each=2`; `pay-online.spec.ts` still passes on the shared helper.
> - **Docs:** guides/06 §2 flow 10 (online payment) and §5 **"Online payment in Razorpay test mode"**: a staging checklist with test UPI / card success and failure, closing the phone right after paying (the webhook pays), a ₹1 refund, and what to check in the Razorpay dashboard and the admin. 05 §6.2's e2e note points to both.
> - **Browser check:** no screen changed; the e2e opens the customer's receipt and the partner's job page.

---

### [~] P7-T11 · Play Store release (TWA) — GharCare + GharCare Partner · `M`
**Steps:**
- Bubblewrap/TWA projects for both apps (package names e.g. `in.gharcare.app`, `in.gharcare.partner`); signing key kept safe (Play App Signing).
- Serve `/.well-known/assetlinks.json` for both packages from the web app.
- Store listing (en + hi): icon, feature graphic, phone screenshots, short and full description, category, contact email, privacy policy URL; Data safety form (phone number, location for partners, payment info via Razorpay); content rating.
- Internal testing → closed testing (with the required testers if the account is personal) → production.

**Done when:**
- [ ] Both apps install from the Play Store, open full-screen without a browser bar, and login/booking work on a real device

> **Code part done (2026-12-15); the rest is the owner's (`[~]`):**
> - **Built (spec 02 §5.1):**
>   - `GET /.well-known/assetlinks.json`: one statement per app with fingerprints, packages `in.gharcare.app` / `in.gharcare.partner` (env can override), fingerprints from `TWA_CUSTOMER_SHA256` / `TWA_PARTNER_SHA256` (plain hex or `AA:BB:…`, any case, bad ones dropped), read per request so hPanel changes need no rebuild; `[]` when none is set; JSON, cached 1 h, not touched by the language redirect.
>   - `pnpm twa:manifest --host <domain>` writes Bubblewrap's `android/{customer,partner}/twa-manifest.json` (@bubblewrap/cli 1.28 fields): names, start URLs `/` and `/partner`, navy shell colours, portrait, notifications on, location delegation for the partner app, Android 7+ (`minSdkVersion` 24), icons from the live web manifests (so the Theme's app icon is used); a rerun keeps version and signing key. `android/.gitignore` keeps only these files — never a keystore.
>   - `pnpm store:assets --base <url>` makes the listing pictures: 1080 × 1920 phone screenshots of the public screens and the 1024 × 500 feature graphic, en + hi, for both apps.
>   - Docs: runbook `docs/guides/08-play-store.md` (account rules, build, keystore, Play App Signing, fingerprints → hPanel, checks, tracks, later releases); `docs/store/play-listing.md` (names, short and full descriptions en/hi within Play's limits, Data safety answers from the schema, content rating, target audience).
> - **Found on the way:**
>   - Play requires an **in-app account deletion and a web deletion link** for apps that create accounts → **P8-T02 must ship before the first submission** (added to Depends on).
>   - Play reviewers can't receive our login OTP, and the test OTP is never on production → **open question Q18** (PARKING-LOT) for the owner.
>   - A personal Play account needs a closed test with ≥ 12 testers for 14 days before production.
>   - If the website's tracking tags (AC-T22) are turned on, the Data safety form must say so first.
> - **Checks:** unit 13 new tests (`lib/twa`, 100 %); lint, typecheck clean; both builds list `ƒ /.well-known/assetlinks.json`; e2e `play-store` (asset links with the e2e fingerprint, exact URL, JSON, no redirect; both live manifests give a Bubblewrap config whose `any` and `maskable` icons load as 512 × 512 PNGs) and `smoke` pass on desktop and phone; `store:assets` run against a local build and the pictures checked.
> - **Owner, to finish:** Play Console account (P0-T11), domain + production live, P8-T02, answer Q18, then follow guides/08 §2–6. The `[x]` comes when both apps run full screen from Play on a real phone.

**Depends on:** P6-T02, AC-T11 (privacy policy live), P0-T11 (Play Console account), **P8-T02 (account deletion — Play policy)**, **P9-T14 (block in the chat — Play policy, since P9-T11; done 2026-12-27)** · **Refs:** ADR-029, guides/08, `docs/store/play-listing.md`

---

### [ ] P7-T10 · 🚀 Pilot readiness gate · `S`
**This is a checklist, not code.** The pilot starts only when all items are checked.
- [ ] Phases 0–7 done; all CI green
- [ ] **L1–L3** from Phase 8 done early: privacy policy, terms & refund/cancellation policy, partner agreement, grievance officer details — published en/hi and reviewed by a lawyer
- [ ] DLT approved; real OTP SMS works on production numbers
- [ ] **Razorpay live keys active; one real ₹1–10 online payment + refund tested on production**
- [ ] Cash and UPI completion flows tested; the mechanic ledger shows the correct balances for both
- [ ] Production on Hostinger (Node.js app + MySQL) + domain configured; migrations applied; backups confirmed (P8-T10 subset)
- [ ] **Both apps live on the Play Store** (P7-T11)
- [ ] Store (service hub) set up in admin; in-house technicians created and trained (ADR-028)
- [ ] 5–10 verified mechanics onboarded and trained (a 1-page Hindi guide + a short video)
- [ ] Support phone/WhatsApp staffed during pilot hours
- [ ] Sentry alerts going to the ops phone; backup restore tested once
- [ ] Manual device checklist (`guides/06 §5`) passed on 3 devices

**Depends on:** all of the above · **Refs:** 04-roadmap M3
