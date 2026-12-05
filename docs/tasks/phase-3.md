# Phase 3 — Mechanic Registration & Partner App Job Flow

**Goal:** a mechanic registers and gets approved, goes online, and completes a full job: **start journey → arrived → OTP → estimate → customer approval → complete (cash/UPI)**.
**Milestone:** M2 — Full job loop · **Estimate:** 10–12 days
**Specs:** FR-M-01…06, 08, 09, 12, 13 · FR-C-13, 15, 18 · FR-D-04, 05 · `06-module-booking.md` §2, §5, §6 · ADR-016, ADR-030

---

### [x] P3-T01 · Mechanic onboarding data & services · `M`
**Steps:**
- Migration: remaining `mechanics` columns, `mechanic_documents` (+ enums). Files go to the private upload folder `mechanic-docs/<mechanic id>/` (outside `public/`); the file route allows owner write/read and admin read only.
- Services: `submitMechanicApplication(session)` (requires profile, ≥ 1 skill, `id_front`, `id_back`, `selfie` → `pending_review`), `reviewMechanic(session, id, approve, reason)`, `setMechanicStatus(session, id, status, reason)` — admin only, audit-logged in the same transaction.
- `test:db` for all of the above.

**Done when:**
- [x] A mechanic can't self-approve or edit status/ratings; an admin can; tests pass

**Depends on:** P2-T02 · **Refs:** 03-data-model mechanics, mechanic_documents

> **Done (2026-12-04):** rules in 03-data-model (`mechanics`, `mechanic_documents`, §4 service rows).
> - **Migration `0008_mechanic_documents`:** the `mechanic_documents` table (one current document per type), the `document_type` / `document_status` enums, and `mechanics.id_kind`. Every other `mechanics` column already existed from P2-T02.
> - **Spec additions:**
>   - `id_kind` records which ID the photos show. PAN has no back side, so `id_back` is not required for PAN.
>   - A rejected application can be fixed and resubmitted (for P3-T04's "Edit & resubmit").
>   - Only the last 4 digits of a bank account are kept until Phase 7.
> - **Mechanic services** (`lib/services/mechanics.ts`):
>   - `updateMechanicProfile` takes a strict allow-list. Status, ratings, employment type, store, online and review fields give `VALIDATION`.
>   - `setMechanicSkills`, `uploadMechanicDocument` (replaces the old file) and `removeMechanicDocument` (certificate only).
>   - `submitMechanicApplication` gives `APPLICATION_INCOMPLETE` with the missing items, from `lib/mechanics/application.ts`. The wizard checklist will use the same function.
>   - Edits are allowed only while `draft` or `rejected`.
> - **Staff services:**
>   - `reviewMechanic`: approve, or reject with a reason and optionally the documents to redo.
>   - `setMechanicStatus`: suspend (reason required; goes offline) or reinstate.
>   - Both write their audit row in the same transaction: `mechanic.approve` / `reject` / `suspend` / `reinstate`.
> - **Reads** (`lib/data/mechanics.ts`): `getOwnApplication` (profile, skills, documents, missing items) and `listMechanicDocuments` (the mechanic themself or staff).
> - **File route:** it already allowed only the owner and staff to read `mechanic_doc` files, answering 404 to anyone else. The new test checks this for documents.
> - **Tests:**
>   - `tests/db/150-mechanic-onboarding.test.ts` (11 tests): the allow-list, payout rules, base city, skills, document storage and replacement and who can read them, submit and the freeze while under review, no self-approval, reject → fix → resubmit → approve with audit, suspend/reinstate.
>   - `lib/mechanics/application.test.ts` (6 tests).
> - **Not in this task:** notifications after submit and review (Phase 6), and the wizard UI (P3-T02/T03).

---

### [x] P3-T02 · Onboarding wizard — personal, skills & area · `M`
**Steps:**
- `/partner/onboarding` (4-step progress):
  - **Step 1:** photo (selfie camera capture), name, experience years, languages.
  - **Step 2:** skills (multi-select service tiles), base city, service radius (slider 3–20 km).
- Progress is saved per step (draft), so the mechanic can continue later.
- Mobile-first, big controls, Hindi-first copy.

**Done when:**
- [x] Leaving and returning resumes at the right step

**Depends on:** P3-T01 · **Refs:** FR-M-01, 08-screens §1.4

> **Done (2026-12-04):** 08-screens §1.4 now lists the step routes.
> - **Route groups:** the partner pages moved into `app/[locale]/partner/(app)/` (bottom nav + role gate). The wizard lives in `(setup)/onboarding/` (role gate, no bottom nav). The shared `partner/layout.tsx` keeps only the top bar and metadata. URLs did not change.
> - **Resume:** `/partner/onboarding` sends the mechanic to the first step with something missing (`firstIncompleteStep` in `lib/mechanics/application.ts`). Missing items are now listed in wizard order. Each step page sends a mechanic whose application is not `draft`/`rejected` back to `/partner` (`lib/mechanics/onboarding-page.ts`).
> - **Step 1 (`personal`):** front-camera selfie (`capture="user"`), name, years of experience (− / + stepper, starts empty), language chips (Hindi pre-selected).
>   - The browser compresses the selfie twice: a ≤ 400 KB copy saved as the private `selfie` document (for the ID match), and a small square copy saved as the public profile photo.
>   - Going back shows the saved selfie through `/api/files/{id}`. If staff rejected it, the rejection note is shown.
> - **Step 2 (`skills`):** service tiles (multi-select), base city (from active service areas; pre-selected when only one city is live), radius slider 3–20 km.
> - **Saving:** "Save & continue" lists anything missing and saves nothing until it is complete. Server actions in `lib/actions/partner-onboarding.ts` call the P3-T01 services, so all rules stay in one place.
> - **Partner home:** a "Complete your registration" card links to the wizard while the application is editable. P3-T04 replaces it with status routing.
> - **Step 3 (`documents`):** a placeholder page until P3-T03, so the progress bar and resume already point to it.
> - **Tests:**
>   - `tests/e2e/partner-onboarding.spec.ts`: both steps on mobile and desktop, the DB rows, resume after each step, back links showing saved values, and Hindi copy.
>   - `lib/mechanics/application.test.ts` (7 tests, including resume).
>   - `tests/db/150` expects the new missing-item order.

---

### [x] P3-T03 · Onboarding — documents & payout, submit · `M`
**Steps:**
- **Step 3:** ID front/back (**masked Aadhaar** — with a "How to download masked Aadhaar" help link — or Voter ID / Driving Licence / PAN; ADR-017) + optional certificate, using the camera (`<input capture="environment">`) or the gallery, with compression and retake. Shows upload status per document. **Never ask for or store a full Aadhaar number.**
- **Step 4:** payout (UPI ID, or bank name + account + IFSC with format validation). Store only what ADR/data model allows.
- Review & submit → `submitMechanicApplication`.

**Done when:**
- [x] Files land in the private upload folder under the mechanic's id; other users get 403/404 from the file route (test)

**Depends on:** P3-T02 · **Refs:** FR-M-02, FR-M-03, guides/05 §4

> **Done (2026-12-04):**
> - **Spec changes:**
>   - 03-data-model: switching to another ID kind deletes the ID photos.
>   - 08-screens §1.4: the review screen, and that payout is optional.
>   - guides/05 §4: certificates are photos too, with no PDF upload.
> - **Step 3 (`documents`):**
>   - Choose the ID kind first (masked Aadhaar / Voter ID / Driving licence / PAN), as radio cards.
>   - Masked Aadhaar shows a warning not to upload a full Aadhaar, and the steps to download a masked one from UIDAI.
>   - No ID number is ever asked for.
>   - Photo slots: ID front, ID back (not for PAN) and an optional certificate. Each slot has "Take photo" (`capture="environment"`) and "Choose from gallery".
>   - The browser compresses each photo (≤ 400 KB) and uploads it at once. Each slot shows its own status (not added / uploading / uploaded / failed / rejected with the staff note) and can be retaken. The certificate can be removed.
> - **Switching ID kind:** after a confirm, `updateMechanicProfile` deletes the old `id_front`/`id_back` rows and files. The choice shows at once and goes back if saving fails.
> - **Step 4 (`payout`):** a UPI ID, or a bank account (name, number typed twice, IFSC), checked in the browser and again by the service.
>   - The two methods replace each other.
>   - A saved bank account is shown as "Account •••• 1234", because only the last 4 digits are kept until Phase 7.
>   - "Skip for now" goes to review, since payout is not required to submit.
> - **Review (`/partner/onboarding/review`):**
>   - Every section with a tick when complete and an Edit link; the rejection reason when resubmitting.
>   - "Submit application" calls `submitMechanicApplication`, then the partner home shows "Application submitted" until P3-T04 adds the status screen.
> - **Resume:** `resumeStep` opens the first step with something missing; with nothing missing, payout if none is saved, else review.
> - **Tests:**
>   - `tests/e2e/partner-onboarding.spec.ts` covers ID choice, upload status, removing the certificate, the confirm-then-remove ID switch, payout validation and switching between methods, review, submit, and the wizard closing after submit.
>   - The same spec checks file privacy: the path is under `mechanic-docs/<id>/`; the owner gets 200; anonymous users and another signed-in user get 404.
>   - `tests/db/150` adds the ID-switch rule (12 tests). `application.test.ts` covers resume and payout (8 tests).

---

### [x] P3-T04 · Application status & partner routing · `S`
**Steps:**
- `/partner/status`: Pending (what happens next, typical time), Rejected (reason + "Edit & resubmit"), Suspended (contact support).
- The partner layout guard routes the mechanic by status: draft → onboarding; pending/rejected/suspended → status; approved → partner home.

**Done when:**
- [x] Every status lands on the right screen

**Depends on:** P3-T03 · **Refs:** FR-M-04, FR-M-05

> **Done (2026-12-05):**
> - **Spec changes:**
>   - 08-screens §1.4: the routing rule and what the status screen shows.
>   - 03-data-model: new setting `partner_review_days` (default 2).
> - **Routing:** `partnerPath(status)` in `lib/mechanics/application.ts` decides where each status belongs. `lib/mechanics/partner-routing.ts` (renamed from `onboarding-page.ts`) has the three guards:
>   - `requireApprovedPartner`: home, jobs, earnings, profile. Used in the `(app)` layout gate and again in each page, because a layout doesn't re-run when moving between tabs.
>   - `editableApplication`: the wizard.
>   - `statusScreenApplication`: the status screen.
> - **New technicians:** they now go straight into registration after sign-up. The P3-T02/T03 "Continue registration" and "Application submitted" cards on partner home are gone.
> - **`/partner/status`** (`(setup)` group, no bottom nav):
>   - **Pending:** three "what happens next" steps and the usual time from `partner_review_days`.
>   - **Rejected:** the staff message, the documents to add again, and **Edit & resubmit**, which resumes the wizard.
>   - **Suspended:** no new jobs; contact support.
>   - On every state: call/WhatsApp support (when the owner has set the number) and sign out.
>   - The page refreshes when the app comes back to the foreground, so a decision made meanwhile shows. A refreshed approved partner goes home.
> - **Tests:**
>   - `tests/e2e/partner-status.spec.ts`: draft, pending, rejected, suspended and approved, each opened from home, tabs, wizard and status URLs. Also covers no bottom nav, the Hindi heading, the reason and redo list, and Edit & resubmit.
>   - The onboarding and partner-onboarding specs follow the new routing.
>   - `application.test.ts` (9 tests).
> - **Fix for the P3-T03 CI failure:** a photo picked before the page finished loading its JavaScript was lost, so the selfie preview never appeared. The wizard steps and the submit button are now disabled until hydrated (`useHydrated`, as on the login form), and the e2e waits for that.
> - **Not in this task:** the admin screens that approve or reject (P3-T05), and the approval push notification (Phase 6).

---

### [x] P3-T05 · Admin: partner applications & partner list · `M`
**Steps:**
- `/admin/partners` tabs: Applications (pending_review) / Approved / Rejected / Suspended.
- `/admin/partners/[id]`: profile, skills, area, a document viewer (authorised file route, admin only, `no-store`, zoom), approve / reject (reason required) / suspend / reinstate, job history, ratings.

**Done when:**
- [x] Approving moves the mechanic to approved and the partner app unlocks; every action is in the audit log

**Depends on:** P3-T01, P2-T09 · **Refs:** FR-D-04, FR-D-05

> **Done (2026-12-05):**
> - **Spec changes:**
>   - 03-data-model: new column `mechanics.submitted_at` (migration `0009_mechanic_submitted_at`, which backfills applications already waiting). `submitMechanicApplication` sets it.
>   - 08-screens §1.5: what the list and the detail page show.
> - **`/admin/partners`:**
>   - Tabs with counts: Applications, Approved, Rejected, Suspended. Draft registrations are not listed.
>   - Applications are a queue, oldest submission first, each with how long it has waited.
>   - Search by name, or by the last 4+ digits of the mobile; it stays on the current tab. 25 rows a page.
>   - Partners is now live in the admin menu, and the dashboard's "Needs attention" shows "N partner applications waiting → Review".
> - **`/admin/partners/[id]`:**
>   - Profile, skills, payout on file, and who reviewed it and when.
>   - Documents with their status, plus a full-screen viewer: zoom, rotate, previous/next to compare the ID with the selfie, and open in a new tab. Images come from `/api/files/{id}` (`private, no-store`).
>   - Actions for the current status:
>     - Approve.
>     - Reject: a reason of 5–500 characters, and ticks for the documents to take again.
>     - Suspend: a reason.
>     - Reinstate: an optional note.
>   - The latest 10 jobs, the rating and jobs done, and the partner's audit history.
>   - The services from P3-T01 do the work, each in one transaction with its audit row.
> - **Data:**
>   - `listPartnersForAdmin` and `getPartnerForAdmin` in `lib/data/mechanics.ts`.
>   - `listAuditForTarget` in `lib/data/audit.ts`.
>   - A `mechanicId` filter on `listBookingsForAdmin`.
> - **Tests:**
>   - `tests/db/160-admin-partners.test.ts`: tabs, counts, queue order, name and phone search (LIKE characters literal), paging, `submitted_at`, detail, the audit trail, staff-only access.
>   - `tests/e2e/admin-partners.spec.ts`: dashboard → queue → detail → viewer; reject (reason required, one document to redo), and the technician sees it; approve, and the partner app opens; suspend and the technician is locked out; reinstate. All four actions are checked in `admin_audit_log`. Also the phone layout, the empty state and Hindi.
> - **Not in this task:**
>   - Staff roles and city scoping (`partner.approve` etc.): every admin is a super admin for now.
>   - Masked phone numbers on the detail page and the "reveal" audit.
>   - Customer reviews (Phase 6).
>   - Editing a partner's skills and area (P3-T14 / AC-T06).
>   - Notifying the technician (Phase 6).

---

### [x] P3-T06 · Partner home: online toggle & jobs list · `M`
**Steps:**
- Service `setOnline(session, bool)` (approved only).
- `/partner`: big Online/Offline switch (optimistic), today's summary (jobs, collected amount), next job card.
- `/partner/jobs`: Today / Upcoming / Completed lists.

**Done when:**
- [x] The toggle persists; non-approved mechanics can't go online (tested)

**Depends on:** P3-T04 · **Refs:** FR-M-06, FR-M-08

> **Done (2026-12-05):**
> - **Spec changes:**
>   - 03-data-model `setOnline`: going online needs `approved` (otherwise `MECHANIC_NOT_APPROVED`); going offline is always allowed.
>   - 08-screens §1.4: what home's numbers mean, which job is "next", and what each jobs tab holds.
> - **Service:** `setOnline(actor, isOnline)` in `lib/services/mechanics.ts` locks the row and checks the status in the same transaction. Action: `setOnlineAction` (`lib/actions/partner-app.ts`).
> - **`/partner`:**
>   - A big Online/Offline switch (`role="switch"`). It is optimistic: it flips at once and flips back with a message if saving fails. Taps while a save is in flight are ignored. It is disabled until hydrated.
>   - Today: jobs today (not cancelled), done today, and collected today.
>   - The next job: a job in progress first, otherwise the earliest open job.
> - **`/partner/jobs`:**
>   - Tabs with counts; they are links (`?tab=`).
>   - Today: jobs scheduled today, plus unfinished jobs from earlier days.
>   - Upcoming: unfinished jobs after today.
>   - Completed: newest first, the latest 50.
>   - Each card shows the service, day + slot, area, status, and the amount once completed.
> - **Data:** `getPartnerHome` and `listPartnerJobs` in `lib/data/bookings.ts`. They are for mechanics only and return only the mechanic's own jobs.
> - **Tests:**
>   - `tests/db/170-partner-home.test.ts`: the switch persists, and draft, pending, rejected and suspended partners can't go online but can go offline. Also the tab split, order and counts, collected today, the next-job priority, and mechanic-only access.
>   - `tests/e2e/partner-home.spec.ts`: the switch survives a reload and is saved in the DB; Hindi; one job followed through Today → Completed (home numbers) → Upcoming.
>   - Lesson: with `cacheComponents`, Next keeps visited pages mounted but hidden, so the e2e looks at visible elements only.
> - **Not in this task:**
>   - Opening a job (the cards link once the job detail exists, P3-T08).
>   - Incoming offers and location while online (Phase 4).
>   - Going offline automatically after a while.

---

### [x] P3-T07 · Job state machine services (journey → complete) · `M`
**Steps:**
- Migrations: `estimates` (+ enum), `payments` (+ `payment_method` enum).
- Services in `lib/services/jobs.ts`: `startJourney`, `markArrived`, `verifyStartOtp` (max 5 attempts, lock), `submitEstimate` (server-computed total, revise supersedes), `respondEstimate`, `completeJob` (records payment; checks the amount equals `total_due`). Each runs in one transaction with `SELECT … FOR UPDATE` on the booking.
- Every transition writes `booking_events` and the timestamp columns in the same transaction.
- `test:db`: the full allowed/disallowed transition matrix from 06-module-booking §2.

**Done when:**
- [x] The entire state machine is covered by passing tests

**Depends on:** P2-T03 · **Refs:** 06-module-booking §2, §5, §6

> **Done (2026-12-05):**
> - **Spec changes:**
>   - 06 §2: the guards and error codes for each job step, plus a "Job services" paragraph covering the shared errors, the event names, and when `jobs_completed` goes up.
>   - New: `reviseEstimate` (estimate_sent → inspecting) and `recordPayment`, which records the inspection fee after a rejected estimate. Without `recordPayment` the reject path had no way to record that money.
>   - 06 §5: the 300 m check happens at `markArrived`, and the wrong-OTP behaviour is spelled out.
>   - 06 §6: estimate input limits and rate-card matching by `key`.
>   - 03-data-model: the `estimates` / `payments` columns and the service-function rows.
> - **Migration `0010_estimates_payments`:**
>   - `estimates`: at most one `pending` estimate per booking, enforced by a unique generated `pending_booking_id`.
>   - `payments`.
>   - Enums: `estimate_status`, `payment_method`, `payment_txn_status`.
> - **Services (`lib/services/jobs.ts`):** each step is one transaction. It locks the booking `FOR UPDATE`, checks the role, ownership and status, writes the change and its timestamp, and inserts the event. The status change is also checked against `TRANSITIONS`.
>   - `startJourney`: allowed from 2 h before the slot starts; the mechanic must be `approved`.
>   - `markArrived`: optional GPS position. Distance in the event; > 300 m adds the `location_mismatch` flag and a staff-only `flagged` event.
>   - `verifyStartOtp`: constant-time compare. A wrong code is committed first, then the error is thrown. The 5th wrong code answers `OTP_LOCKED`.
>   - `submitEstimate`: the total is computed on the server. The rate-card max is looked up here, which sets `above_range` and the `estimate_out_of_range` flag.
>   - `reviseEstimate`: the old estimate becomes `rejected` with no `responded_at` (superseded).
>   - `respondEstimate`: customer only. Approve: `total_due` = fee + estimate. Reject: completed, with the fee only.
>   - `completeJob` / `recordPayment`: cash or UPI only. The amount must equal `total_due`, otherwise `PAYMENT_MISMATCH`. Writes a `payments` row and adds 1 to `jobs_completed`.
> - **Error codes:** `OTP_INVALID`, `OTP_LOCKED`, `ESTIMATE_INVALID`, `PAYMENT_MISMATCH` (en + hi messages). Input schemas are in `lib/validation/job.ts`, shared with the coming screens.
> - **Tests (`tests/db/180-job-state-machine.test.ts`, 21):**
>   - The matrix: 9 job actions × 9 statuses. Each action works only from its "From" status; every other status gets `INVALID_TRANSITION`, with no change and no event. Also checked: every state-machine edge has a service.
>   - The approve path and the revise → reject → fee path end to end, including timestamps, events, flags, the payment and the counter. The customer timeline hides `otp_failed` and `flagged`.
>   - The OTP lock, arrival distance, estimate limits, and who may act.
>   - Races: approve vs reject at once, a double tap on Complete, and two estimates at once.
> - **Not in this task:**
>   - The screens (P3-T08+).
>   - Admin force-start and approve-on-behalf (audit-logged), and admin payment adjustments (Phase 7).
>   - Deleting `booking_live_location`, which comes with that table (Phase 4).
>   - Notifications (Phase 6).

---

### [x] P3-T08 · Partner job detail with one primary action · `M`
**Steps:**
- `/partner/jobs/[id]`: customer name + call button (phone visible only within the NFR-S-05 window), address, issue, photos, timeline.
- A sticky bottom action that changes per status: **Start journey → I've arrived → Enter OTP → Send estimate → Complete job**. This task builds the bar and its first three steps; **Send estimate** (P3-T09) and **Complete job** (P3-T10) add their buttons to it together with their screens.
- OTP entry sheet (4 boxes, attempts left, "Call support" after the lock).
- Location permission is **checked** before Start journey (the actual tracking comes in Phase 5).

**Done when:**
- [x] A mechanic can walk through every step on a phone, up to the start code (the estimate and complete steps arrive with P3-T09/T10); invalid actions are never shown

**Depends on:** P3-T07, P3-T06 · **Refs:** FR-M-09, wireframe "Partner — Job detail"

> **Done (2026-12-05):**
> - **Spec changes:**
>   - 08-screens §1.4: the job detail is spelled out — what it shows, the one action per status, the location check, the arrival warning, the start-code sheet.
>   - This task: which steps it owns (the estimate and complete buttons come with P3-T09/T10).
> - **`/partner/jobs/[id]`:**
>   - Header: service, day + slot, booking ID, status.
>   - Customer name + **Call**. The number is shown only from `assigned` until 24 h after `completed`, and never for a cancelled job (NFR-S-05).
>   - Address, landmark, **Navigate** (Google Maps directions to the pin).
>   - Problem, photos, inspection fee / total due, and a job-progress timeline in the partner's words.
>   - Polls the status and refreshes when it changes. Job cards in the lists now open this page.
> - **Bottom bar (`components/partner/job-action-bar.tsx`):** only the step the status allows.
>   - **Start journey:** before the slot's start window it's disabled with the opening time, and switches on by itself when the window opens. It reads the GPS first: permission denied → a "Turn on location" how-to sheet with Try again.
>   - **I've arrived:** takes a fresh GPS reading. More than 300 m from the pin → a "You seem far" sheet first.
>   - **Enter start code:** a sheet with 4 boxes (typing or pasting moves along) and the tries left. Once locked: Call support.
>   - Other states show a one-line status, no button.
> - **Data:** `getBookingForMechanic` now returns the customer's number (inside the window only) and `startCodeTriesLeft` — never the code.
> - **Shared rules:** `lib/bookings/job-rules.ts` holds the start window, the 300 m radius, the 5 tries and the phone window, used by both the services and the screen. Actions are in `lib/actions/partner-jobs.ts`.
> - **Tests:**
>   - Unit `job-rules.test.ts`: start window, phone window, distance text.
>   - DB `050`: phone window and tries left.
>   - e2e `partner-job.spec.ts` (phone):
>     - List → detail; Start journey; the far warning, then "Not yet"; arriving at the pin; a wrong code (4 tries left); the right code → inspecting.
>     - Too early → disabled; blocked location → how-to → Try again; a locked code → support only; a job over 24 h ago → no number; Hindi.
>     - Another partner's job → not found.
> - **Found while testing:** the arrival GPS reading accepted a 30-second-old cached position, so it could reuse the position from the start of the trip. It now always asks for a fresh one.
> - **Not in this task:**
>   - Send estimate / revise (P3-T09) and Complete / record payment (P3-T10).
>   - The in-app map and live tracking (Phase 5).
>   - Admin force-start after a lock.

---

### [x] P3-T09 · Estimate builder & customer approval · `M`
**Steps:**
- `/partner/jobs/[id]/estimate`: quick-pick items from the service's **rate card** (shows the usual range, ADR-020) + custom items, amount input (₹), live total, note, send.
- An item above its rate-card max: a warning for the mechanic, "Above usual range" for the customer, and the booking flag `estimate_out_of_range` for admin.
- Customer booking detail: estimate card (items, total, "inspection fee included") with **Approve** (green) / **Reject** (outline, optional reason). Both sides update via status polling (P2-T08, ~10 s).
- Revise: while the customer hasn't answered, the mechanic can take the estimate back and send a new one (06 §2).

**Done when:**
- [x] Reject → booking completes with the inspection fee only; approve → `in_repair`; totals match the server

**Depends on:** P3-T08 · **Refs:** FR-M-12, FR-C-15, 06-module-booking §6

> **Done (2026-12-05):**
> - **Spec changes (08-screens):**
>   - `/app/bookings/[id]`: what the estimate card shows, Approve / Reject, and that a superseded estimate is never shown.
>   - `/partner/jobs/[id]/estimate`: the builder spelled out (quick picks, custom lines, whole rupees, limits, warning, note, prefill after Revise).
>   - `/partner/jobs/[id]`: what `inspecting`, `estimate_sent` and `in_repair` show.
> - **Builder (`/partner/jobs/[id]/estimate`, `components/partner/estimate-builder.tsx`):**
>   - Only while `inspecting`; any other status goes back to the job. Another partner's job → not found.
>   - Quick picks from the rate card (name in the partner's language, Part/Labour, usual range); a tap adds the line and puts the cursor in its price.
>   - Custom lines: name + Part/Labour.
>   - Whole-rupee prices; above the usual max → an amber warning.
>   - Live repair total and total with the inspection fee; optional note; Send → back to the job.
>   - After a revision the builder starts from the previous estimate's lines and note.
>   - The server still recomputes the total and the "above range" marks from the rate card (P3-T07).
> - **Partner job detail:**
>   - `inspecting` → **Send estimate**.
>   - `estimate_sent` → the estimate card + "waiting" + **Change estimate** (confirm sheet → takes it back → builder).
>   - `in_repair` / `completed` → the estimate card stays as a record.
> - **Customer booking detail:**
>   - Estimate card: lines (rate-card names in the viewer's language), "Above usual range" tags, note, repair total + inspection fee = total to pay.
>   - While `estimate_sent`: **Approve & start repair** (green) / **Don't repair** (outline → sheet with an optional reason and "you pay only the ₹X inspection fee").
>   - After the answer the card shows Approved / Not approved; rejected → "only the ₹X inspection fee is due".
>   - Both sides follow each other by the existing status polling.
> - **Data and actions:**
>   - `getBookingForCustomer` / `getBookingForMechanic` return the visible estimate: the newest one that wasn't superseded, lines labelled in both languages.
>   - `getEstimateBuilder`: rate card + previous estimate, assigned mechanic only.
>   - Actions: `submitEstimateAction`, `reviseEstimateAction` (partner), `respondEstimateAction` (customer).
>   - The estimate limits moved to `lib/bookings/job-rules.ts`, so the builder doesn't pull zod into the browser.
> - **Tests:**
>   - DB `190-estimate-views`: nothing before sending; both parties see the pending estimate with labels; a superseded estimate is never shown; approved / rejected stay visible; builder data, prefill after revise, assigned mechanic only.
>   - e2e `partner-estimate.spec.ts` (phone):
>     - Approve path: empty and nameless lines are refused; a quick pick at ₹3,500 (above ₹3,000) warns; with a custom line the totals are ₹3,900 / ₹4,099; the customer sees the tag and ₹4,099 and approves; the partner's page reaches "In repair" by polling. DB: `in_repair`, total due ₹4,099, flag `estimate_out_of_range`.
>     - Revise → prefilled builder → new price → the customer sees only the new estimate and rejects it with a reason → completed with ₹199 due. DB: the first estimate superseded, the second rejected with `responded_at`, the reason in the event.
>     - Builder before `inspecting` → back to the job; Hindi; another partner → not found.
> - **Found while testing:** a line with no name yet gave its price box and remove button the label "Item name", which read badly and clashed with the name box. They now say "new item".
> - **Not in this task:**
>   - Complete job / record payment (P3-T10).
>   - The estimate on `/admin/bookings/[id]` (listed in 08-screens, not built yet; the `estimate_out_of_range` flag already shows there).
>   - Notifications when an estimate is sent or answered (P6-T03).

---

### [x] P3-T10 · Complete job & payment collection · `S`
**Steps:**
- Complete sheet: shows `total_due`; method Cash / UPI (to the mechanic, or to GharCare's UPI ID from `app_settings` — the customer pays it from the company's printed QR card; an in-app QR needs a QR library, see the note below); confirm.
- The same sheet records the inspection fee after a rejected estimate (`recordPayment`).
- Who got UPI money is stored (`payments.paid_to`; company UPI ID = setting `company_upi_id`) so the Phase 7 ledger knows who holds it.
- Customer sees the "Payment received ₹X via Cash" summary (receipt view; PDF invoice comes in Phase 7).

**Done when:**
- [x] The payment row is created; `payment_status` = paid; the booking is completed

**Depends on:** P3-T09 · **Refs:** FR-M-13, FR-C-18

> **Done (2026-12-05):**
> - **Spec changes:**
>   - 03: enum `payment_payee`, column `payments.paid_to`, setting `company_upi_id`, and the `paidTo` argument of `completeJob` / `recordPayment`.
>   - 06 §2: the two payment rows record who got the money.
>   - 08-screens: the collect sheet on the job detail, and the customer's "to pay" note and receipt.
> - **Migration `0011_payments_paid_to`:** `payments.paid_to` enum(`mechanic`, `company`). Rows already there get `mechanic`.
> - **Services:** `completeJob` / `recordPayment` take an optional `paidTo` (default `mechanic`). `company` is refused for cash, and refused while `company_upi_id` is empty. It is stored on the payment and in the event.
> - **Setting `company_upi_id`:** GharCare's UPI ID, empty by default. Empty = the sheet doesn't offer "UPI to GharCare". Set it with `pnpm db:seed --set company_upi_id=…`.
> - **Partner job detail:**
>   - `in_repair` → **Complete job**; `completed` + unpaid (rejected estimate) → **Record payment**.
>   - Both open the collect sheet (`components/partner/collect-payment.tsx`): the amount to collect, then Cash / UPI to GharCare (with its UPI ID) / UPI to you (with the partner's UPI ID, if any).
>   - Each choice says what to check before confirming. Then **Received ₹X**.
>   - If the amount due changed meanwhile, the server refuses, and the sheet shows the error and the fresh amount.
> - **Customer booking detail:**
>   - While money is due: "To pay: ₹X. Pay the technician by cash or UPI."
>   - After payment: a receipt card with the amount, how it was paid (cash / UPI to GharCare / UPI to the technician), the breakdown, the date and time (IST) and the booking ID.
> - **Tests:**
>   - DB `200-payment-collection`: who got the money; cash or unknown payee to the company refused; company refused while there is no UPI ID; company recorded once it is set (complete and record); the receipt before and after.
>   - DB `180` is unchanged and still passes.
>   - e2e `partner-payment.spec.ts` (phone):
>     - Complete job: three options; the total changes meanwhile → refused, and the new amount is shown; UPI to GharCare → completed. DB: `paid_to = company`. The customer's receipt.
>     - Record payment after a rejected estimate: the customer's "to pay" note first; no company option; cash → the receipt. Hindi button.
> - **Not done here — a payment QR in the app:** drawing a QR needs a new library, and adding one was blocked in this session. Until then the sheet shows GharCare's UPI ID, and the company's own printed QR card (bank / PhonePe Business) is used to collect.
> - **Not in this task:**
>   - Razorpay online payment, the PDF invoice and the ledger (Phase 7).
>   - Admin adjusting the amount due (Phase 7).

---

### [x] P3-T11 · Customer: start OTP & mechanic card · `S`
**Steps:**
- Booking detail shows `OtpDisplay` from `assigned` until the job starts (from `booking_otps`, returned only by the customer's `lib/data` function, only in those statuses), with the copy "Share this code when the technician arrives".
- Mechanic card from `getMechanicPublic()` (photo, name, rating, jobs done, skills, call button). The technician's number comes separately and only inside the NFR-S-05 window, the same rule as the customer's number for the partner.
- The code stays readable offline (06 §9; promised in P2-T07): the booking detail keeps it on the phone and the offline page shows it.

**Done when:**
- [x] The OTP is visible to the customer only; the mechanic API can't fetch it (test)

**Depends on:** P3-T07, P2-T07 · **Refs:** FR-C-12, FR-C-13

> **Done (2026-12-05):**
> - **Spec changes:**
>   - NFR-S-05 now covers both numbers: the customer's for the partner and the technician's for the customer, from `assigned` until 24 h after `completed`, never for a cancelled booking.
>   - 06 §5 and 03 §3a: the code is returned only while `assigned` / `on_the_way` / `arrived` and unused.
>   - 08-screens: the technician card and the start code block on the booking detail.
>   - Offline (02 §8, 06 §9, 08): instead of "a cached booking detail", the SW still caches no app pages. The booking detail keeps the code in `localStorage`, and the offline page shows it.
> - **Start code:**
>   - `getBookingForCustomer` no longer returns it while `pending`. Before, it did, and the page hid it.
>   - New `components/booking/otp-display.tsx`: one big box per digit, the existing "Share this code with the technician when they arrive. Never share it on the phone." copy.
> - **Start code offline (`lib/booking/start-codes.ts`):**
>   - `StartCodeMemory` on the booking detail saves `{booking, service, code}` while the page shows a code and forgets it once it doesn't (job started, cancelled, used).
>   - The offline page (`OfflineStartCodes`) shows what is saved: "AC Repair · Booking GC…", the same code block, "Saved on this phone when you last opened the booking."
>   - Entries expire after 15 days. **Sign out** clears them (`SignOutButton` is now a client component; the form still posts without JavaScript).
> - **Technician card (`components/booking/mechanic-card.tsx`):**
>   - Photo or initial, name, rating or "New", jobs done, skills.
>   - A green **Call** button (`tel:`, "Call {name}"), only while the number is visible.
>   - Outside the window: "The technician's number is hidden once the booking is over."
> - **Data:**
>   - `getBookingForCustomer` returns `mechanicPhone` (null outside NFR-S-05), with a `now` option for tests.
>   - `MechanicPublic` itself still has no phone.
>   - The rule is shared: `customerPhoneVisible` → `phonesVisible` in `lib/bookings/job-rules.ts`.
> - **Tests:**
>   - DB `210-start-otp-technician`:
>     - The code: hidden while pending; shown for assigned / on the way / arrived; gone from `inspecting` on, when cancelled, and once used; another customer gets NOT_FOUND.
>     - Every mechanic-facing read carries no value equal to the code and no `otp`-like key, before the job starts: job detail, assigned list, the three My jobs tabs, home, status poll, estimate builder. The check is proven by finding the code in the owner's own view.
>     - `verifyStartOtp` (wrong and right) never echoes it; staff reads don't carry it either.
>     - The technician's number: through `in_repair`, until 24 h after completion, never while pending or cancelled. The public card never has it.
>   - DB `060`: right after booking (`pending`) the customer no longer gets the code.
>   - Unit `lib/booking/start-codes.test.ts`: save / replace / forget / clear, expiry, bad stored data ignored.
>   - e2e `customer-technician.spec.ts`:
>     - "Finding…" → assigned: card (name, New, 0 jobs done, AC Repair), Call `tel:` link, the code, and the offline page shows it.
>     - Job started → no code, Call stays, and the offline page no longer shows it. Completed 25 h ago → card without Call, plus the hidden-number note.
>     - Hindi: "कॉल करें" and the code while on the way; sign out clears the saved code.
> - **Not in this task:**
>   - The start code by SMS once assigned (P6-T03).
>   - Masked calling (Phase 9, PARKING-LOT).

---

### [~] P3-T12 · Partner PWA polish · `S`
**Steps:**
- The "GharCare Partner" manifest is active on `/partner`; a partner install prompt; a partner-specific icon variant.
- **First-launch language picker** (FR-M-17): full-screen "भाषा चुनें / Choose language" with two big buttons, saved to the profile + cookie, changeable later in Profile.
- Large-text mode check; Hindi copy review with a real mechanic if possible.

**Done when:**
- [ ] A mechanic can install "GharCare Partner" separately from the customer app — everything checkable without a phone passes (own manifest `id`, icons, Chromium reads it without errors, the partner prompt); **pending:** the install on a real Android phone over HTTPS, together with P0-T07 (needs the P0-T10 staging URL)
- [x] The first launch asks for a language once; the partner app then opens in that language

**Depends on:** P3-T06 · **Refs:** ADR-011

> **Status (2026-12-05):** built; only the real-phone install is left (above).
> - **Spec changes:**
>   - ADR-011 amended: `id` and `start_url` = `/partner` for both languages, `scope` = `/`. A per-language scope (`/en/partner`) made switching to Hindi leave the installed app, and the app kept opening the language it was installed in. Also the partner icon set.
>   - 03: `profiles.locale_chosen_at`. 02 (routes) and 08 (§1.4: the picker screen, routing, install prompt).
> - **Migration `0012_profiles_locale_chosen_at`:** null = the partner app shows the picker.
> - **Language picker (`/partner/language`):**
>   - Full screen: partner logo, "भाषा चुनें / Choose language" in both languages, two big buttons **हिंदी** / **English** (each with its name in the other script), "you can change this later in Profile".
>   - A plain form post (`choosePartnerLanguageAction`): saves `preferred_locale` + `locale_chosen_at` and the cookie, then opens `/{language}/partner`.
>   - Every partner screen's guard (`lib/mechanics/partner-routing.ts`) sends a mechanic there until they choose. Afterwards the picker sends you to the partner home (asked once).
>   - Choosing a language in Profile or with the header toggle also counts as a choice. Onboarding in a language doesn't.
> - **The installed app opens in the chosen language:** its start URL `/partner` goes through `proxy.ts`, which uses the saved language.
> - **Partner install:**
>   - Partner manifest: `id` `/partner` (the customer app is `/`), localized name and description, partner icons.
>   - Icons drawn at build time (`lib/brand/partner-icon.tsx`): `/icons/partner-192.png`, `-512`, `-maskable-512`, `-apple-180`. Navy-900 tile, the house, an orange badge with a navy wrench.
>   - The partner layouts link the apple icon. The top bar and the install prompt show the partner mark (`PartnerLogoMark`).
>   - The install prompt says "Install GharCare Partner" / "GharCare पार्टनर इंस्टॉल करें". It is in both partner layouts (wizard and app), not on the picker.
>   - The top bar moved from `partner/layout.tsx` into `(app)` and `(setup)`, so the picker has no chrome.
> - **Large text (Android font scale up to 200%):**
>   - Checked partner home, My jobs, job detail and profile at 130 / 150 / 200 % root text size.
>   - Fixed what broke at 200 %:
>     - The top-bar title now truncates, so the language toggle stays on screen. This also fixes the customer app.
>     - On the job card and the job detail header, the status chip wraps below the name.
>     - The customer row's **Call** button wraps below the name.
> - **Tests:**
>   - DB `010`: onboarding in a language leaves `locale_chosen_at` empty; an explicit choice stamps it; it can't be set directly.
>   - e2e `partner-app.spec.ts` (phone):
>     - Picker: full screen, no navigation; partner screens redirect to it. हिंदी → `/hi/partner/onboarding/personal`, DB + cookie. Asked once; `/partner` opens Hindi. After approval, Profile → English, and `/partner` opens English.
>     - Manifest (`id`, `start_url`, `scope`, names, icons) in both languages, the four icons as PNG, Chromium's manifest check with no errors, the apple icon link, the Hindi install prompt.
>     - No sideways scrolling at 130 % and 200 % on five partner screens.
>   - The signup e2e specs pick a language first (`pickPartnerLanguage` helper).
> - **Not done here:**
>   - Hindi copy review with a real mechanic (owner, on a field visit).
>   - The real-phone install test (P0-T07 / P0-T10).
> - **Known:** opening an `/en/…` partner link switches the saved language to English: the top-bar toggle keeps the cookie in step with the language shown (P1-T06). Links we send (SMS, push, Phase 6) should use the partner's `preferred_locale`.

---

### [~] P3-T13 · E2E: full job loop (two browser contexts) · `M`
**Done when:**
- [x] Playwright: customer books → admin assigns → mechanic journey → arrived → OTP → estimate → customer approves → complete → both sides show completed
- [ ] **Milestone M2**: the same flow is done manually on 2 real phones. **Pending:** it needs staging (P0-T10) and real SMS OTP (P1-T02); the steps are in guides/06 §5 "M2 run"

**Depends on:** P3-T10, P3-T11 · **Refs:** guides/06 §2

> **Status (2026-12-05):** the Playwright part is done; only the real-phone run is left (above).
> - **Test:** `tests/e2e/m2-job-loop.spec.ts`, phone project. Three browsers: the customer and the technician on phones, the admin on a desktop. About 1.3 min alone; the timeout is 300 s.
> - **What it does, all on the real screens:**
>   1. The customer books an AC repair through the wizard.
>   2. The admin finds it by code and assigns the technician. No override reason is needed: the technician has the skill and is free.
>   3. The customer's page shows Assigned, the technician's name, the **Call** button and the start code.
>   4. The technician opens the job from My jobs (customer name and call link) → **Start journey** → **I've arrived**. The customer's page follows each step.
>   5. The technician types the start code **read from the customer's screen**. The code then disappears there.
>   6. The technician sends a rate-card estimate (₹2,500 + ₹199 fee). The customer sees the line and the total, and approves.
>   7. The technician's page moves to *In repair* by itself. **Complete job** → cash → confirmed.
>   8. *Completed* on the technician's, customer's and admin's screens. The customer has the receipt (₹2,699, paid in cash) and nothing left to pay.
>   9. Database: booking completed and paid with this technician; one cash payment collected by them; the timeline events in order (created → assigned → journey_started → arrived → otp_verified → estimate_submitted → estimate_approved → completed).
> - **Not reloaded:** the customer's and admin's pages, which follow by polling (P2-T08). The technician's page follows the approval the same way.
> - **Set in MySQL, as in the other specs:**
>   - The technician's approval and AC skill (onboarding and approval have their own specs).
>   - The "clock": after the assignment the slot is moved to one already open for **Start journey**, so the test doesn't wait until 2 h before the slot.
> - **No map pin:** the e2e address has none (pins come in Phase 4), so **I've arrived** has no distance check here; `partner-job.spec.ts` covers the far-away warning.
> - **Docs:** guides/06 §5 gets an "M2 run" checklist for the two-phone test: the same steps, plus what only a phone shows (location prompt, dialer, Google Maps, the installed app).
> - **Milestone M2** is complete when that run passes.

---

### [x] P3-T14 · Assisted mechanic onboarding (field staff) · `M`
**Steps:**
- `/admin/partners/new` (mobile-friendly; field staff use it on their phone during a visit): mobile number, name, and "I explained the privacy notice and they agreed" → service `startAssistedOnboarding` creates the Better Auth user (phone marked verified) + profile (role mechanic, verbal consent by this admin) + the draft application with `onboarded_by`.
- Then the same four steps as the partner wizard (the same components), saved on the mechanic's behalf. Camera capture of the documents; the photo step uses the back camera.
- Submit → the partner's admin page, where staff can approve straight away (permission `partner.approve`; until staff roles exist (ADR-021) every admin has it).
- The wizard services take `{ onBehalfOf }` for staff; every on-behalf change is audit-logged.
- At their first login the mechanic accepts the privacy notice themselves and picks their language.
- **Moved:**
  - The partner agreement ("accepted in person, by <admin>") goes to P8-L3, together with the in-app acceptance; there is no agreement text yet.
  - The welcome SMS ("log in with this number") goes to P6-T10 with the other SMS. Until then the screen after submitting tells staff what to say.

**Done when:**
- [x] A field agent can fully onboard a mechanic in < 10 min on a phone; the mechanic then logs in with OTP and goes online

**Depends on:** P3-T05 · **Refs:** FR-D-14, ADR-019

> **Done (2026-12-05):**
> - **Specs:** 03 (`startAssistedOnboarding`, the wizard services' `{ onBehalfOf }`, the new audit actions, `verbal_consent_at` also for technicians), 08 (the two admin routes), 09 §6.3, P8-L3 (agreement read-out), P6-T10 (welcome SMS).
> - **Start (`/admin/partners/new`):**
>   - On a phone: the technician's number, name, the privacy notice to read out (Hinglish / Hindi) and "The technician agreed".
>   - Service `lib/services/assisted-onboarding.ts`, one transaction:
>     - finds the account by phone, or creates the Better Auth user (phone verified) + profile (role mechanic, `verbal_consent_at/by`);
>     - then the draft application with `onboarded_by`, and audit `mechanic.onboard`.
>   - Existing numbers:
>     - An account without a role becomes a technician.
>     - A self-started draft is continued; their name and their own consent stay.
>     - A submitted, approved or suspended one opens that partner's page ("already has an application").
>     - Customer, staff or deleted accounts → `NOT_A_MECHANIC`.
>   - The "Onboard partner" button is on `/admin/partners`.
> - **The wizard for them (`/admin/partners/new/[id]/…`):**
>   - The partner wizard's own screens. The page bodies moved to `components/partner/onboarding-screens.tsx`, used by both apps.
>   - The step components take a `WizardTarget` (where the steps live, where Submit leads, whose application) instead of the locale.
>   - A banner says "Registering <name> · <mobile> for them". The photo step opens the back camera (`capture="environment"`). Opening `…/new/[id]` resumes at the first incomplete step.
>   - Once submitted, the wizard is closed (it opens the partner page).
> - **Services:**
>   - `updateMechanicProfile`, `setMechanicSkills`, `uploadMechanicDocument`, `removeMechanicDocument`, `submitMechanicApplication` and `setAvatar` take `{ onBehalfOf }`. Only staff may pass it; the same draft/rejected rules apply.
>   - Files are owned by the technician, under their folder, so they can see them later.
>   - Every change for them writes `mechanic.assisted_edit` (step and field names or document type — never the values) or `mechanic.assisted_submit`.
>   - New `lib/data/mechanics.ts` `getApplicationForAdmin`; the guard is `lib/mechanics/assisted-routing.ts`.
> - **After submit:** the partner page shows "Application submitted", what to tell the technician (open GharCare Partner, log in with this number; language and privacy notice at the first login), and a jump to Approve / Reject. The profile shows "Onboarded by", and the audit history has the new rows.
> - **Permissions:** until staff roles (ADR-021), every admin can onboard and approve. `partner.onboard_assisted` / `partner.approve` (and `field_can_approve`) come with them.
> - **Tests:**
>   - DB `220-assisted-onboarding` (9 tests):
>     - a new number (account, profile, draft, `onboarded_by`, audit);
>     - name and consent required, and nothing created without them;
>     - customer, staff or deleted numbers refused;
>     - an account without a role, and a self-started draft;
>     - submitted, approved and suspended applications not reopened;
>     - staff only;
>     - the full wizard for them: files owned by the technician, the audit sequence with no values, then approve;
>     - frozen after submit; forbidden for a technician or customer; unknown ids;
>     - their own later OTP login into the same account.
>   - e2e `admin-onboard-partner.spec.ts` (phone):
>     - The demo admin registers a technician through every step: back-camera photo, skills, Voter ID front and back, UPI, review, submit.
>     - They approve in the same visit (well under 10 min). The DB has `onboarded_by`, the verbal consent, and an audit trail from `mechanic.onboard` to `mechanic.approve`. "Onboarded by" shows on the page.
>     - The same number again opens the partner page, and the wizard URL redirects.
>     - The technician then logs in with OTP, accepts the privacy notice (name prefilled), picks English and goes online.
>     - A customer's number is refused.
>   - The partner wizard's own e2e (`partner-onboarding`) still passes on the shared screens.
> - **Not in this task:**
>   - The partner agreement read-out (P8-L3).
>   - The welcome SMS (P6-T10).
>   - Editing an approved partner's skills and area (AC-T06).
>   - A real field visit with real SMS OTP (needs P1-T02 and staging).

---

### [x] P3-T15 · Stores & in-house technicians · `M`
**Steps:**
- Migration `0013_stores`: `stores` table + the `mechanics.store_id` foreign key (`employment_type` and `store_id` exist since P2-T01). `lib/data/stores.ts`: public read of active stores (cached, tag `stores`), staff list / create / update with audit (03 §4).
- Admin: `/admin/stores` (list, add, edit; lat/lng typed in, the map pin comes with Phase 4) and "Add in-house technician" at `/admin/partners/in-house/new` (phone, name, store, skills, verbal privacy consent; approved immediately, no documents, no payout fields) through `createInHouseTechnician` (`lib/services/in-house.ts`). Partners list: type filter + "In-house" chip; partner page: the store instead of payout.
- Partner app: in-house technicians use the same app; the Earnings tab and screen are hidden for them (the ledger arrives in P7-T04, which skips them), and the collect sheet has no "UPI to my account" (the service refuses it too).
- Contact page: "Our stores" from the active stores.
- Dispatch hook for later (P4-T07): setting `dispatch_prefer_in_house` (default on) — the assign picker lists in-house technicians first now; the score bonus is written into 06 §4 for P4-T07.
- Tests: `test:db` for stores (rules, audit, public read) and in-house creation (new / no-role / customer / existing technician / inactive store) and the UPI rule; e2e: admin adds a store and an in-house technician, who logs in with OTP, goes online and completes a job.

**Done when:**
- [x] Admin creates the store and an in-house technician, who logs in with OTP, goes online and completes a job; no commission entry is created for them

**Depends on:** P3-T07, P3-T14 · **Refs:** ADR-028

> **Done (2026-12-05):**
> - **Specs:** 03 (`stores` columns and `opening_hours` shape, the `store_id` FK, `createStore` / `updateStore`, `createInHouseTechnician`, the in-house UPI rule on `completeJob` / `recordPayment`, audit actions `store.create` / `store.update` / `mechanic.create_in_house`, setting `dispatch_prefer_in_house`), 06 §4 (in-house score bonus) and §8 (no ledger for in-house), 08 (Contact stores, partner nav, the new admin routes), 09 (IA "Stores", §6.3, §6.4), P4-T07 (the bonus and its test), P7-T04 (no ledger entries for in-house).
> - **Stores:**
>   - Migration `0013_stores`: the `stores` table and the `mechanics.store_id` → `stores` foreign key.
>   - `lib/data/stores.ts`: public `listActiveStores`; staff `listStoresForAdmin` (with technician counts), `getStoreForAdmin` (with its technicians), `listStoreCities`, `createStore` / `updateStore`. The city must be a service-area city; an update writes and audits only the changed fields. No delete: deactivate.
>   - Validation `lib/validation/stores.ts`: name, address, Indian mobile or empty, `HH:MM` hours with open < close, closed days in weekday order (open at least one day), lat/lng both or neither and inside India.
>   - Admin `/admin/stores` (list: hours, phone, technicians, Active/Inactive), `/admin/stores/new` and `/admin/stores/[id]` (form + the store's in-house technicians + "Add in-house technician"). "Stores" is in the admin sidebar.
>   - Contact page: "Our stores" — address, hours ("Closed on Sun"), Call and Directions (Google Maps) links. Cached under the `stores` tag (`lib/stores/cached.ts`); the form's action expires it. No database (CI build) → the section is left out.
> - **In-house technicians:**
>   - `lib/services/in-house.ts` `createInHouseTechnician`, one transaction: finds or creates the account (phone verified) → profile (role mechanic, verbal consent by this admin) → mechanic (`in_house`, `approved`, store, the store's city, `onboarded_by` / `reviewed_by` = the admin) → skills → audit. A new number or an account with no role; customer / staff / deleted numbers → `NOT_A_MECHANIC`; anyone with a technician record → new error `ALREADY_TECHNICIAN`; an inactive store or unknown skill → `VALIDATION`. The phone lookup is shared with assisted onboarding (`lockAccountByPhone`).
>   - `/admin/partners/in-house/new` (works on a phone): number, full name, store (preselected from the store page), skill chips, and a privacy notice to read out (no ID documents mentioned). Then their partner page with "In-house technician added" and what to tell them.
>   - Partners list: a Type filter All / Partners / In-house (`?type=`, kept with tabs and search; counts follow it), an "In-house" chip, and an "Add in-house technician" button. Partner page: "In-house · <store>" next to the status, the store instead of payout, no empty documents section.
> - **Partner app:**
>   - The bottom nav moved into `components/partner/partner-nav.tsx` (streamed behind an empty bar): in-house technicians get Home · Jobs · Profile. `/partner/earnings` sends them home. `requireApprovedPartner` now also returns `inHouse`.
>   - The collect sheet has no "UPI to you" for them, and `completeJob` / `recordPayment` refuse `upi_direct` to the technician for in-house (`VALIDATION`). Cash and UPI to GharCare work as before.
> - **Dispatch hook:** setting `dispatch_prefer_in_house` (default true). The admin assign picker shows an "In-house" chip and, while the setting is on, lists in-house technicians before partners within the same group (skilled and free, same city). The score bonus (+0.2) is written into 06 §4 for P4-T07.
> - **"No commission entry":** there is no ledger yet (P7-T04), so a job writes only the `payments` row. P7-T04 now says in-house technicians get no ledger entries and has a test for it.
> - **Tests:**
>   - DB `230-stores-in-house` (11 tests): store input tidying, rules and audit; staff only; updates that change nothing write nothing; deactivated stores leave the public list; in-house creation (new number, consent required, no-role account, refused numbers, existing technicians, inactive store, unknown skills, non-staff) with the staff views; going online; the UPI rule on both payment services; the picker order with the setting on and off.
>   - Unit `lib/stores/hours.test.ts` (wall-clock times, closed days, Directions link).
>   - e2e `admin-in-house.spec.ts`: the demo admin adds a store from the sidebar (the Contact page lists it with hours, Call and Directions), adds an in-house technician from the store page, finds them with the In-house filter, and assigns a customer's AC booking from the picker (In-house chip, no override). The technician logs in with OTP, accepts the privacy notice, picks English, goes online, has no Earnings tab (and the URL sends them home), and completes the job in cash — no "UPI to you". The booking was moved to "In repair" in MySQL; M2 covers the middle steps.
> - **Not in this task:** moving a technician to another store or turning a partner into an in-house one (with skills & area editing, AC-T06), the store map pin (Phase 4), the dispatch bonus itself (P4-T07), a cash handover report for in-house cash (later).
