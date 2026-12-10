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

### [ ] P7-T02 · Pay online (customer) · `M`
**Steps:**
- "Pay ₹X online" on the booking detail when `completed` + unpaid (and optionally on estimate approval if the business wants prepayment — default no).
- The server action creates a Razorpay order with the **amount from the DB** (`total_due_paise`), stores a `payments` row (`created`), and returns the order id.
- Load Razorpay Checkout lazily (`next/script`, only on click). On success, the server verifies the signature and marks `captured` (pending webhook confirmation).
- Cash/UPI-to-mechanic remains available.

**Done when:**
- [ ] Test-mode UPI and card payments mark the booking paid; a tampered amount fails verification

**Depends on:** P7-T01, P3-T10 · **Refs:** 02-architecture §6.5

---

### [ ] P7-T03 · Razorpay webhooks · `M`
**Steps:**
- `/api/webhooks/razorpay`: verify `X-Razorpay-Signature`; handle `payment.captured`, `payment.failed`, `refund.processed`; idempotent (unique `razorpay_payment_id`, event id log); update `payments` + `bookings.payment_status`; write `booking_events`.

**Done when:**
- [ ] Replaying the same webhook twice changes nothing the second time (test); failure paths are logged

**Depends on:** P7-T02 · **Refs:** guides/05 §4

---

### [ ] P7-T04 · Mechanic ledger & commission · `M`
**Steps:**
- Migration `mechanic_ledger`; on `completed` (inside the `completeJob` transaction): `job_earning` (+ total) and `commission` (− commission %) entries. For online payments the company holds the money (the mechanic is owed the earning); for cash the mechanic holds the money (they owe the commission). Model both with signed entries and a clear balance query (`lib/data/ledger.ts`).
- In-house technicians (`employment_type = 'in_house'`, ADR-028) get no ledger entries: they are salaried and never hold their own UPI money (P3-T15). Their cash is handed in at the store (cash handover report later).
- `test:db` for the cash vs online scenarios, and an in-house job that writes no ledger entry.

**Done when:**
- [ ] Balances are correct for mixed cash/online test data

**Depends on:** P3-T10 · **Refs:** 06-module-booking §8

---

### [ ] P7-T05 · Partner earnings screen · `M`
**Steps:**
- `/partner/earnings`: today / week / month totals, per-job list (amount, method, commission, net), current balance ("GharCare owes you ₹X" / "You owe GharCare ₹Y"), payout history.

**Done when:**
- [ ] Numbers match the ledger; a lightweight chart only if it fits the JS budget (else a simple bar list)

**Depends on:** P7-T04 · **Refs:** FR-M-14

---

### [ ] P7-T06 · Admin payouts · `M`
**Steps:**
- `/admin/payouts`: balances per mechanic for a period, "Mark paid" (creates a `payout` ledger entry with a reference/UTR), CSV export.
- (Later: RazorpayX/Route automation — PARKING-LOT.)

**Done when:**
- [ ] A weekly payout run can be done and recorded in < 10 min for 20 mechanics

**Depends on:** P7-T04 · **Refs:** FR-D-11

---

### [ ] P7-T07 · Invoices (PDF) · `M`
**Steps:**
- Invoice numbering (`GC/INV/2026-27/00001`, financial-year sequence), business details from `app_settings` (name, address, GSTIN if registered — Q6), line items (inspection fee, estimate items), payment method, warranty note (Q8).
- Generate on the server (route handler, lightweight PDF lib) and cache in the private upload folder (served via an authorised route); customer download/share button; included in the completion notification.

**Done when:**
- [ ] The PDF renders Hindi + English correctly (embedded Devanagari font) and is under 200 KB

**Depends on:** P3-T10 · **Refs:** FR-C-20

---

### [ ] P7-T08 · Refunds & cancellation-fee collection · `S`
**Steps:**
- Admin refund action (full/partial) through the provider → webhook updates the status.
- Late-cancel fee: an online payment link on the cancelled booking, or added to the next booking (configurable).

**Done when:**
- [ ] A test-mode refund updates the payment + booking status and appears in the timeline

**Depends on:** P7-T03 · **Refs:** 06-module-booking §7

---

### [ ] P7-T09 · E2E: online payment · `S`
**Done when:**
- [ ] Playwright with Razorpay test mode (or a mocked provider in CI + a manual test-mode run) covers pay → webhook → paid → invoice

**Depends on:** P7-T07 · **Refs:** guides/06

---

### [ ] P7-T11 · Play Store release (TWA) — GharCare + GharCare Partner · `M`
**Steps:**
- Bubblewrap/TWA projects for both apps (package names e.g. `in.gharcare.app`, `in.gharcare.partner`); signing key kept safe (Play App Signing).
- Serve `/.well-known/assetlinks.json` for both packages from the web app.
- Store listing (en + hi): icon, feature graphic, phone screenshots, short and full description, category, contact email, privacy policy URL; Data safety form (phone number, location for partners, payment info via Razorpay); content rating.
- Internal testing → closed testing (with the required testers if the account is personal) → production.

**Done when:**
- [ ] Both apps install from the Play Store, open full-screen without a browser bar, and login/booking work on a real device

**Depends on:** P6-T02, AC-T11 (privacy policy live), P0-T11 (Play Console account) · **Refs:** ADR-029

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
