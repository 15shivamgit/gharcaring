# 00 — Overview

| | |
|---|---|
| Product | **GharCare** — home-appliance repair & service marketplace |
| Tagline | *Your Home, Our Responsibility* |
| Platforms | Responsive website + installable PWA (customer app + partner app). Native Android wrapper later (Phase 9) |
| Launch region | Bihar — pilot in **Begusarai**, then Patna, Samastipur, Khagaria, Muzaffarpur, Darbhanga |
| Languages | English (default) + Hindi (toggle always visible) |
| Doc status | v1.0 — 2026-12-02 |

---

## 1. Problem

In tier-2/3 towns of Bihar, getting an appliance repaired is painful:

- **Trust:** you don't know whether the technician is skilled or honest. Prices are unclear, and repairs often start without asking.
- **Discovery:** good technicians are found through word of mouth. There is no reliable way to book one.
- **Uncertainty:** "Mechanic aa raha hai" can mean 30 minutes or 3 hours. There is no visibility.
- **For technicians:** skilled local mechanics depend on shop walk-ins and referrals. Their work is irregular and they have no digital presence.

## 2. Solution

A simple, fast, Hindi-friendly app where:

- **Customers** pick a service, drop a pin on their home, choose a slot and book. They **see the mechanic coming live on a map**, approve the price **before** repair starts, and pay after the work is done.
- **Mechanics (partners)** register, get verified, go online, receive nearby jobs, navigate to the customer, and track their earnings.
- **GharCare operations (admin)** verify mechanics, monitor bookings live, step in when something goes wrong, and manage prices and service areas.

## 3. Users (personas)

| Persona | Description | Key needs |
|---|---|---|
| **Customer — "Sunita, 38, Begusarai"** | Homemaker, mid-range Android phone, prefers Hindi, uses WhatsApp and UPI daily | Book in under 1 minute, clear price, trusted technician, knows when they'll arrive |
| **Customer — "Rahul, 27, Patna"** | Salaried, English/Hinglish, books for parents too | Book for another address, live tracking, online payment, invoice |
| **Mechanic — "Amit, 32"** | 8 yrs AC/fridge experience, low-cost Android phone, Hindi, patchy 4G | Steady jobs nearby, simple app, fair and timely pay, few taps |
| **Admin — GharCare ops** | 1–3 people at the start, desktop + mobile | See everything, assign fast, verify partners, handle complaints |

## 4. Services at launch

| Service | Indicative inspection fee* |
|---|---|
| AC Repair & Service | ₹199 |
| Fridge Repair | ₹149 |
| RO / Water Purifier Service | ₹99 |
| Geyser Repair & Installation | ₹149 |
| Induction / Cooktop Repair | ₹149 |
| Washing Machine Repair | ₹199 |

\*These are the prototype values. The business must confirm them before launch. Prices are stored in the database and admin can edit them. Each service also has a **rate card** of indicative repair prices shown to customers (FR-C-23).
**The pilot launches with 2–3 in-season services only** (see `04-roadmap.md` "Pilot plan"). The rest are switched on later from the admin panel.
Out of scope: emergency electrical work, gas pipeline work.

## 5. Scope

### In scope (v1, Phases 0–8)
- Phone-OTP login for customers, mechanics and admins
- Service catalog, booking with address pin and time slot, booking history
- Mechanic self-registration with document upload and admin verification
- Partner app: online/offline, job offers, accept, navigate, start-job OTP, estimate, complete
- Auto-dispatch to the nearest eligible mechanic, with admin manual override
- **Live mechanic location tracking** for the customer while the mechanic is on the way
- Estimate approval before repair starts
- Payments: **cash, UPI and online (Razorpay)** — all available from the pilot (ADR-010)
- Push notifications, ratings & reviews, invoices, mechanic earnings
- **Admin console & website CMS** (`09-module-admin-console.md`): dashboard, live map, bookings (including phone/WhatsApp bookings by ops), partners (including assisted onboarding), customers, services & rate cards, areas, website content (home page, banners, FAQs, testimonials, legal pages, SEO), notification templates, reports, staff roles, settings
- Warranty re-visits, first-party funnel analytics
- Hindi + English, installable PWA, works on low-end Android and slow networks

### Out of scope for v1 (see PARKING-LOT)
- Native background location (comes in Phase 9 via Capacitor)
- Masked calling, in-app chat, WhatsApp notifications (Phase 9)
- Coupons, referrals, AMC subscription plans
- Spare-parts inventory, multi-franchise accounting

## 6. Success metrics (first 3 months after pilot launch)

| Metric | Target |
|---|---|
| Time to complete a booking (customer) | < 60 seconds (median) |
| Bookings assigned to a mechanic within 10 min | ≥ 85% |
| Mechanic arrives within the chosen slot | ≥ 90% |
| Completed bookings with rating ≥ 4★ | ≥ 85% |
| Repeat customers within 90 days | ≥ 25% |
| Lighthouse mobile performance score (public pages) | ≥ 90 |
| Core Web Vitals (p75, field) | LCP ≤ 2.5 s · INP ≤ 200 ms · CLS ≤ 0.1 |

## 7. Guiding principles

1. **Trust first.** Verified mechanics, price shown upfront, no repair without approval, start-job OTP.
2. **Fast on cheap phones.** Every feature must work on a ₹8,000 Android phone over 4G. See `guides/04-performance-budget.md`.
3. **Hindi-first friendliness.** Big text, icons with labels, few words, no jargon.
4. **Fewest taps.** Booking takes 3 steps or fewer. Mechanic actions are one big button per step.
5. **Privacy by design.** Location is shared only during an active job. Collect only the data we need (DPDP Act).
6. **Small, shippable steps.** Every task ends in something that can be tested.

## 8. Glossary

| Term | Meaning |
|---|---|
| **Customer** | Person who books a service |
| **Mechanic / Partner / Technician** | Service professional. In code: `mechanic`. In the UI: "GharCare Partner" |
| **Admin / Ops** | GharCare staff using the admin panel |
| **Booking** | One service request, from creation to completion |
| **Offer** | A booking offered to one mechanic, who can accept or reject it within a time limit |
| **Dispatch** | Process of finding and assigning a mechanic to a booking |
| **Inspection fee** | Fixed visit and diagnosis fee, shown before booking |
| **Estimate** | Repair cost (parts + labour) the mechanic proposes after inspection. The customer approves or rejects it |
| **Start OTP** | 4-digit code shown to the customer. The mechanic enters it to start the job, which proves the visit happened |
| **Service area** | City or zone where GharCare operates |
| **PWA** | Progressive Web App — website installable like an app |
| **Data-access layer** | Server-only code in `web/lib/data/*` that checks session, role, city scope and ownership before reading or writing any row (ADR-030) |
| **Service function** | Server-only function in `web/lib/services/*` that makes a core state change (booking transition, dispatch, OTP check, money) in one database transaction (business logic lives here, ADR-030) |
