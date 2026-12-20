# 01 — Requirements

Each requirement has an ID that task files reference. Priority: **P0** = must have for pilot · **P1** = must have for public launch · **P2** = later.
"Phase" is the roadmap phase in which it gets built (see `04-roadmap.md`).

---

## A. Common (all roles)

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-A-01 | User signs in with an Indian mobile number and a 6-digit SMS OTP. No passwords | P0 | 1 |
| FR-A-02 | A first-time user picks a role: **"I need a service"** (customer) or **"I am a technician"** (mechanic). Admins are only created by another admin | P0 | 1 |
| FR-A-03 | The user can switch the UI language between हिंदी and English at any time. The choice is remembered | P0 | 1 |
| FR-A-04 | The user can edit name, photo and preferred language | P0 | 1 |
| FR-A-05 | The user can sign out, and can request account deletion (DPDP right to erasure) | P1 | 8 |
| FR-A-06 | The app can be installed (PWA) on Android and iOS. It opens full screen with the GharCare icon | P0 | 0 |
| FR-A-07 | The app shell loads offline and shows a friendly "You are offline" state. The last loaded bookings stay visible | P1 | 0, 6 |
| FR-A-08 | Notification centre lists all notifications. Unread ones are highlighted | P1 | 6 |
| FR-A-09 | Help & support: call/WhatsApp support button, FAQ page | P0 | 2 |
| FR-A-10 | **Floating WhatsApp button** on public pages (number, prefilled message en/hi and visible pages set in admin) | P0 | 2 |
| FR-A-11 | **Contact page form**, **"Request a call back"** on service pages and **"Become a partner" enquiry** → stored as leads, with an auto-reply SMS/WhatsApp optional | P0 | 3 (AC-T23) |
| FR-A-12 | **"Do we serve my area?"** pincode check on the home and service pages (instant, before login) | P1 | 4 |
| FR-A-13 | Announcement bar, hero slides, popups, menus, footer and theme preset all come from admin settings/CMS (`09-module-admin-console.md §7.6`) | P0 | AC track |

## B. Customer

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-C-01 | Home screen shows service categories with icon, name, starting price and a short description | P0 | 2 |
| FR-C-02 | Customer can save multiple addresses (Home, Office, Parents…) with house no., area, landmark, city, pincode | P0 | 1 |
| FR-C-03 | Customer sets the exact location of an address by dropping a pin on a map, or with "Use my current location" | P0 | 4 |
| FR-C-04 | Address search with autocomplete (Indian addresses) | P1 | 4 |
| FR-C-05 | Booking flow in at most 3 steps: (1) service + problem, (2) address, (3) date & time slot + review → confirm | P0 | 2 |
| FR-C-06 | Customer can describe the problem from quick picks ("Not cooling", "Water leakage", …) plus optional text | P0 | 2 |
| FR-C-07 | Customer can attach up to 3 photos of the appliance or problem | P1 | 2 |
| FR-C-08 | Inspection fee and the "repair cost is extra, only after your approval" note are shown before confirming | P0 | 2 |
| FR-C-09 | Booking is rejected with a clear message if the address is outside active service areas | P0 | 4 |
| FR-C-10 | After booking, the customer sees a booking code (e.g. `GC2612-00042`) and a status timeline | P0 | 2 |
| FR-C-11 | "My bookings" lists upcoming and past bookings with status chips | P0 | 2 |
| FR-C-12 | Booking detail shows: status timeline, mechanic name, photo, rating, skills and a call button (only once assigned) | P0 | 2, 3 |
| FR-C-13 | Customer sees the **start OTP** on the booking detail after a mechanic is assigned | P0 | 3 |
| FR-C-14 | **Live tracking**: while the mechanic is on the way, the customer sees the mechanic's position moving on a map with ETA and distance | P0 | 5 |
| FR-C-15 | Customer receives the mechanic's estimate (items, parts, labour, total) and can **Approve** or **Reject** it. If rejected, only the inspection fee is due | P0 | 3 |
| FR-C-16 | Customer can cancel free of charge before the mechanic starts the journey. After that, the cancellation policy applies (see 06-module-booking §7) | P0 | 2 |
| FR-C-17 | Customer can reschedule (change date/slot) before the mechanic starts the journey | P1 | 2 |
| FR-C-18 | At completion the customer chooses **Cash**, **UPI** (mechanic/company QR) or **Online via Razorpay** (UPI/cards/netbanking). All three are available at the pilot (ADR-010) | P0 | 3 (cash/UPI) · 7 (online) |
| FR-C-19 | Customer can rate the mechanic (1–5★) with optional tags and a comment after completion | P1 | 6 |
| FR-C-20 | Customer can download or share a PDF invoice | P0 | 7 |
| FR-C-21 | Customer can raise a complaint on a booking (within 7 days of completion) | P1 | 8 |
| FR-C-22 | Customer gets notified about: booking confirmed, mechanic assigned, on the way, arrived, estimate received, completed | P0 | 6 |
| FR-C-23 | **Price rate card:** each service page and booking step 1 show indicative price ranges for common repairs (e.g. "Gas refill ₹1,500–2,500"), editable by admin | P0 | 2 |
| FR-C-24 | **Seasonal featured services:** admin can feature services on the home screen (e.g. Geyser in winter, AC in summer) | P1 | 2 |
| FR-C-25 | **Free warranty re-visit:** within the warranty period (default 30 days, Q8), the customer can request a free re-visit for the same problem from the completed booking. Admin approves; the same mechanic is preferred | P1 | 8 |
| FR-C-27 | **Track without login:** `/track` — booking code + registered phone → shows status, slot, technician first name and ETA band only (no address, no OTP, no live map). Rate-limited: 5 wrong tries / 15 min per IP and per booking ID (right answers don't count; P6-T11) | P1 | 6 |
| FR-C-26 | **SMS status updates for phone-booked customers** (no app): booking confirmed, technician assigned (name + phone), on the way, start OTP, completed with amount. Uses DLT-approved transactional templates | P0 | 6 |

## C. Mechanic (Partner)

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-M-01 | Registration: name, photo, skills (service categories), experience (years), base city, service radius (km), languages spoken | P0 | 3 |
| FR-M-02 | Document upload: **masked Aadhaar** (last 4 digits only) or Voter ID / Driving Licence / PAN (front/back), selfie, optional skill certificate. Stored privately. A full Aadhaar number is never collected (ADR-017) | P0 | 3 |
| FR-M-03 | Payout details: UPI ID or bank account (name, account no., IFSC) | P1 | 3 |
| FR-M-04 | Application status screen: Pending review / Approved / Rejected (with reason) / Suspended | P0 | 3 |
| FR-M-05 | Only **approved** mechanics can go online and receive jobs | P0 | 3 |
| FR-M-06 | Online/Offline toggle on the partner home screen | P0 | 3 |
| FR-M-07 | Job offer screen: service, area, distance, slot, fee. Accept/Reject with countdown (default 90 s) | P0 | 4 |
| FR-M-08 | "My jobs": today, upcoming, completed | P0 | 3 |
| FR-M-09 | Job flow buttons, one per step: **Start journey → Arrived → Enter OTP → Send estimate → Complete** | P0 | 3 |
| FR-M-10 | "Navigate" opens Google Maps turn-by-turn to the customer's pin (deep link, no API cost) | P0 | 4 |
| FR-M-11 | While on the way, the app shares live location. The screen stays awake (Wake Lock) and the app warns if GPS is off | P0 | 5 |
| FR-M-12 | Estimate builder: add items (part/labour) with price. Total is auto-calculated | P0 | 3 |
| FR-M-13 | Mark payment collected (cash / UPI) on completion | P0 | 3 |
| FR-M-14 | Earnings: today / week / month, per-job breakdown, commission, pending payout | P1 | 7 |
| FR-M-15 | Mechanic sees their rating and reviews | P1 | 6 |
| FR-M-16 | Mechanic can set availability days/hours (weekly schedule) | P2 | 9 |
| FR-M-17 | On first launch, the partner app asks the mechanic to choose a language (हिंदी / English) with big buttons, even though the site default is English | P0 | 3 |

## D. Admin (Operations)

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-D-01 | Dashboard: today's bookings by status, unassigned bookings alert, online mechanics count, revenue today | P0 | 2 |
| FR-D-02 | Bookings list with filters (status, city, date, service) and search by code or phone | P0 | 2 |
| FR-D-03 | Booking detail: full timeline (booking_events), customer, mechanic, estimate, payments. Actions: assign/reassign, cancel, add note | P0 | 2 |
| FR-D-04 | Partner applications queue: view documents, approve / reject with reason, suspend | P0 | 3 |
| FR-D-05 | Partners list: status, skills, city, rating, jobs done, online now | P0 | 3 |
| FR-D-06 | **Live map**: all online mechanics + active bookings | P1 | 5 |
| FR-D-07 | Manage service categories: name (hi/en), icon, inspection fee, active flag, sort order | P0 | 2 |
| FR-D-08 | Manage service areas (cities with centre + radius, active flag) | P0 | 4 |
| FR-D-09 | Settings: offer timeout, dispatch radius, commission %, cancellation fee, support phone | P1 | 4 |
| FR-D-10 | Complaints queue | P1 | 8 |
| FR-D-11 | Payouts report: amount owed per mechanic, mark as paid | P1 | 7 |
| FR-D-12 | Only users with role `admin` can open `/admin`. Every admin action is written to an audit log | P0 | 2 |
| FR-D-13 | **Assisted (phone) booking:** admin creates a booking for a customer who called or messaged on WhatsApp: phone number, name, address (with map pin), service, slot, issue. The customer account is created if it doesn't exist. Booking source is recorded (`phone` / `whatsapp` / `walk_in`). The customer gets an SMS with the booking code and a login link (phone prefilled) | P0 | 2 |
| FR-D-14 | **Assisted mechanic onboarding:** admin (or field staff with admin role) registers a mechanic on their behalf — profile, skills, area, document photos — and can approve in the same visit. The mechanic later logs in with their own phone OTP | P0 | 3 |
| FR-D-15 | **Funnel & ops analytics:** admin sees the booking funnel (service viewed → step 1 → step 2 → step 3 → confirmed), drop-off per step, bookings by source/city/service, and map lookup failures | P1 | 8 |
| FR-D-16 | Admin approves or rejects warranty re-visit requests | P1 | 8 |
| FR-D-17 | **Leads & enquiries pipeline** (contact, callback, partner enquiry, area interest, bulk/AMC): status, assignee, notes, follow-up reminders, convert to booking/partner; **subscribers** screen with export | P0 | AC track (Phase 3) |
| FR-D-18 | **Website control:** menus, hero slides, announcement bar, popups, theme preset, redirects, tracking IDs, site/business/grievance details — all editable with draft/publish where relevant | P0 | AC track |
| FR-D-19 | **Exports** (CSV/XLSX/PDF) from every list, using the current filters, permission-gated and audit-logged | P1 | AC track |

---

## E. Non-functional requirements

### Performance (see `guides/04-performance-budget.md`)
| ID | Requirement |
|---|---|
| NFR-P-01 | Core Web Vitals at p75 on mobile: **LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1** |
| NFR-P-02 | Lighthouse mobile performance ≥ 90 on public pages and ≥ 80 on app pages |
| NFR-P-03 | Our own client JS on top of the Next.js framework baseline (~189 KB gzip measured for 16.4): public pages ≤ +25 KB, app pages ≤ +60 KB. The map library loads only on map screens (ADR-026) |
| NFR-P-04 | A repeat visit with a warm service-worker cache shows the UI in < 1 s |
| NFR-P-05 | Works on Android 9+ Chrome, iOS 16.4+ Safari, 2 GB RAM devices, slow 4G |

### Usability & accessibility
| ID | Requirement |
|---|---|
| NFR-U-01 | WCAG 2.2 AA colour contrast (text ≥ 4.5:1, large text/icons ≥ 3:1) |
| NFR-U-02 | Touch targets: primary actions and form fields ≥ 48 px tall; compact controls (header and toolbar buttons, small buttons, chips, back links) ≥ 44 × 44 px; links in footers and text lists ≥ 24 px tall or spaced 24 px apart (WCAG 2.2 §2.5.8) — refined in P8-T11. Base font size 16 px. Hindi text line-height ≥ 1.6 |
| NFR-U-03 | Every icon has a text label. Every form error tells the user how to fix it |
| NFR-U-04 | All UI text comes from translation files (no hard-coded strings) |
| NFR-U-05 | Every screen has loading (skeleton), empty and error states |

### Security & privacy (see `guides/05-security-privacy.md`)
| ID | Requirement |
|---|---|
| NFR-S-01 | The browser never connects to the database. Every read and write goes through server code that calls the data-access layer (`web/lib/data/*`), which checks session, role, city scope and ownership. Default is deny; a query without a permission check is a bug (ADR-030) |
| NFR-S-02 | Database credentials and server secrets (`DATABASE_URL`, auth secret, cron secret, API keys) are never sent to the browser |
| NFR-S-03 | Mechanic documents and booking photos sit in a private folder on the hosting disk, outside `public/`. Access is only through an authorised route handler that checks the permission on every request (ADR-030) |
| NFR-S-04 | The mechanic's live location is visible only to the booking's customer and to admins, and only while status is `on_the_way` or `arrived` |
| NFR-S-05 | The customer's and the technician's phone numbers are visible to each other only from `assigned` until 24 h after `completed`, never for a cancelled booking (masked calling comes later, Phase 9) |
| NFR-S-06 | Rate limits (stored in MySQL): OTP requests per phone and per IP (default 3 per phone / 15 min, 20 per IP / hour), at most 5 bookings per customer per day, at most 5 start-OTP attempts per booking |
| NFR-S-07 | Comply with the DPDP Act 2023 & DPDP Rules 2025: consent notice at signup, purpose limitation, deletion requests, breach process |
| NFR-S-08 | Money is stored as integer paise. Payment status is verified server-side only (webhooks/signature) |

### Reliability & operations
| ID | Requirement |
|---|---|
| NFR-R-01 | Hostinger's automatic backups (frequency to confirm in P0-T13) **plus** our own weekly database export via cron, copied off the server. Restore tested before the pilot |
| NFR-R-02 | Errors are reported to Sentry, with alerts to the ops phone/email |
| NFR-R-03 | Uptime target 99.5% (shared hosting; Hostinger's uptime guarantee applies) |
| NFR-R-04 | Every booking state change is recorded in `booking_events` (append-only) |
| NFR-R-05 | Hosting in an India data centre (pick it when buying the Hostinger plan; confirm availability in P0-T13) for low latency and data locality |
| NFR-R-06 | **Capacity:** the app fits Hostinger Business limits (ADR-030, `02-architecture.md §9`): ≤ 120 processes shared, 60 concurrent requests, 3 GB RAM, 3 GB per database, 75 DB connections, 120 s per request. DB pool ≤ 10 connections, cron batches finish well under 120 s, polling endpoints stay cheap. Hitting a limit is a trigger to move to Supabase |

### Maintainability
| ID | Requirement |
|---|---|
| NFR-M-01 | TypeScript strict mode. Database types are inferred from the Drizzle schema (`web/lib/db/schema/`) |
| NFR-M-02 | Every database change is a versioned migration generated by `drizzle-kit` into `web/db/migrations/`, reviewed like code and applied with `pnpm db:migrate` |
| NFR-M-03 | CI runs lint, type-check, unit tests, DB integration tests (`pnpm test:db`, incl. permission checks per role) and build on every PR |
| NFR-M-04 | Analytics adds **no heavy third-party script**: page views and all other events are first-party (`analytics_events`, sent with `sendBeacon`), with no personal data in event properties (ADR-018, ADR-030) |
