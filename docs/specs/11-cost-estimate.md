# 11 — Cost Estimate (pilot in Begusarai)

Prepared 2026-12-02. All numbers are **estimates in ₹** (USD at ~₹85). Vendor prices were researched in `05-external-services.md`. Local business costs (rent, salaries, tools) are rough Begusarai ranges — **verify locally before budgeting**. Prices change; re-check before paying.

Business model (owner, 2026-12-02): GharCare runs **its own store (service hub)** and employs **its own technicians**, plus verified partner mechanics. Customers book from the website or the **Play Store app**, and GharCare sends a technician to their home (ADR-028, ADR-029).

Tech stack for the pilot (ADR-030): **everything on one Hostinger Business plan** — the Next.js app, MySQL database, files and cron. No Supabase or Vercel bills during the pilot.

---

## A. Technology — one-time

| Item | Cost (₹) | Notes |
|---|---|---|
| Domain (`.in` / `.com`, 1 year) | 800 – 1,500 | Renews yearly |
| Google Play developer account | ~2,200 | One-time $25. Lists both apps (GharCare + GharCare Partner) |
| DLT registration for SMS (entity + sender ID + templates) | 0 – 6,000 | Depends on the telecom DLT portal used |
| Hostinger **Business** web hosting, prepaid 12–48 months at the intro price | ~6,000 – 12,000 | Required: Business is the cheapest Hostinger plan that runs Node.js (Single/Premium can't). Covers app + MySQL + files + cron. Renewal is higher. Price: **confirm on hostinger.in** |
| A cheap Android test phone (if you don't have one) | 7,000 – 9,000 | To test on the kind of phone mechanics and customers use |
| Apple App Store (optional, later) | ~8,500 / year | Not needed for the pilot. iPhone users can install the PWA from Safari |
| **Subtotal** | **≈ 16,000 – 31,000** | 800 + 2,200 + 0 + 6,000 + 7,000 = 16,000 · 1,500 + 2,200 + 6,000 + 12,000 + 9,000 = 30,900 (Apple not counted) |

## B. Technology — monthly (pilot)

| Item | Cost (₹ / month) | Notes |
|---|---|---|
| Hosting: app + database + files + cron (Hostinger Business) | 0 | Prepaid in A (≈ ₹250–600 / month equivalent at the intro price) |
| Database, login, live tracking, file storage | 0 | Included: MySQL on the same plan, Better Auth (library), HTTP polling, hosting disk (ADR-030) |
| SMS (OTP + status updates) | 200 – 1,000 | ~₹0.2–0.3 per SMS × volume. Get the exact MSG91 quote |
| Maps (Ola Maps) | 0 | The free tier covers the pilot |
| Push notifications, error monitoring, analytics | 0 | Free tiers / first-party |
| **Subtotal (cash per month)** | **≈ 200 – 1,000** | **≈ 450 – 1,600** per month if you count the prepaid hosting (250–600) as a monthly cost |

**Later, when the business grows** (ADR-030 triggers: many simultaneous live trackings, 503s from the process limit, database near 3 GB, need for instant realtime, more than one developer):

| Item | Cost (₹ / month) | Notes |
|---|---|---|
| Supabase Pro | ~2,100 | ~$25. Postgres + Realtime; ₹0 during the pilot |
| Hosting upgrade (Hostinger Cloud or similar), if needed | confirm on hostinger.in | Only if Business limits are reached |

## C. Per-transaction costs

| Item | Cost | Example |
|---|---|---|
| Razorpay online payment | ~2% of the amount + 18% GST on that fee (UPI may be cheaper — get a quote) | ₹1,000 job → ~₹24 |
| Cash / UPI to the company QR | ~0 | |

## D. Legal & business setup — one-time

| Item | Cost (₹) | Notes |
|---|---|---|
| Business registration (Udyam / proprietorship) | 0 – 2,000 | Udyam registration is free |
| CA: GST registration + advice (Q11) | 2,000 – 5,000 | |
| Lawyer review: privacy policy, terms, partner agreement | 5,000 – 20,000 | Needed before the pilot and for Razorpay KYC |
| Trademark "GharCare" (1 class, e-filing) | ~4,500 govt fee (+ 3,000 – 7,000 if using an attorney) | Do the name search first (Q12) |
| **Subtotal** | **≈ 12,000 – 38,000** | |

## E. Store & own technicians — one-time (estimate for 3 technicians)

| Item | Cost (₹) | Notes |
|---|---|---|
| Shop deposit + setup (counter, shelves, signboard, seating) | 30,000 – 80,000 | |
| Tool kits (AC gas charging kit, vacuum pump, multimeter, drill, RO tools…) | 15,000 – 40,000 per technician → **45,000 – 1,20,000** | |
| Starting spare-parts stock (capacitors, filters, membranes, thermostats, gas…) | 30,000 – 1,00,000 | Sold to customers through estimates, so this money comes back |
| Uniforms, ID cards, tool bags | 2,000 – 3,000 per technician → **6,000 – 9,000** | Builds trust at the customer's door |
| Launch marketing (banners, pamphlets, local ads, Google Business Profile) | 10,000 – 30,000 | |
| **Subtotal** | **≈ 1,20,000 – 3,40,000** | |

## F. Store & own technicians — monthly (3 technicians)

| Item | Cost (₹ / month) | Notes |
|---|---|---|
| Shop rent | 8,000 – 20,000 | |
| Electricity + internet | 2,000 – 4,000 | |
| Technician salaries | 12,000 – 20,000 each → **36,000 – 60,000** | |
| Petrol / travel allowance | 2,000 – 4,000 each → **6,000 – 12,000** | |
| Support / ops person (phone, WhatsApp, admin panel) | 10,000 – 15,000 | Can be the owner at first |
| Ongoing marketing | 5,000 – 15,000 | |
| **Subtotal** | **≈ 67,000 – 1,26,000** | |

## G. Development

| Option | Cost |
|---|---|
| Owner builds with AI assistance (current plan) | The owner's time + their AI tool subscription |
| Hire a freelance developer for the same scope | Typically several lakh ₹ for Phases 0–8 (get quotes) |

---

## Totals (pilot)

| | One-time (₹) | Monthly (₹) |
|---|---|---|
| Technology (A + B) | 16,000 – 31,000 | 200 – 1,000 |
| Legal & business (D) | 12,000 – 38,000 | — |
| Store + 3 own technicians (E + F) | 1,20,000 – 3,40,000 | 67,000 – 1,26,000 |
| **Grand total** | **≈ 1.5 – 4.1 lakh** | **≈ 67,000 – 1.27 lakh** |

Arithmetic: one-time 16,000 + 12,000 + 1,20,000 = 1,48,000 and 31,000 + 38,000 + 3,40,000 = 4,09,000 · monthly 200 + 67,000 = 67,200 and 1,000 + 1,26,000 = 1,27,000.

**Key point:** the software is cheap — ≈ ₹200–1,000/month in SMS, plus hosting prepaid upfront (≈ ₹450–1,600/month all-in). Supabase (~₹2,100/month) is added only when the business grows. Almost all the money goes into the **store, technicians, tools and stock**. To lower the risk, start with **1–2 own technicians + partner mechanics** (partners are paid per job, with no fixed salary), and add salaried staff as bookings grow.

## Break-even thinking (illustrative)
- With ~₹1 lakh monthly cost, and an average job earning GharCare ~₹400–600 (inspection fee + labour margin + parts margin), you need **~170–250 jobs/month (~6–8/day)** to break even.
- Partner-mechanic jobs add revenue (commission) without fixed cost.
