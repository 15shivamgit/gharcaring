# 09 — Module: Admin Console & Website CMS

**Goal:** GharCare staff can **run the whole business and update the whole website from one admin console**, without a developer or a deploy. That covers bookings, mechanics, customers, prices, cities, website content, banners, notifications, money, reports, staff and settings.

Route: `/[locale]/admin/*` · Desktop-first, fully usable on a phone (field staff, ops on the move) · `noindex` · Tasks: `docs/tasks/admin-console.md` (track **AC**) plus the admin tasks already in the phase files.

---

## 1. Principles

1. **Everything operational is editable in the console.** Code changes are needed only for new *features* or layout, never for content, prices, cities, texts or settings.
2. **Permission-aware.** Each staff member sees only the menus and actions their role allows, and only for their cities.
3. **Safe by default.** Content has draft → preview → publish with version history and one-click rollback. Destructive actions need a reason. Everything is audit-logged.
4. **Fast to operate.** Global search (Ctrl/⌘ + K), keyboard shortcuts, saved filters, bulk actions, and live (polled) counters for things that need attention.
5. **The public site stays fast.** CMS content is rendered on the server and cached (ISR + tag revalidation). Publishing refreshes only the affected pages. No CMS JavaScript reaches customers.
6. **Truthful by construction** (learned from reviewing Kratavo, see §12):
   - Numbers shown to visitors (fees, warranty days, cancellation fee, cities served) are pulled live from settings and the catalog, never typed twice.
   - Testimonials come only from real reviews or consented entries.
   - "Popular" or "Top rated" labels appear only when real data exists.
   - Unfilled `[OWNER: …]` placeholders can never be published.

## 2. Staff roles & permissions (RBAC) — ADR-021

`profiles.role = 'admin'` marks a staff member. Their **staff role** and **city scope** live in `staff_members`.

| Staff role | Who | Typical scope |
|---|---|---|
| `super_admin` | Founder / owner | Everything, all cities, manages staff |
| `ops_manager` | City/operations head | All operations + partners + reports for assigned cities |
| `ops_agent` | Support / dispatch desk | Bookings, phone bookings, customers, complaints in assigned cities |
| `field_agent` | Partner recruitment in the field | Assisted partner onboarding, partner documents (assigned cities), phone-friendly |
| `finance` | Accounts | Payments, refunds, payouts, invoices, financial reports |
| `content_editor` | Marketing | Website CMS, banners, FAQs, testimonials, notification texts — **no** prices, money or personal data |

### Permission matrix (v1)

| Permission | super_admin | ops_manager | ops_agent | field_agent | finance | content_editor |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `dashboard.view` | ✅ | ✅ | ✅ | ✅ (own cities, limited) | ✅ | ✅ (content stats) |
| `booking.view` / `booking.create_assisted` / `booking.assign` / `booking.cancel` | ✅ | ✅ | ✅ | — | view | — |
| `booking.override` (force-start, approve estimate on behalf) | ✅ | ✅ | — | — | — | — |
| `booking.export` (bookings CSV, AC-T02) | ✅ | ✅ | — | — | ✅ | — |
| `customer.view` / `customer.note` | ✅ | ✅ | ✅ | — | view | — |
| `customer.block` | ✅ | ✅ | — | — | — | — |
| `lead.view` / `lead.manage` (leads & enquiries, AC-T23) | ✅ | ✅ | ✅ | — | — | — |
| `subscriber.manage` / `subscriber.export` (marketing opt-ins, AC-T23) | ✅ | ✅ | — | — | — | — |
| `coupon.manage` (coupons, P9-T01, 06 §17) | ✅ | ✅ | — | — | — | — |
| `plan.manage` (AMC plans, P9-T07, 06 §18) | ✅ | ✅ | — | — | — | — |
| `plan.sell` (sell a plan by phone, P9-T08, 06 §18.2) | ✅ | ✅ | ✅ | — | — | — |
| `chat.moderate` (hide a chat message, close a report, P9-T13, 06 §19.5) | ✅ | ✅ | ✅ | — | — | — |
| `partner.view` / `partner.onboard_assisted` | ✅ | ✅ | view | ✅ | view | — |
| `partner.approve` / `partner.suspend` | ✅ | ✅ | — | approve only if `field_can_approve` setting is on | — | — |
| `quality.reviews_moderate` / `complaint.manage` | ✅ | ✅ | ✅ | — | — | — |
| `catalog.edit` (services, rate cards, fees) | ✅ | ✅ | — | — | — | — |
| `areas.edit` | ✅ | ✅ | — | — | — | — |
| `payment.view` / `payment.refund` / `payout.manage` | ✅ | view | — | — | ✅ | — |
| `cms.edit` / `cms.publish` | ✅ | — | — | — | — | ✅ |
| `comms.templates` / `comms.broadcast` | ✅ | ✅ (broadcast own cities) | — | — | — | templates only |
| `reports.view` | ✅ | ✅ | limited | — | ✅ (finance) | content/funnel |
| `settings.edit` / `flags.edit` | ✅ | — | — | — | — | — |
| `staff.manage` | ✅ | — | — | — | — | — |
| `audit.view` / `privacy.requests` | ✅ | audit (own cities) | — | — | — | — |

- Implementation: a `role_permissions` table seeded by migration. The server helper `hasPermission(actor, perm, city?)` (in `web/lib/auth/permissions.ts`) is called by **every admin data-access function and service function** (ADR-030). The UI hides what the role can't do, but the server is the real gate.
- **City scoping:** `staff_members.cities` (JSON array; empty = all). Lists and services filter by it.
- **How it is built (AC-T01):**
  - The matrix above lives in code (`web/lib/auth/permissions.ts`). Migration 0021 seeds `role_permissions` from it, and a `test:db` case checks that the table still equals the code. The same migration makes every existing admin a `super_admin`. `pnpm db:seed --admin` and the demo seed also create a `super_admin` row.
  - `getSession()` reads the staff row and its role's permissions from MySQL once per request and puts them on the actor (`actor.staff`). Changing a role or deactivating someone therefore takes effect on their next request.
  - An admin profile without an active staff row has no permissions. The console shows "No access" instead of any page.
  - A city is passed to `hasPermission` whenever the record has one: the booking's `city`, the partner's `base_city`, the store's `city`.
    - A partner with no base city yet (a draft) is in every scope.
    - A record outside the staff member's cities answers "not found", the same as a missing one.
  - **Pages:** `requirePermission(perm, locale)` (`lib/auth/guards.ts`). Without the permission the page sends you back to the dashboard with "You don't have access to that page". Every role has `dashboard.view`, so this can't loop.
  - **Menus and buttons:** the sidebar shows only the menus the role can open. `<Can permission>` hides buttons the role can't use.
  - **Server actions:** admin server actions live in `web/lib/actions/admin-*.ts`. Every export there is `adminAction(permission, handler)`, and a unit test reads these files and fails on an unwrapped export. Shared flows check in their service, for example the partner wizard's steps when staff fill them in (`partner.onboard_assisted`).
  - **Screens the matrix doesn't name:**

    | Screen or action | Permission |
    |---|---|
    | Stores | `areas.edit` |
    | Booking notes; "Send SMS again" | `booking.assign` |
    | Reading a booking's chat and its photos (audited, P9-T13) | `booking.view` |
    | A partner's documents and photo | `partner.view` |
    | A caller's addresses in a phone booking | `booking.create_assisted` |
    | Dashboard booking tiles, Needs attention, recent activity | `booking.view` (city-scoped; Needs attention is shown to the ops roles, AC-T03) |
    | Dashboard Partners now, Today by service / city, This week (AC-T03) | `booking.assign` / `booking.view` (city-scoped) |
    | Dashboard revenue and collections (AC-T03) | `payment.view` (city-scoped) |
    | SMS usage (it is a cost) | `payment.view` |
    | All categories, hidden ones too (the bookings list's service filter) | `booking.view` or `catalog.edit` |
    | Analytics events | `reports.view` |
    | A record's audit history | That record's view permission (partner page: `partner.view`) |
  - **Staff alerts** (notifications `to: admins`, such as `booking_needs_staff`) go only to active staff with `booking.view` for the booking's city.
  - **`field_can_approve`** (setting, default off): when on, a field agent may approve an application in their cities. They still can't reject, suspend or reinstate.
- **MFA (TOTP) is required for every staff account** (Better Auth two-factor plugin; P8-T04, guides/05 §4.1): enrolment at the first sign-in, a code (or a one-time backup code) at every sign-in after it; without it no admin page, action or API works.
- **PII masking:** in lists (and the command palette), `ops_agent` and `field_agent` see phone numbers masked (`98•••••210`). "Show" reveals the full number and writes a `pii.reveal` audit entry. Revealing needs the record's view permission, in its city (`booking.view` for a booking's customer). Other roles see full numbers. An export masks the same way (AC-T02).

## 3. Information architecture (sidebar)

```
🏠 Dashboard
── OPERATIONS
   📋 Bookings            (list · detail · ➕ New booking (phone/WhatsApp))
   🚦 Dispatch queue      (unassigned · offers in progress · late starts)      [badge]
   🗺️ Live map
   🔁 Warranty re-visits                                                       [badge]
── PEOPLE
   👥 Customers
   📥 Leads & enquiries   (contact form · callback requests · partner enquiries · "notify me" areas · AMC/bulk)  [badge]
   📰 Subscribers         (WhatsApp/SMS/email marketing opt-ins)
   🧰 Partners            (applications [badge] · approved · suspended · partners / in-house filter · ➕ Onboard partner · ➕ Add in-house technician)
   ⭐ Quality             (partner performance · reviews moderation)
   🆘 Complaints                                                               [badge]
── MONEY
   💳 Payments & refunds
   💸 Payouts
   🧾 Invoices
── CATALOG
   🛠️ Services & rate cards
   📍 Cities, service areas & pincodes
   🏬 Stores              (service hubs: address, hours, in-house technicians)
   🕒 Slots, fees & dispatch rules   (settings subset)
── WEBSITE (CMS)
   🏡 Home page           (sections + hero slides)
   🧭 Menus               (header, footer columns, quick links)
   📢 Banners, announcement bar & popups
   📄 Pages (About, Contact, Privacy, Terms, Refund, Partner terms, custom pages)
   ❓ FAQs
   💬 Testimonials
   🔎 SEO, city pages & redirects
   🖼️ Media library
   🎨 Theme & branding    (logo, favicon, colour preset, OG image)
   🌐 Site settings       (contact, WhatsApp button, social, footer, business & grievance details, tracking IDs)
── COMMUNICATION
   ✉️ Notification templates
   📣 Broadcasts
── INSIGHTS
   📈 Funnel
   📊 Operations & finance reports
── SYSTEM
   🧑‍💼 Staff & roles
   ⚙️ Settings & feature flags
   🗂️ Audit log
   🔐 Privacy requests (DPDP)
   🩺 Integrations health
```
Menus that a role can't access are not rendered. Badges refresh with a 30 s poll while the tab is visible (no WebSockets on our hosting, ADR-030).

## 4. Dashboard design

### Desktop (≥ 1280 px)
```
┌──────────────┬──────────────────────────────────────────────────────────────────────┐
│ ⌂✓ GharCare  │ 🔍 Search booking code, phone, name…  (Ctrl+K)   City: [All ▾]  🔔3  👤 │
│ Admin        ├──────────────────────────────────────────────────────────────────────┤
│              │ Good morning, Admin · Tue 2 Dec                      [ ➕ New booking ]│
│ 🏠 Dashboard │ ┌─────────┐┌─────────┐┌─────────┐┌─────────┐┌─────────┐┌──────────┐ │
│ 📋 Bookings  │ │Today 42 ││Pending 5││Active 11││Done 24  ││Cancel 2 ││₹18,450   │ │
│ 🚦 Dispatch 5│ │▲12% vs  ││⚠ 2 >10m ││         ││         ││         ││revenue   │ │
│ 🗺️ Live map  │ │last Tue ││         ││         ││         ││         ││▁▂▃▅▇     │ │
│ …            │ └─────────┘└─────────┘└─────────┘└─────────┘└─────────┘└──────────┘ │
│              │ ┌─ Needs attention ──────────────────┐ ┌─ Partners now ────────────┐ │
│              │ │ ⚠ GC2612-00041 unassigned 14 min  →│ │ 🟢 Online 9  🔵 On job 6  │ │
│              │ │ ⚠ OTP locked · GC2612-00038       →│ │ ⚪ Offline 7               │ │
│              │ │ ⚠ Late start · Amit K. (12–3 slot)→│ │ [mini map preview]        │ │
│              │ │ 🆕 3 partner applications          →│ └───────────────────────────┘ │
│              │ │ 🆘 1 complaint (overcharge)        →│ ┌─ Today by service ─────────┐ │
│              │ └────────────────────────────────────┘ │ Geyser ████████ 18         │ │
│              │ ┌─ Live activity ────────────────────┐ │ RO     █████ 11            │ │
│              │ │ 10:42 GC…42 assigned → Ravi K.     │ │ WM     ████ 9              │ │
│              │ │ 10:40 New booking (phone) GC…42    │ └───────────────────────────┘ │
│              │ │ 10:31 Payment ₹1,749 online GC…35  │ ┌─ This week ───────────────┐ │
│              │ └────────────────────────────────────┘ │ Bookings ▁▃▄▆▅▇█  Rating 4.7│ │
│              │                                        │ On-time 92%  Avg assign 4m │ │
└──────────────┴────────────────────────────────────────┴───────────────────────────┘
```

### Dashboard v1 (P2-T09): what the numbers mean
- **KPI tiles** count bookings **scheduled for today** (IST): total, pending, in progress (`assigned` … `in_repair`), completed, cancelled. Revenue shows "—" until payments (Phase 7). Trend vs last week, city filter and the other widgets come later.
- **Needs attention** shows pending bookings of any date that were created more than 10 min ago: the total count plus the 20 oldest. Other alert types (OTP locked, late start, applications, complaints) come with their features. Late start (P6-T05) is for now a push to admins plus its "Not started" entry in Recent activity.
- **Recent activity** lists the latest 20 `booking_events` across all bookings, internal events included, except the reminder marker `slot_reminder` (one per booking a day) and `sms_sent` (P6-T10) / `whatsapp_sent` (P9-T05); they show in the booking's timeline.
- **SMS sent** (P6-T10): a table of the last 6 months (India time), with the SMS sent and the cost at the `sms_price_paise` setting. It counts status SMS and partner welcomes. Since P9-T05 a WhatsApp column shows the WhatsApp updates sent, at `whatsapp_price_paise`. The figure is an estimate: MSG91's bill is exact, because a long or Hindi SMS uses more than one credit (`lib/data/sms.ts` `getSmsUsage`).
- Data: `lib/data/admin-dashboard.ts` `getAdminDashboard(actor, { now })`, staff only.
- **Alerts on this device** (P6-T03): the profile's Notifications switch, at the bottom of the dashboard (the same `PushSettings`, saved as the main `customer` app). While it is on, every admin gets a push when a booking needs staff (`unassigned_alert`), a start code gets locked, or a technician hasn't started 30 min into the slot (`not_started_alert`, P6-T05) (06 §13). A tap opens the booking; the test notification opens the dashboard.

### Mobile (ops on the phone)
Stacked: KPI tiles in a horizontal scroll → "Needs attention" list → quick actions (New booking, Dispatch queue, Onboard partner) → activity feed. Bottom bar: Dashboard · Bookings · Dispatch · More.

### Widgets per role
| Widget | Roles |
|---|---|
| KPI tiles (bookings, pending, active, completed, cancelled, revenue) | super_admin, ops_manager, ops_agent (no revenue), finance (revenue focus) |
| Needs attention (unassigned > 10 min, OTP locked, late start, complaints, applications, out-of-range estimates, failed payments) | ops roles |
| Partners now (online / on job / offline + mini map) | ops roles |
| Today by service / city | ops_manager, super_admin |
| Weekly trends (bookings, rating, on-time %, average assignment time) | ops_manager, super_admin |
| Field agent: my onboardings this week, pending documents | field_agent |
| Finance: today's collections by method, refunds pending, payouts due | finance |
| Content: pages in draft, banners live / scheduled, last publish | content_editor |

Charts are small **inline SVG sparklines and bars** (no heavy chart library). Larger report charts can use a small lazy-loaded library (`uPlot` ~50 KB), loaded only on report pages.

### Dashboard v2 (AC-T03): how it is built
- **Who sees what:** the table above lives in code (`lib/admin/dashboard-widgets.ts`, by staff role). Each widget's data function still checks its permission (`booking.view`, `booking.assign`, `payment.view`, `partner.onboard_assisted`), city-scoped. Finance no longer gets Needs attention (it is for the ops roles).
- **City filter:** `?city=` with the staff member's cities (all active service areas when they cover every city). It narrows the booking, partner, revenue and collection widgets; a city outside their scope is ignored. A plain form (no JS).
- **KPI tiles:** as in v1, plus the same tiles for the same weekday last week. Total shows "▲ 12% vs last Tue" (or "Same as last Tue"; "Last Tue: 0" when there were none); the other tiles show "Last Tue: n".
- **Revenue** (`payment.view`): captured payments recorded today (IST) on bookings in scope (cash and UPI now, Razorpay from Phase 7), the same weekday last week, and a 7-day sparkline. ops_agent doesn't see it.
- **Needs attention** (ops roles): v1's list (bookings that need staff, the dispatch queue link, applications, leads) plus:
  - **Start code locked:** bookings in `arrived` whose start code took 5 wrong tries and isn't verified (up to 20, oldest first).
  - **Late start:** the dispatch queue's At risk count, linking to the queue.
  - **Estimate above the rate card:** unfinished bookings flagged `estimate_out_of_range` (up to 20).
  - **Reported chat messages** (P9-T13, 06 §19.5): how many reports are open and their bookings (up to 20, oldest report first), each opening the booking at its Chat card; for staff with `chat.moderate`.
  - Complaints (P8-T03): "N open complaints" → `/admin/complaints?status=open`, for staff with `complaint.manage`. Failed payments (Phase 7) join with their feature.
- **Partners now** (ops roles): approved technicians in scope (no base city = every scope). On a job = a booking in `on_the_way` … `in_repair`; online = switched on and not on a job; the rest offline. The **mini map** is an inline SVG: one dot per online / on-job technician with a fresh location (the dispatch rule), placed relative to each other inside their bounding box; no map tiles, so no key, no network and no JS. A tiled live map comes later.
- **Today by service / city** (super_admin, ops_manager): today's bookings by service (top 6, then "Other") and by city, as bars with numbers.
- **This week** (super_admin, ops_manager), the 7 days ending today (IST):
  - bookings per scheduled day (sparkline + total);
  - rating: the average of visible reviews written in those days (and how many);
  - on time: of bookings whose first `arrived` event is in those days, the share that arrived before the slot ended;
  - average assignment time: minutes from `created_at` to the first event with `to_status = assigned`, for bookings first assigned in those days.
- **Field agent:** my onboardings this week (technicians with `onboarded_by` = me created since Monday, IST, with their status) and how many applications in their cities have documents waiting for review (link to Partners → Pending review).
- **Finance:** today's collections by method (count and amount of captured payments); **Payouts due** (P7-T06): partners GharCare owes at the default cut-off and the total, linking to `/admin/payouts`; "Refunds pending" arrives with P7-T08; SMS usage stays.
- **Content editor:** a card saying website editing arrives with the CMS (AC-T10); drafts, live banners and the last publish fill in then.
- **Refresh:** the whole page re-renders every 15 s while visible (`AutoRefresh`), so Needs attention and Recent activity are never more than 15 s old.
- **Mobile (< 1024 px):** KPI tiles scroll sideways; quick actions (New booking, Dispatch queue, Onboard partner, by permission); a bottom bar on every admin page: Dashboard · Bookings · Dispatch · More (opens the menu). A page with its own bottom buttons (the partner form steps, the service form) marks them `data-own-bottom-bar`, and the bar hides there (CSS `:has`, no JS).
- **JS budget:** the e2e adds up the scripts `/en/admin` loads on first visit (gzip) and fails above 350 KB (§10).

## 5. Shared admin UX patterns

| Pattern | Spec |
|---|---|
| **DataTable** | Server-rendered table (no table library, ADR-033); **server-side** pagination/sort/filter through the URL; column chooser; sticky header; row click → detail; **saved views** ("My city · Pending today"); CSV export (permission-checked, audit-logged) |
| **Filters** | Chips at the top (status, city, date range, service, source). Shareable through the URL query |
| **Global search** | Ctrl/⌘+K command palette: booking code, phone (last 4+ digits), customer/partner name, and pages ("go to Payouts") |
| **Detail view** | Full page for bookings, customers and partners (tabs). Side drawer for quick edits (service, banner, FAQ) |
| **Actions** | Primary action top-right. Destructive actions → confirm dialog with a **required reason**. Toast with **Undo** for reversible actions (e.g. unpublish) |
| **Bulk actions** | Select rows → assign, export, publish/unpublish (CMS), mark payouts paid |
| **Live counters** | Badges and the "Needs attention" list refresh every 30 s (polling, paused when the tab is hidden). Tables show "3 new — refresh" instead of jumping |
| **Forms** | Same components as the app; en/hi fields side by side ("English" · "हिंदी" tabs); character counters; inline validation |
| **Shortcuts** | `g d` dashboard, `g b` bookings, `n` new booking, `/` focus search, `?` shortcut help |
| **States** | Skeletons, empty states with the next action, error with retry, permission-denied state |

**How the kit is built (AC-T02, ADR-033).** Everything is in `web/components/admin/kit/`:

- **`DataTable`** (server):
  - Columns are `{ key, header, cell, sort?, align?, locked? }`.
  - Sortable headers are links. The URL carries `sort` and `dir`; the bookings list sorts by `newest` (default), `when` or `amount`.
  - The header sticks while the table scrolls.
  - The whole row opens the detail: the link column's link is stretched over the row. Buttons in a row stay clickable above it.
  - **`Pagination`** shows "1–25 of 140" with previous / next links.
- **`ColumnChooser`** (client): show / hide columns. It is saved per table in `localStorage`, and hiding is done with a small style rule, so the server HTML stays the same.
- **`FilterChips`** (server): one chip per active filter, each with a remove link, plus "Clear all".
- **`SavedViews`** (client): saves the current filters under a name, per table, in `localStorage`. At most 20 views; v1 has no sharing.
- **`ExportMenu`** (client): calls the list's export server action with the on-screen filters and downloads the file.
  - Builders live in `web/lib/export/<resource>.ts`.
  - Capped at 10,000 rows. When the cap is hit, staff are told to narrow the filters.
  - Each export writes a `<resource>.export` audit row with the filters and the row count.
- **`CommandPalette`** (client, Ctrl/⌘+K, or the Search button in the header):
  - **Pages:** the sidebar pages this role can open.
  - **Bookings:** by code (`booking.view`, city-scoped).
  - **Customers:** by name or by the last 4+ digits of the phone (`customer.view`; city-scoped staff see only customers with a booking in their cities). A customer opens their profile (AC-T05); the profile's Bookings tab links to the bookings list filtered to them (`?customer=<id>`).
  - **Partners:** by name or the last 4+ digits of the phone (`partner.view`, base city scoped).
  - Phone numbers are masked by role (§2).
- **Shortcuts:**
  - `g d` dashboard, `g b` bookings, `n` new booking (with `booking.create_assisted`), `/` focus the page's search box (or open the palette), `?` the shortcut list.
  - Shortcuts are ignored while typing in a field.
- **`ConfirmWithReason`** (client): the destructive-action dialog with a required reason. The booking cancel uses it.
- **`UndoToast`** (client): "Done · Undo" for 8 seconds, for reversible actions (first real use with the CMS).
- **`PiiReveal`** (client): a masked phone with "Show" (§2). It is used in the bookings list.
- **`EnHiFields`** (client): one field with "English" · "हिंदी" tabs. Both inputs stay in the form, a tab shows a warning when its language is empty while the other is filled, and there is a character counter when the field has a limit. First real use with the CMS forms.

## 6. Operational modules

Existing phase tasks are referenced; new work is in the AC track.

### 6.1 Bookings — *P2-T09, P2-T10, P2-T14, AC-T04*
- List: code, customer (masked phone), service, city, slot, status chip, source, mechanic, amount, flags. Saved views.
- Detail tabs:
  - **Overview** — timeline, parties, address with map, issue + photos. Photos are deleted 90 days after the booking ended (P8-T19); the page then says so in their place.
  - **Estimate & payment** — estimates history, payments, invoice (P7-T07: its number and the PDF in English / Hindi, for `payment.view`).
  - **Dispatch** — offers history with distances and responses.
  - **Notes & SMS log.**
  - **Audit.**
- Actions: assign / reassign / unassign, cancel (reason), reschedule, add note, resend SMS, force-start (override), approve estimate on behalf (override, with call confirmation), refund and waive a late-cancel fee (finance, P7-T08), approve warranty re-visit.
- **New booking (phone/WhatsApp)** — 06-module-booking §11.
- **v1 (P2-T10, built):** list with filters (status, city, service, date range), search by code / mobile and 25-row pages; detail = the Overview content on one page (no tabs yet); actions: assign / reassign / unassign, cancel, add note. Saved views, the other tabs and the other actions come with their own tasks.
- **SMS (P6-T10, built):**
  - **Timeline:** the booking's timeline shows each "SMS sent" with the template's name.
  - **SMS to the customer panel:** staff pick one of the messages that fit the status now and press **Send SMS again**:
    - booking confirmed (any status but cancelled);
    - technician assigned + start code (`assigned` … `arrived`);
    - on the way (`on_the_way`);
    - job done (`completed`).
  - **How it goes:** it goes to the customer whatever the push / status-SMS rules say, and it is audit-logged (`booking.sms_resend`).
  - **Refused:** the same SMS again within a minute (`SMS_RECENTLY_SENT`); SMS not set up (`SMS_NOT_CONFIGURED`), in which case the panel says so instead.
- **Chat (P9-T13, 06 §19.5):** the customer's and the technician's chat, read-only for staff. **Read the chat** loads it and writes `chat.view` to the audit log (once a day per person and booking); **Hide** (reason), **Show again** and **Mark checked** for `chat.moderate`.
- **Blocked in chat (P9-T14, 06 §19.6):** when the booking's customer and technician are kept apart by a block, or one was made in this booking, the details say who blocked whom and when. Staff can't undo it. The assign list marks such a technician and asks for a reason.
- **Dispatch queue (AC-T04):** three columns — *Unassigned* (age timer, "Offer to…" quick pick with nearest mechanics + distance), *Offers in progress* (countdown, who), *At risk* (assigned but no journey started 30 min after slot start).
- **How the dispatch queue is built (AC-T04):**
  - **Page** `/admin/dispatch`, for `booking.assign` (ops roles). Only bookings in the staff member's cities (AC-T01). Sidebar entry **Dispatch** after Bookings.
  - **The columns** (any date; each shows up to 50 cards, the heading shows the full count):
    - *Unassigned* — `pending` with no live offer (no open offer, or one whose time is up). Soonest slot first, then oldest. Each card: code (links to the booking), service · area · city, day · slot, how long it has waited (a timer), and why it is still waiting — the dashboard's reasons (no map pin / nobody accepted / no technician free nearby yet, attempt n of max). A card that is on the dashboard's Needs attention list (more than 10 min old, or dispatch gave up) is marked "Needs attention".
    - *Offers in progress* — `pending` with a live offer: who has it, a countdown to its end, how far away they are, and whether staff or auto-dispatch sent it.
    - *At risk* — `assigned` (journey not started) and 30 min or more past the slot's start (today's slots, and any earlier day): the technician and how late.
  - **Offer to…** on each unassigned card opens (no extra page) the 5 nearest **eligible** technicians: approved, in the staff member's cities, with the booking's skill, free in its date + slot, and not kept apart from the customer by a chat block (P9-T14). Order: online with a fresh location (the dispatch rule) nearest first, then the rest by distance, then those with no location (same city first), then by name. Each row: name, distance (when the booking has a pin and the technician a location), online or not, in-house, and two buttons:
    - **Assign** — `adminAssign` (the same rules and notifications as on the booking page). Two clicks from the queue.
    - **Offer** — only when the booking has a pin and the technician is online with a fresh location and no other live offer: `adminOffer` (06 §4) sends them a normal job offer with the usual timeout; the card moves to *Offers in progress*.
  - **Live:** the page refreshes itself every 10 s while visible ("Updated n s ago"); timers tick each second between refreshes. A **Sound** switch (kept on this device, off by default) beeps when a new card appears in *Unassigned*.
  - **Counts:** `lib/data/admin-dispatch.ts` `countDispatchQueue` gives the three column counts and the Needs attention count; the dashboard's Needs attention box shows the same three counts as a link to the queue (`attention-dispatch`), and its "needs staff" number is the same query. The sidebar's Dispatch badge = *Unassigned* + *At risk*.

### 6.2 Customers (CRM-lite) — *AC-T05*
- List: name, masked phone, city, bookings count, last booking, lifetime value, rating given, tags, status.
- Profile tabs: overview (LTV, average rating given, cancellations), bookings, addresses, payments, complaints, **notes** (internal, timestamped), **tags** (`vip`, `corporate`, `frequent_canceller`, custom).
- Actions: **block / unblock** (a blocked customer can't create bookings; reason required), start a phone booking for them, data export / deletion (privacy requests).
- **How it is built (AC-T05):**
  - **List** `/admin/customers` (`customer.view`), on the AC-T02 kit:
    - Columns: name, phone (masked by role, with Show), city, bookings, last booking, lifetime value, average rating given, tags, status.
    - Filters: search (name, phone or its last 4+ digits), tag, status (active / blocked).
    - Sort: newest, last booking, bookings, lifetime value.
    - **City** is the city of the customer's latest booking, else their default address. City-scoped staff see only customers with a booking or a saved address in their cities; anyone else answers "not found".
  - **Lifetime value** is the sum of captured payments (cash / UPI now, Razorpay from Phase 7) on their bookings.
  - **Profile** `/admin/customers/[id]`, with tabs in the URL (`?tab=`):
    - **Overview:** lifetime value, bookings, completed, cancelled by them, average rating given, member since, language, phone, tags, status.
    - **Bookings:** the bookings table filtered to them.
    - **Addresses.**
    - **Payments:** recorded cash / UPI payments by booking.
    - **Plans** (P9-T08, 06 §18.2): their AMC plans (receipt, plan, address, visits used, valid till, paid by) and **Sell a plan** for staff with `plan.sell`. P9-T09: the phone booking (`booking.create_assisted`) offers **Use plan** for a saved address with a usable plan (06 §18.3).
    - **Notes:** internal, newest first, author and time.
    - Complaints (P8-T03, 06 §15): the header shows "Complaints: N" linking to `/admin/complaints?status=all&customer=<id>` (staff with `complaint.manage`; counted in their cities); the partner page the same with `?status=all&mechanic=<id>`. The admin booking page shows the booking's complaint (status, link). Privacy requests join with AC-T16.
  - **Tags:**
    - Built-ins `vip`, `corporate` and `frequent_canceller` show translated labels.
    - Custom tags are lowercase letters, digits, `-` and `_`, up to 24 characters (spaces become `-`), at most 10 per customer.
    - Tags need `customer.note`.
  - **Notes:** 1–1000 characters, `customer.note`. Notes can't be edited or deleted (an audit trail).
  - **Block / unblock** (`customer.block`):
    - The reason is required (5–500 characters) both ways.
    - While blocked, `createBooking` and `adminCreateBooking` refuse with `CUSTOMER_BLOCKED`.
    - The customer's Book page explains it and gives the support number.
    - The phone-booking form says so as soon as the number is looked up.
    - Existing bookings are not touched.
  - **"New phone booking"** opens `/admin/bookings/new?customer=<id>` with the number filled in (needs `booking.create_assisted`).
  - **Phone "Show"** writes `pii.reveal` (09 §2) with `via: customer`.
  - **Audit rows:** `customer.note`, `customer.tags`, `customer.block`, `customer.unblock`.
  - The command palette's customer results open this profile.

### 6.3 Partners & quality — *P3-T05, P3-T14, AC-T06*
- Applications queue, approved list, suspended list, **Onboard partner** (assisted, mobile-friendly).
- Partner profile tabs: overview, documents (served through the authorised file route, ADR-030), skills & area (editable), jobs, earnings & ledger, reviews, complaints, **performance**, notes, audit.
- **v1 (P3-T05, built):**
  - The list has tabs Applications / Approved / Rejected / Suspended, with counts. Search by name or mobile.
  - The detail is one page, with no tabs yet: profile and skills, documents with a zoom/rotate viewer, approve / reject / suspend / reinstate, the latest 10 jobs, the rating, and the audit history.
  - Editing skills and area, earnings, performance and notes come with their own tasks.
- **In-house technicians (P3-T15, ADR-028):** staff add a salaried technician with their number, name, store and skills at `/admin/partners/in-house/new`. They are approved at once; no documents or payout details. The list has a Partners / In-house filter and an "In-house" chip; the detail page shows the store instead of payout. Moving a technician to another store, or turning a partner into an in-house technician, comes with skills & area editing.
- **Onboard partner (P3-T14, built):** `/admin/partners/new` on a phone. Staff enter the number, name and verbal privacy consent; the wizard's own steps follow, saved for the mechanic; submitting opens the partner page to approve at once. The detail page shows "Onboarded by <admin>". The partner agreement read-out comes with P8-L3, the welcome SMS with P6-T10.
- **Performance metrics** (last 30 days, with city averages for comparison):

  | Metric | Definition |
  |---|---|
  | Acceptance rate | Accepted offers ÷ offers received |
  | Avg response time | Offer → response |
  | Drop rate | Assigned jobs dropped ÷ assigned |
  | On-time arrival | Arrived before slot end ÷ jobs |
  | Avg rating | From reviews |
  | Complaint rate | Complaints ÷ completed |
  | Re-visit rate | Warranty re-visits ÷ repaired jobs |
  | Out-of-range estimates | Count of `estimate_out_of_range` flags |

- **Quality actions:** warning note (the partner sees it in the app), temporary pause from dispatch (hours/days), suspend. Thresholds from settings trigger "Needs attention" items (e.g. rating < 3.8 or drop rate > 15%).
- **How AC-T06 builds it:**
  - **No stored SQL view.** `getPartnerPerformance(actor, { now, city, mechanicId })` in `lib/data/mechanic-performance.ts` reads the raw 30-day rows (a few grouped queries) and a pure module (`lib/partners/performance.ts`) turns them into the metrics. The window follows the clock the caller passes, so tests can fix it, and the city averages use the same code. A view can come later if the list gets slow.
  - **The window:** the 30 days before `now`. City averages are ratios of totals over the approved technicians of that city (not an average of percentages), so one technician with two offers doesn't swing them.
  - **Exact definitions:**
    - **Offers received:** offers sent in the window that ended as accepted, rejected or expired. An `offered` row past its expiry counts as expired; withdrawn offers don't count.
    - **Acceptance rate** = accepted ÷ offers received.
    - **Avg response time:** the mean of `responded_at − offered_at` over accepted and rejected offers, in seconds.
    - **Assigned jobs:** `assigned` / `reassigned` booking events in the window that name them as the new technician.
    - **Dropped jobs:** `unassigned` / `reassigned` events in the window that name them as the previous technician. Today staff record a drop by unassigning or reassigning; a "drop job" button in the partner app is not built yet.
    - **Drop rate** = dropped ÷ assigned.
    - **On-time arrival:** of their bookings that reached `arrived` in the window, those that arrived before the slot ended (`slotEnd`).
    - **Avg rating:** the mean of the visible reviews written in the window.
    - **Complaint rate** (P8-T03): complaints raised in the 30 days about their jobs ÷ jobs completed in the 30 days, a whole percent ("—" with no completed jobs). Shown and sortable on the Quality list; not a flag threshold yet.
    - **Re-visit rate** = warranty re-visits created in the window whose original job was theirs ÷ jobs they completed in the window. Cancelled re-visits (rejected by staff, or withdrawn by the customer) don't count (P8-T13).
    - **Out-of-range estimates:** their bookings created in the window flagged `estimate_out_of_range`.
  - **Thresholds:** a new **Quality** settings tab with these keys.

    | Key | Default |
    |---|---|
    | `quality_min_rating` | 3.8 |
    | `quality_max_drop_percent` | 15 |
    | `quality_min_acceptance_percent` | 50 |
    | `quality_min_on_time_percent` | 80 |
    | `quality_max_out_of_range` | 3 |
    | `quality_min_sample` | 5 |

    A percentage or rating is judged only once its own count (offers, assigned jobs, arrivals, reviews) reaches `quality_min_sample`, so a new technician isn't flagged after one bad day.
  - **Who sees what:**
    - `partner.view` (in their cities) sees the Performance section and the Quality list.
    - `partner.suspend` gives a warning, pauses, ends a pause early, suspends and reinstates. That is the owner and the ops manager. No new permission is added.
  - **`mechanic_actions`** (migration 0025) is the history of every quality action: `warning`, `pause`, `unpause`, `suspend`, `reinstate`. Each row has the reason, `until` (pause only), who did it and when, and `seen_at` (a warning the partner has acknowledged).
    - Suspend and reinstate (P3-T05 `setMechanicStatus`) now also write a row.
    - Every action is audited.
  - **Pause:** `mechanics.dispatch_paused_until`.
    - Auto-dispatch (`findNearbyMechanics`) skips a technician until that time.
    - The dispatch queue's "Offer to…" shows them as "Paused until …" with no Offer button, and `adminOffer` refuses with `MECHANIC_PAUSED`.
    - Staff can still **Assign** them directly, as a deliberate override.
    - Pausing withdraws an offer already on their screen, and dispatch moves on.
    - Durations: 4 hours, 1 day, 3 days or 7 days. Ending a pause early clears the column and writes an `unpause` row. A pause in the past simply has no effect; no job has to clear it.
  - **Partner app:**
    - Home shows an unacknowledged warning (reason and date) with "I understand", which sets `seen_at`.
    - While paused, home also says "You won't get new job offers until …".
    - Both send a notification (`quality_warning`, `dispatch_paused`; push + in-app).
  - **Admin screens:**
    - The partner page gains a **Performance** section (each metric next to the city average, below-threshold values marked) and a **Quality actions** card (current pause, Warn / Pause / End pause, and the history). The page still has no tabs.
    - The **Quality** list at `/admin/quality` (sidebar, `partner.view`) shows approved technicians with every metric and a city-average row. Columns sort by URL (`?sort=…&dir=…`). It has a city filter and an "Only below thresholds" switch.
  - **Needs attention:** the dashboard shows "N technicians below quality thresholds", linking to `/admin/quality?flagged=1`.
- *Later:* partner tiers (New / Standard / Top) feeding the dispatch score.

### 6.4 Catalog & pricing — *P2-T11, P4-T05, P4-T10*
- Services: names/descriptions en/hi, icon (media library), inspection fee, **rate card editor**, common issues, featured + label, active, sort order. Optional per-service commission override (later).
  - **v1 (P2-T11, built):** icon from the built-in set (+ generic wrench) until the media library exists; the slug is set on create and fixed after; new services start hidden; rate card keys stay stable for existing rows. A save expires the `catalog` cache tag: the customer app shows it on the next load, and prerendered website pages within a visit or two.
- Cities & service areas: map circle editor, active toggle, **per-city launch switch**, city-specific support number (optional).
  - **Built (P4-T05), `/admin/areas`, `areas.edit` in the area's / PIN's city:**
    - **Areas:** add / edit (city = one of our cities, centre on the map or typed, radius 0.5–50 km, active). The Active switch is the launch switch: a city is live while it has an active area. No delete. Audit `area.create` / `area.update` (changed fields, before → after). Bookings read the areas directly, so a change counts from the next booking.
    - **PIN codes (`service_pincodes`):** search, switch a PIN on / off (audit `pincode.update`), and **import** lines `pincode,city[,active]` (`active` = `1`/`0`, `yes`/`no`, `true`/`false`; default on; a header line `pincode,…` is skipped): new PINs are added, known ones updated, bad lines skipped with their line number and reason (bad PIN, unknown city, a city outside the staff member's cities, a repeat). At most 2000 lines. One audit row `pincode.import` with the counts. Every change expires the `service-pincodes` cache tag.
    - The city-specific support number is not built (one support number for now).
- **Stores (P3-T15, ADR-028):** `/admin/stores` list and form — name, city, address, phone, opening hours, closed days, location (typed in until the Phase 4 map pin), active. No delete; deactivating hides the store on the Contact page. A save expires the `stores` cache tag.
- Slots, fees & dispatch rules: slots enabled, booking window (days), late-cancel fee, warranty days, offer timeout, radius, max attempts, score weights.

### 6.5 Money — *P7-T06, P7-T08, AC-T15*
- **Payments:** list (method, status, amount, booking, Razorpay ids), failed-payment follow-up (AC-T15). **Refunds (P7-T08, 05 §6.4):** on the booking page's Payments card, `payment.refund` (finance, super admin) in the booking's city: full or partial refund of a captured online payment, reason required, audited (`payment.refund`); the state follows Razorpay (pending → processed by webhook, or failed). Cash / UPI money is given back outside the app. Late-cancel fee: **Waive fee** on a cancelled, unpaid booking (`booking.fee_waive`).
- **Payouts (P7-T06):** `/admin/payouts`, `payout.manage` (finance, super admin), the staff's cities. Menu: Money → Payouts.
  - **Cut-off:** "Jobs up to" an IST date, inclusive (`?until=YYYY-MM-DD`). Default: last Sunday, because payouts run weekly every Monday (PARKING-LOT Q9). A future date is refused (back to the default).
  - **What is due** per partner = job entries (`job_earning`, `commission`, `collected`) before the end of that day + every `payout` / `adjustment` whenever it was made. So a payout recorded today clears the row, and jobs after the cut-off wait for the next run.
  - **List** (partners only, due ≠ 0). Tabs: **To pay** (GharCare owes, default) · **To collect** (the partner owes) · **All**. Search by name or phone.
    - Each row shows the partner (name, phone masked unless the role sees full phones, city), payout details on file (UPI ID; bank name, ••last 4, IFSC), the amount due and the balance now (with later jobs).
    - Each row has its own form: **Amount** (₹, starts at the full due; a smaller amount = a partial payout) + **Reference / UTR** (required, 4–40 letters, digits, `-` or `_`) + **Mark paid** (To pay) / **Mark received** (To collect). Enter submits.
    - Over the list: "N partners · ₹X to pay · ₹Y to collect".
  - **`recordPayout`** (`lib/services/payouts.ts`), one transaction:
    - lock the `mechanics` row; partner and in the staff's cities (else `NOT_FOUND`);
    - recompute what is due at the cut-off; due 0 → `NOT_ALLOWED`; amount 1 paisa – |due| (else `PAYOUT_TOO_MUCH` / `VALIDATION`);
    - reference unique per partner (`PAYOUT_REFERENCE_USED`);
    - write a `payout` entry: **−amount** when GharCare paid the partner, **+amount** when the partner paid GharCare, with `reference`, `created_by` and note "up to <date>";
    - audit `payout.record`.
    The partner's Earnings screen (P7-T05) shows it at once.
  - **Recent payouts:** the latest 50 (date, partner, paid / received, amount, reference, by whom).
  - **CSV** of the list as filtered (for the bank's bulk transfer and checking): partner id, name, phone (masked like the screen), city, UPI ID, bank name, last 4, IFSC, direction, due ₹, cut-off. Audit `payout.export`.
  - **Speed:** a row is type the UTR + Enter, and the row leaves the list. 20 partners take a few minutes (the e2e test does 20).
  - **Later:** full bank account numbers (only the last 4 are stored), RazorpayX automation (PARKING-LOT), undoing a wrong payout (an `adjustment`, AC-T15 / P7-T08).
- **Invoices:** search by number/booking, re-download, void/credit note (later).
- **Exports:** monthly GST-ready CSV (invoice no., date, taxable value, tax, total, customer state) — format to be confirmed with the CA (Q11).
- **How AC-T15 builds it:**
  - **Screen:** `/admin/payments`, `payment.view` (finance, ops manager, super admin), only bookings in the staff's cities. Menu: Money → Payments (before Payouts). The dashboard's Finance card links to it. Three tabs:
    - **Payments** (default): every payment row, newest first (latest 100 that match; a note asks to narrow the filters when there are more).
      - **Search** finds one payment fast, whatever its date: a booking code (`GC2612-00042`, any case; a part such as `00042` matches codes containing it), a Razorpay payment id (`pay_…`), order id (`order_…`), refund id (`rfnd_…`) or an invoice number (`GC/INV/2026-27/00001`). With a search, the dates are ignored.
      - **Filters:** method (cash / UPI / online), status (started / received / failed / refunded), from – to (IST dates, inclusive; default the last 30 days; a range over 366 days is cut to 366).
      - **Each row:** when (received, else started; IST), booking code (→ the admin booking page) and city, method · paid to, status (with "Refunded ₹x" when part of it was given back), amount, the Razorpay order and payment ids, the invoice number (→ the PDF, `/api/bookings/<id>/invoice`).
      - **Refund:** a "Refund" link to the booking page's Payments card (`#admin-payments`), where the P7-T08 refund form is. It shows only with `payment.refund` in the city, on a received online payment that isn't fully refunded. There is one refund form in the app, not two.
      - **Totals** over the list: "N payments · ₹X received · ₹Y refunded" (received = captured + refunded rows; refunded = processed refunds).
    - **Follow up:** failed-payment follow-up. Bookings still unpaid (not cancelled without a fee) whose online payment failed, or was started over 30 minutes ago and never received, in the last 30 days. One row per booking: code, customer name and phone (masked unless the role sees full phones; a call link when it does), amount, attempts, the last attempt's state and time. Nothing to mark: a booking leaves the list once it is paid, or after 30 days.
    - **Invoices:** invoices issued in a month (IST, `?month=YYYY-MM`, default this month), or found by invoice number or booking code (any month). Each row: number, date, booking code, amount, PDF in English and Hindi. Re-download uses the same route; the PDF is made once per language.
  - **CSV exports** (both `payment.view`, UTF-8 with BOM and CRLF like every admin export, fixed English column names, amounts as `1234.00`, dates `YYYY-MM-DD` / `YYYY-MM-DD HH:mm` IST so Excel reads them; no customer name or phone):
    - **Payments** (Payments tab, as filtered, at most 10,000 rows): `payment_id, created_ist, received_ist, booking_code, city, method, paid_to, status, amount_inr, refunded_inr, razorpay_order_id, razorpay_payment_id, invoice_no`. Audit `payment.export`.
    - **GST month** (Invoices tab, the chosen month, by invoice number): `invoice_no, invoice_date, booking_code, service, place_of_supply, seller_gstin, inspection_inr, parts_inr, labour_inr, repair_inr, late_cancel_inr, taxable_value_inr, cgst_inr, sgst_inr, igst_inr, total_inr, payment_method, paid_to, refunded_inr`. The line amounts come from the frozen invoice details. Place of supply is `10-Bihar` (every city is in Bihar). Until GharCare is GST-registered (Q11) there is no tax: tax columns are `0.00` and taxable value = total. **The columns are provisional until the CA confirms them (Q11, owner).** Audit `invoice.export`.
  - **Code:** reads in `lib/data/admin-payments.ts` (`listPaymentsForAdmin`, `listPaymentFollowUps`, `listInvoicesForAdmin`); filter parsing and search classification in `lib/payments/admin-filters.ts`; CSVs in `lib/export/payments.ts`; actions in `lib/actions/admin-payments.ts`.

### 6.6 Communication — *AC-T08*
- **Notification templates:**
  - Push / in-app titles and bodies for every event (06 / P6-T03), in en + hi, with variables (`{name}`, `{code}`, `{when}` — the form the built-in texts use), live preview, and "send test to me".
  - Versioned; publishing takes effect immediately (cached 1 min).
- **SMS templates:** shown **read-only**, mapped to DLT template IDs. SMS text can't be changed freely, because it must match the DLT-registered template. Changing it requires re-registration (owner).
- **Broadcasts:**
  - Audience: all customers / customers in city X / all partners / partners in city X / partners with skill Y.
  - Channel: push + in-app (SMS broadcasts are disabled in v1 — cost & DLT promotional rules).
  - Message en/hi, link, schedule time.
  - Preview + "estimated recipients".
  - Requires `comms.broadcast`. Rate-limited to 2 per audience per day. Audit-logged.
- **How AC-T08 builds it:**
  - **Screens:** `/admin/communication` has three tabs.
    - **Notifications** (`comms.templates`): every notification type by audience (customers / technicians / staff), each with its current English title and "Default" or "Edited · v3".
    - **SMS** (`comms.templates`, read-only): each DLT template with its variables and whether its English / Hindi MSG91 template IDs are set (the IDs are shown).
    - **Broadcasts** (`comms.broadcast`): scheduled and sent broadcasts, and "New broadcast".
  - **Templates are overrides, not a seed.** The built-in texts in `messages/*.json` stay the defaults (shown as "Default"). There are no rows until staff save an edit, so a new notification type never needs a data migration.
  - **`message_templates`** (migration 0026): one row per saved version, holding `event` (the notification type), `channel`, both titles and both bodies, the variables used, `version`, `is_active`, `note`, `updated_by` and `created_at`.
    - Push and in-app share one text, so v1 only writes `channel = push`.
    - At most one active row per event + channel (a generated unique column).
    - Saving inserts version n+1 and makes it the active one.
    - **Restore** copies an old version as a new one.
    - **Back to default** turns every version off.
    - Each of these is audited (`template.save`, `template.restore`, `template.reset`).
  - **Variables** keep the existing single-brace form, e.g. `{name}`, `{code}`, `{service}`, `{when}`, `{slot}`, `{amount}`, `{area}`, `{distance}`, `{minutes}`.
    - A type may use the variables its default text uses (either language). A booking notification may also use the booking's own: `{code}`, `{service}`, `{when}`, `{slot}`, `{area}`, `{name}`, `{amount}`. Saving refuses any other (`TEMPLATE_UNKNOWN_VARIABLE`, naming it).
    - Titles are 1–80 characters, bodies 1–240, both languages required.
  - **Where the text is read:** the push sender and the notification centres render with `noticeText(..., override)`, where the override is the active template in the reader's language.
    - Active templates are read through a 1-minute in-memory cache, cleared at once by a save in the same process. On another process the change shows within a minute, without a deploy.
    - The in-app list renders when it is read, so an edit also changes the text of older in-app notifications of that type. That is accepted.
  - **Editor** (`/admin/communication/templates/<type>`):
    - English and Hindi title and body fields.
    - Variable chips that insert at the cursor of the last field used.
    - A live preview of both languages as phone notifications, filled with sample values.
    - **Send test to me:** a push of the current draft, in the staff member's language, to their own phones (needs push turned on, 09 §4). It answers sent / no phone / push off.
    - The version list with who, when and the note, plus Restore and "Back to default".
    - Broadcast types are not editable: their text is per broadcast.
  - **Broadcasts** are stored in **`broadcasts`** (migration 0026) with:
    - `audience` JSON `{ to: customers | partners, cities: [], skills: [] }` and `audience_key` (its canonical text, for the limit)
    - `channel` (`push` = push + in-app), both titles and both bodies, `link`
    - `scheduled_at` and `status` (`scheduled` / `sent` / `cancelled`)
    - `sent_at`, `recipients_count`, `created_by`, `cancelled_by`, `created_at`
  - **Who receives a broadcast:**
    - **Customers:** not blocked; with no cities, all customers. With cities, those with a saved address or a booking in one of them.
    - **Partners:** approved technicians (partners and in-house). Cities filter by `base_city`, and skills mean having any of the chosen skills.
    - A staff member with city scope must pick cities inside it. "All cities" is for unscoped staff only (`CITY_REQUIRED`).
  - **Message:** Hindi and English title (1–60 characters) and body (1–200), and an optional link. The link must be a path on our site starting with `/`, e.g. `/app/book/ac-repair`; it opens with the reader's language in front. External links are refused.
  - **When:** "Send now", or a time from now up to 30 days ahead (India time).
    - The form shows the **estimated recipients** (the same query, counted) and a preview.
    - **Limit:** at most 2 broadcasts (not cancelled) per audience per India day of `scheduled_at` (`BROADCAST_LIMIT`).
    - A scheduled one can be **cancelled** until it starts.
    - Audited: `broadcast.create`, `broadcast.cancel`.
  - **Sending:**
    - **Cron:** `/api/cron/broadcasts`, every minute (`x-cron-secret`), sends the due ones. "Send now" sends right after saving.
    - **One transaction** locks the broadcast row (so two runs can't both send), writes one in-app notification per recipient (types `broadcast_customer` / `broadcast_partner`, params = both texts + link) and marks it `sent` with `recipients_count`.
    - **Push:** goes after commit in groups of 50 for up to 60 s. What is left is sent by the `send-pending-push` cron.
    - **On failure:** the transaction rolls back, so the broadcast stays `scheduled` and the next minute tries again.
- **Not in v1:** SMS broadcasts (above), editing SMS text (DLT), separate push and in-app texts, the "Notifications" settings group (quiet hours etc.).

### 6.7 Insights — *P8-T14*
- **Funnel:** service viewed → step 1 → 2 → 3 → confirmed, drop-off % per step, by city/service/source/locale.
- **Ops:** bookings by source/city/service/status, average assignment time, on-time %, cancellation reasons, SMS count, map lookup failure rate (ADR-006 trigger).

**As built (P8-T14):** one sidebar item **Reports** (`reports.view`) opens `/admin/reports/funnel`; a tab bar switches to `/admin/reports/ops`. Both are plain server pages with a GET filter form (no client JS, no chart library: CSS bars like the dashboard's `BarList`). Dates are IST days, inclusive: default the 7 days ending today, at most 180 days (the events' retention), never after today.
- **Funnel** (`reports.view`, every role that has it). Filters: from / to, city, service, entry source (`analytics_events.source`: `google`, `whatsapp`, `direct`, `pwa`…), language.
  - **The unit is a visitor-day per service:** one `anon_id` on one IST day for one service. Going back and forth in the wizard counts once. A person who comes back the next day counts again.
  - **Stages, cumulative:** a visitor-day is at the furthest stage it reached — `service_viewed` = 0, `booking_step_viewed` step 1 / 2 / 3 = 1 / 2 / 3 (a step outside 1–3 is clamped), `booking_confirmed` = 4. "Viewed the service" counts every visitor-day (also those that opened the wizard from a direct link), "Step N" those at stage ≥ N, "Confirmed" those at 4. So each stage is ≤ the one before it and drop-off is never negative.
  - **Shown:** each stage's count, its share of the first stage, the conversion from the stage before and the drop-off (100 − conversion). Below: tables by service, by source and by language (visitors, confirmed, conversion), largest first.
  - **City** of a visitor-day is the city its events carry (the wizard knows it from step 3); before that it is unknown (""). Staff with a city scope see only their cities, so unknown-city rows are not theirs; the city filter works the same way.
  - **Summary table** `funnel_daily` (03 §`funnel_daily`), rebuilt per IST day by the cron `report-rollup` every 15 min: today and yesterday every run, plus up to 30 older days (within 180) not built yet, newest first. The page reads only this table and shows "Updated <time>" (the oldest refresh among the shown days, or "not built yet").
- **Operations** (`reports.view` + `booking.view`, city-scoped like the dashboard; content editors don't see the tab). Filters: from / to, city, service, booking source (`app` / `phone` / `whatsapp` / `walk_in`). Read live from the booking tables (small and indexed; a summary table can come later):
  - **Bookings:** created in the range — total, then by status (today's status), source, city and service; created per day as a sparkline. Completed and cancelled tiles count those bookings' current status.
  - **Average assignment time:** minutes from `created_at` to the first `assigned` event, for bookings first assigned in the range (the dashboard's definition, over the range).
  - **On-time arrival:** of the bookings whose first `arrived` event is in the range, the share that arrived before the slot ended.
  - **Cancellation reasons:** bookings cancelled in the range (`cancelled_at`) grouped by who cancelled (customer / GharCare / system) and the reason text (the customer's quick reasons are stored in English, 06 §7), top 10, the rest as "Other reasons".
  - **SMS:** status SMS created in the range by status (sent / failed / pending / skipped) and by template (top 8). With a city scope or filter only booking SMS in those cities count. No cost here (that stays on the finance card, `payment.view`).
  - **Maps (ADR-006 trigger 1):** per city and week (Monday–Sunday IST) inside the range: pins saved after a search (`address_pin_set` `found` + `not_found`), `not_found` %, and failed lookups (`maps_lookup_failed`: `no_results` / `error`). A week is **red** when it has ≥ 30 searched pins and `not_found` > 15%, or when errors exceed 2% — measured against searched pins, because there is no event per search. Read live from `analytics_events` (the `(event, created_at)` index).
  - Filters that a block can't use are ignored there (service and booking source don't narrow SMS or maps).
- **Finance and content insights** stay where they are: revenue, refunds and balances on Payments / Payouts (AC-T15, P7-T06); banner and popup clicks on their managers (AC-T13, AC-T22).
- **Finance:** revenue by day/method, commission, refunds, outstanding mechanic balances.
- **Content:** page views per CMS page (first-party `page_view` events), banner click-through (first-party events).

### 6.7b Leads, enquiries & subscribers — *AC-T23*
Phone-driven businesses live on follow-ups. Kratavo has only a read/unread inbox; GharCare gets a small lead pipeline.
- **Lead sources** (one `leads` table with a `type`):

  | Type | Comes from |
  |---|---|
  | `contact` | Contact page form |
  | `callback` | "Request a call back" button on service pages / booking help |
  | `partner_enquiry` | "Become a partner" form for people who don't register directly |
  | `area_interest` | "Notify me" from outside service areas (P4-T05) |
  | `bulk_amc` | Offices, PGs, shops asking for bulk or annual maintenance |

- **Pipeline:** `new → contacted → follow_up (date) → converted (linked booking / partner) → closed (reason)`. Each lead has an assignee, notes, a follow-up reminder ("Needs attention" when due), and a source/UTM.
- **Convert actions:** "Create phone booking" (prefills §6.1), "Start partner onboarding" (prefills P3-T14).
- **Subscribers:** marketing opt-ins (WhatsApp / SMS / email) with consent timestamp and source (a website form, or `app` = the customer app's "Offers and tips" box, P8-T01 / guides/05 §5.2); unsubscribe; export (permission + audit). Used later by broadcasts and campaigns.
- **How it is built (AC-T23):**
  - **Public forms** (one form component, fields fixed in code; all send a Server Action, so the phone number never goes in a URL):

    | Where | Type | Fields |
    |---|---|---|
    | `/contact` | `contact`, or `bulk_amc` when "What is this about?" = "Bulk / annual maintenance (office, PG, shop)" | name, mobile, email (optional), city, message (10–1000) |
    | `/services/[slug]` "Prefer to talk? Request a call back" | `callback` (with the service) | name, mobile, city, message (optional, ≤ 500) |
    | Booking step 1, "Need help? Request a call back" | `callback` (with the service), source `booking_help` | same |
    | `/become-a-partner` "Not ready to register? Leave your number" | `partner_enquiry` | name, mobile, city, "Which appliances do you repair?" (optional) |
    | The PIN check (home, service pages), "Notify me when you launch here" (P4-T05) | `area_interest`, source `area_check` | name, mobile, city, the PIN checked (stored as `PIN 848201` in the message) |

    - Name 2–80 characters; an Indian mobile; city = one of our cities or "Other" (stored as no city).
    - The page's `utm_source` / `utm_medium` / `utm_campaign` go in `utm`.
    - **Marketing opt-in:** an unticked checkbox "Send me offers and tips on WhatsApp and SMS". Ticked → a `marketing_subscribers` row for that phone (`whatsapp`, `sms`; `consent_at` now; the form as source), re-subscribing if they had left. Unticked → nothing.
    - **Spam:** a hidden `website` field (a bot that fills it gets the normal "Thank you" and nothing is stored); at most 5 forms per hour per IP and 3 per day per phone (`rate_limit` keys `lead:ip:…` / `lead:phone:…`) → "Too many requests — please call us instead".
    - The visitor sees "Thank you — we'll call you within working hours". No auto-reply SMS in v1: it needs its own DLT template (later, with message templates).
  - **Pipeline:** `new` → `contacted` → `follow_up` (needs a follow-up time) → `converted` (final) / `closed` (reason 5–200 characters; **Reopen** → `contacted`). Setting a follow-up time moves the lead to `follow_up`; "Mark contacted" clears nothing.
    - **Needs attention** = open leads that are `new`, or whose follow-up time has passed. The sidebar's Leads item shows that count, and the dashboard shows it (with a link to the filtered list).
  - **Who:** `lead.view` reads leads, `lead.manage` assigns, changes status, sets follow-ups and writes notes. A lead's city scopes it like a booking (no city → every scope). Ops agents see the phone masked with a logged **Show** (`pii.reveal`, `via: lead`).
    - **Assign:** "Assign to me", or any active staff member whose role has `lead.view` and whose cities include the lead's.
  - **Convert:** "Create phone booking" opens `/admin/bookings/new?lead=<id>` with the phone, name, service and message (as the booking note) filled in; also needs `booking.create_assisted`. "Start partner onboarding" opens `/admin/partners/new?lead=<id>` with the phone and name; also needs `partner.onboard_assisted`. Creating the booking / starting the onboarding marks the lead `converted` with `converted_booking_id` / `converted_mechanic_id` in the same transaction (a lead that is already converted or closed is left as it is).
  - **Booking step 2's "Notify me"** (signed-in customer, P4-T05) stores an `area_interest` lead without a form: name and phone from the profile, the address's city and PIN and the pin to ~1 km (03 "Notify me"); once per phone per 30 days while one is open.
  - **Audit:** `lead.assign`, `lead.status`, `lead.follow_up`, `lead.note`, `lead.convert`, `subscriber.unsubscribe`, `subscriber.export`.
  - **Subscribers screen** (`/admin/subscribers`, `subscriber.manage`): phone / email, channels, source, opted in, status (subscribed / unsubscribed); search, channel and status filters; **Unsubscribe** (the person asked us); **Export CSV** of the filtered rows (`subscriber.export`).

### 6.7c Exports framework — *AC-T02*
- Every list screen has an **Export** menu that **reuses the on-screen filters**. CSV now; XLSX and PDF come with the finance views (AC-T15, ADR-033).
- Capped at 10,000 rows; larger exports are emailed as a file later.
- Permission-gated (`*.export`), audit-logged, and personal data is masked unless the role has reveal rights.
- One builder per resource (`lib/export/<resource>.ts`) — pattern taken from Kratavo `services/exports.ts`.

### 6.8 System — *AC-T01, AC-T07, AC-T16*
- **Staff & roles:** invite by phone (creates the auth user + `staff_members`), set role + cities, deactivate (revokes sessions), MFA status.
- **Settings & feature flags** (grouped, with descriptions and validation):

  | Flag | Purpose |
  |---|---|
  | `online_payment_enabled` | Show the Razorpay option |
  | `auto_dispatch_enabled` | Off = all bookings go to the manual queue |
  | `new_signups_enabled` (per city) | Pause customer sign-ups in a city |
  | `partner_signups_enabled` | Pause partner registration |
  | `maintenance_mode` | Public banner + bookings disabled, with a message en/hi |
  | `field_can_approve` | Field agents can approve partners on the spot |
  | `sms_status_updates_enabled` | Turn off status SMS (FR-C-26). Built in P6-T10 under Settings → SMS, with `sms_price_paise` (the dashboard's estimate) |

- **How the flags are built (AC-T07)** — Settings → **Flags** tab (the feature-flags panel), keys in `lib/settings/registry.ts`:
  - `auto_dispatch_enabled` (default on). Off: no dispatch round runs anywhere (after a booking, a reject, an expired offer, the cron sweep, the daily restart), so every new booking waits in the dispatch queue's *Unassigned* column (AC-T04) with the reason "Auto-dispatch is off — assign by hand". Staff Assign and staff Offer still work. Turning it back on: bookings made meanwhile are picked up by the next sweep (their `dispatch_retry_at` was set as usual).
  - `maintenance_mode` (default off) + `maintenance_message` (en/hi). On: a banner with the message at the top of the website and the customer app (the cached public settings, expired on save), the booking wizard shows the message instead of its steps, and `createBooking` refuses with `BOOKINGS_PAUSED`. Staff phone bookings (`adminCreateBooking`) still work, with the same banner on their form.
  - `partner_signups_enabled` (default on). Off: choosing "I'm a technician" at sign-up is refused (`PARTNER_SIGNUPS_PAUSED`; the button is shown disabled with a note), and `/become-a-partner` says registration is paused (its enquiry form stays, so leads still come in). Staff assisted onboarding (P3-T14) still works.
  - `customer_signups_paused_cities` (default none): ticked cities from the active service areas. A customer with no booking yet can't book an address in such a city (`NEW_CUSTOMERS_PAUSED`); existing customers and staff phone bookings are not affected.
  - `field_can_approve` moves to this tab. `online_payment_enabled` arrives with Razorpay (Phase 7); `sms_status_updates_enabled` stays under SMS.
  - **Where each flag is read:** whatever refuses or allows something reads it uncached: the services (`createBooking`, `setRole`, dispatch), the booking wizard's gate and the role screen (both per-request pages that read the session first). Only the banner and `/become-a-partner` use the cached public settings. Why: Next keeps regenerated page shells, with the cached values they used, on disk (`.next/server/route-cache`), but the "expired" mark from a save only in memory. So after a server restart within the cache's hour, a shell regenerated while maintenance was on may still show the banner. A deploy (new build) clears this, and the hourly revalidation fixes it on its own; bookings are never wrongly blocked.

- **Audit log viewer:** filter by staff member, action, target, date. Read-only. CSV export (super_admin).
- **Privacy requests (DPDP):** queue of data export / deletion / correction requests, with SLA timer, actions and a completion record.
- **Integrations health:**
  - last SMS sent / failures, last Razorpay webhook received, cron jobs (last run, status, duration vs the 120 s limit), database size vs the 3 GB limit, disk use, Maps API errors today.
  - Red / amber / green states.
- **As built (AC-T16):** three pages in the System group of the admin nav.
  - **Audit log** `/admin/audit` (`audit.view`; read-only):
    - Newest first, 50 a page (`?page=`). Filters in the URL: staff member, action (one of the actions in the log), target (table, plus an optional id), from / to day (IST).
    - Each row: when, who, the action, the target (a link for bookings, customers and partners), and **Details**: for a payload with `before` / `after` (settings, catalog, CMS) the changed fields only, `old → new` (`lib/admin/audit-diff.ts`); otherwise the payload's fields.
    - **Scope:** a super admin, or an ops manager with all cities, sees every entry. An ops manager with cities sees their own entries and those of staff whose cities are all inside theirs (an entry has no city of its own; staff with all cities count as outside).
    - **CSV** (super admin only, the filtered rows, at most 10,000 like every export): audit `audit.export` with the filters and the count.
  - **Privacy requests (DPDP)** `/admin/privacy` (`privacy.requests`) — table `privacy_requests` (migration 0050): `id`, `user_id`, `type` (`export` / `delete` / `correct`), `channel` (`phone` / `whatsapp` / `email` / `in_person` / `letter`), `details` (≤ 1000), `status` (`open` / `done` / `rejected`), `due_at` (received + **30 days**, `PRIVACY_SLA_DAYS`; the privacy policy, P8-L1, must promise the same), `created_by`, `handled_by`, `resolution` (≤ 1000), `completed_at`, timestamps.
    - **Logged by staff** from the customer or partner page (**Log a privacy request**: type, channel, details), for a request that came by phone, WhatsApp, email, in person or letter. In-app deletion (P8-T02) needs no request.
    - **Queue:** open ones first, the soonest due first; filters status and type. The SLA chip: "N days left" (amber from 7 days), "Overdue by N days" (red).
    - **Request page** `/admin/privacy/[id]`: the person (link), the details, who logged it, and the actions:
      - **Export:** the existing **Download data (JSON)** (P8-T02, audit `privacy.export`), then **Mark done** with a note.
      - **Delete:** **Delete the account** runs the same soft delete as the app (`softDeleteAccount`, guides/05 §5.1: refused with an unfinished booking or an open partner balance; signed out everywhere; erased by the daily cron after 30 days unless they sign in and restore). The request is done in the same transaction, its resolution saying when the data will be erased.
      - **Correct:** staff fix the data where it lives, then **Mark done** with what was changed (required).
      - **Reject** (any type), with the reason (required), e.g. the caller couldn't be verified.
      - Done or rejected requests are read-only: the completion record (who, when, resolution).
    - Audit: `privacy.request_create`, `privacy.request_done`, `privacy.request_reject`, `privacy.account_delete`.
  - **Integrations health** `/admin/health` (`settings.edit`). Each line is green / amber / red (or grey "Off"), worked out by `lib/admin/health.ts` (pure):
    - **Cron jobs** — table `cron_runs` (migration 0050): one row per job (`job`, `last_started_at`, `last_finished_at`, `last_status` `running` / `ok` / `error`, `last_duration_ms`, `last_error` code). Every `/api/cron/<job>` route runs its work through `runCronJob(job, fn)` (`lib/cron/run.ts`), which writes the row (a failure to write it never stops the job). The schedule of each job is in `lib/cron/jobs.ts`.
      - Red: never ran; the last run failed; **late** (started longer ago than 1.5 × its interval, so a stopped 5-minute job is red within one cycle); still `running` after 120 s.
      - Amber: the last run took over 60 s (half the 120 s limit). Else green.
    - **Status SMS** (P6-T10): Off when the setting is off; amber when MSG91 isn't configured; the last sent, failures in 24 h — amber 1–4, red 5+ or a message pending over 15 minutes.
    - **Razorpay:** Off when online payment is off; red when its keys or webhook secret are missing; the last webhook received — amber when none for 7 days.
    - **Database size** (information_schema) vs the 3 GB plan limit: amber from 70 %, red from 90 %.
    - **Maps:** amber when the server key isn't configured; Ola errors today (IST) from `integration_counters` (`maps`, counted by the `/api/maps/*` routes and the route fetch) — amber 1–19, red 20+. Errors of the map in the browser aren't counted.
    - **Disk use** isn't measured (shared hosting gives no quota to the app): the page points to hPanel → Disk usage.
    - **Needs attention:** the dashboard gains "N integrations need attention" (red lines, `settings.edit`) and "N privacy requests due within 7 days or overdue" (`privacy.requests`).
- **As built (AC-T17): Staff & roles** `/admin/staff` (`staff.manage`, super admin only).
  - **List:** every staff member, active ones first, by name: name, full phone, staff role, cities ("All cities" when none), status (Active / Deactivated), two-step sign-in (On / Not set up), last active (their newest session; "Not signed in" when they have none: never signed in, signed out, or not used for 90 days), who invited them.
  - **Invite** (form on the list page): mobile number, full name, staff role, cities (tick boxes from `lib/catalog/cities.ts`; none ticked = every city). `inviteStaff` (`lib/services/staff.ts`), in one transaction:
    - a new number → Better Auth `user` (phone marked verified, as in `pnpm db:seed --admin`) + `profiles` (role `admin`, the name; consent left empty — they accept the privacy notice themselves at first sign-in) + `staff_members` (`invited_by` = this admin);
    - a number that signed up but has no profile, or a customer → becomes an admin account (a customer can no longer book from that number; the form says so);
    - a technician's number, or a deleted account → refused (`STAFF_NUMBER_IN_USE`); someone already on staff → refused (`ALREADY_STAFF`; reactivate them from their page instead). An admin profile without a staff row gets one.
    - Audit `staff.invite` (`{ after: { staffRole, cities }, newAccount, previousRole }`). No SMS is sent: the list shows "Tell them: sign in at /login with +91…". At the first sign-in they give their name and consent, then set up two-step sign-in (P8-T04).
  - **Staff page** `/admin/staff/[id]`:
    - **Role & cities:** save → `staff.update` with `before` / `after`. Applies on their next request (getSession reads the staff row each request).
    - **Deactivate** (reason required): `is_active` off and every session of theirs deleted. Their next request shows "No access" at once (permissions are re-read every request); the session cookie cache can keep them signed in for up to 5 minutes (ADR-036), after which they are signed out, and signing in again shows "No access". Audit `staff.deactivate` (`{ reason, endedSessions }`). **Reactivate** → `staff.reactivate`.
    - **Reset two-step sign-in** (a lost phone; the same as `pnpm staff:mfa-reset`, guides/05 §4.1 — check who they are first, by a call to their number **and** in person or by video): their `two_factor` row is deleted, `two_factor_enabled` off and their sessions deleted; the next sign-in enrols a new authenticator. Reason required; audit `staff.mfa_reset` (`{ reason, endedSessions }`).
    - **Guards:** nobody changes their own role, deactivates or resets themselves (`CANT_CHANGE_SELF`); the last active super admin can't lose that role or be deactivated (`LAST_SUPER_ADMIN`).
- **As built (AC-T17): admin on a 360 px phone.** The dashboard, bookings list, dispatch queue and the partner onboarding wizard have no sideways page scroll at 360 px; wide tables scroll inside their own box. Checked by `tests/e2e/admin-mobile.spec.ts` (a field agent registers a technician at 360 px; an ops manager opens the dashboard, bookings and dispatch).
- **As built (AC-T17): role tests.** `tests/e2e/admin-staff-roles.spec.ts` has one test per staff role (super admin, ops manager, ops agent, field agent, finance, content editor): the menus it sees, and a page it may not open sending it back with "You don't have access to that page". The CMS publish flow is covered by `admin-pages.spec.ts` and `admin-home-editor.spec.ts`.

## 7. Website CMS (manage the public site without code) — ADR-022

### 7.1 What is editable

| Area | Editable content | Storage |
|---|---|---|
| **Site settings** | Brand tagline en/hi, support phone, WhatsApp, email, office address, business hours, social links, footer text, default SEO title/description, default OG image | `cms_settings` (key/value, public read) |
| **Home page** | Ordered, show/hide sections: **Hero** (headline, subtext, CTA label, image) · **Featured services** (auto from `is_featured`, section title editable) · **How it works** (4 steps: icon, title, text) · **Trust badges** (icon + text, up to 4) · **Cities served** (auto from active areas) · **Testimonials** (pick which) · **FAQ preview** (pick which) · **Become a partner** CTA (title, text, button) · **Install app** CTA | `cms_blocks` (page = `home`) |
| **Service pages** | Long description, "what's included", FAQs per service, hero image, SEO title/description (fees and rate card come from the catalog) | `service_categories` + `cms_blocks` (page = `service:<slug>`) |
| **City × service pages** (local SEO) | Intro paragraph en/hi, local areas served list, SEO title/description | `cms_city_service_content` |
| **Pages** | About, Contact, Privacy, Terms, Refund policy, Partner terms, custom pages (e.g. "Careers") — Markdown body en/hi, SEO, page type (`legal` / `info`) | `cms_pages` + `cms_page_versions` |
| **FAQs** | Category, question/answer en/hi, order, where shown (FAQ page, service pages, home) | `cms_faqs` |
| **Testimonials** | Name (or initials), city, text en/hi, rating, optional photo (with consent), link to a real review (optional), published flag | `cms_testimonials` |
| **Banners & announcements** | Placement (`site_top`, `app_home`, `partner_home`, `booking_flow`), message en/hi, link, style (`info` / `offer` / `warning`), audience (customers / partners / all; cities), start/end time, priority | `cms_banners` |
| **Media library** | Upload images (converted to WebP in the browser — JPEG where it can't — max 1600 px, ≤ 300 KB), alt text en/hi, usage list ("used in: Home hero") | `media_assets` + `files` (`cms_media`, `site-media` folder on the hosting disk), served by `/api/files/{id}` |

**Not editable in the CMS (needs code):** page layouts and component design, new section types, app screens and their UI labels (buttons, form labels — they live in `messages/*.json`). *Later:* "copy overrides" for UI strings (PARKING-LOT).

### 7.2 Workflow: draft → preview → publish → rollback
```
Editor changes content ──► saved as DRAFT (autosave every 10 s, "Saved" indicator)
        │
        ├─► Preview  → opens the real page in Next.js Draft Mode (secret cookie), en/hi switch, mobile/desktop frame
        │
        └─► Publish (cms.publish) → copy draft → published + new row in *_versions (who, when, note)
                 → server action calls revalidateTag('cms:home' | 'cms:page:privacy' | 'cms:faqs' | …)
                 → only the affected static pages rebuild on the next request (ISR)
Rollback: Versions tab → pick a version → "Restore as draft" → Publish
Schedule: banners use start/end times; pages can be "Publish at <time>" (cron publishes)
```
- **Legal pages:** publishing a new Privacy/Terms version offers the checkbox **"Requires users to re-accept"**. If ticked, it bumps `consent_version` and triggers the re-consent sheet (P8-T01).
- **Validation before publish:** required fields in **both** languages (or an explicit "English only" override), image alt text present, links valid, SEO title ≤ 60 chars, description ≤ 160.
- **Concurrency:** optimistic locking with `updated_at`. If someone else published meanwhile, show a diff and ask.

### 7.3 Rendering & performance
- Public pages read CMS content **on the server** (Server Components) with `fetch` cache tags or `unstable_cache`. Pages stay static (ISR); no client-side CMS calls.
- Markdown is rendered on the server with a small, sanitising pipeline (no raw HTML, allow-listed links, headings shifted to h2+). Zero client JS.
- Images use `next/image` with stored width/height (no CLS).
- If a CMS row is missing or empty, fall back to safe defaults from code, so the site never breaks.

**How AC-T09 builds it (the foundation; the editors come with AC-T10 – AC-T22):**
- **Tables** (migration 0027): `cms_settings`, `cms_blocks` + `cms_block_versions`, `cms_pages` + `cms_page_versions`, `media_assets` (columns in §8).
  - A block or page keeps its whole content in `draft` and `published` JSON (texts in both languages, a page's title, body and SEO). Order and visibility of a block are part of that content, so they are drafted and published with it.
  - `status`: `draft` = there are unpublished changes (or it was never published), `published` = what is live is the draft, `archived` = hidden from the site.
  - One block per page + type (`home` + `hero`). Page keys: `home` or `service:<slug>`.
- **Reading (`lib/cms/cached.ts` over the readers in `lib/data/cms.ts`):**
  - `getBlocks(page, locale)` and `getPage(slug, locale)` read inside `'use cache'` with the tag `cms:<page>` (`cms:home`, `cms:service:ac-repair`) or `cms:page:<slug>`. `getCmsSettings()` uses `cms:settings`.
  - Outside Draft Mode they return **published** content only: visible blocks in order, each field in the page's language (`titleEn` / `titleHi` → `title`, Hindi falling back to English when empty). Nothing published → `[]` / `null`, so callers use their code defaults.
  - In Draft Mode the same functions return the **drafts** (Next re-runs cached functions on every draft request and saves nothing).
- **Preview (Draft Mode):** `GET /api/cms/preview?path=/en/...` is for signed-in staff with `cms.edit` only: anyone else gets 401 / 403 and no cookie. It enables Draft Mode and redirects to the path (a path on our site with a locale, never another site). `POST /api/cms/preview/exit` (form field `path`) turns it off and goes back to the page — a POST, because it changes a cookie (Next's Draft Mode guide). The bypass cookie is an unguessable per-build secret that only this route sets. The preview bar on public pages arrives with the first page that reads the CMS (AC-T10).
- **Publishing (`lib/services/cms.ts`):**
  - `saveBlockDraft` / `savePageDraft` (`cms.edit`) write the draft with optimistic locking on `updated_at` (`CONTENT_CHANGED` when someone saved meanwhile).
  - `publishBlocks(page, note)` / `publishPage(slug, note)` (`cms.publish`) copy draft → published for that page only, add a version row each (who, when, note), audit `cms.publish`, and answer the one tag to expire. The Server Action calls `updateTag(tag)` for exactly that tag, so only that page is rebuilt.
  - `restoreBlockVersion` / `restorePageVersion` copy a version back into the draft ("Restore as draft", then Publish).
- **Media library** (`/admin/website/media`, `cms.edit`):
  - Upload: the browser resizes to a longest side of 1600 px and encodes WebP (JPEG where the browser can't encode WebP) ≤ 300 KB. The server checks the type from the bytes, the size and the pixel size (read from the image header), and stores it as a `files` row of kind `cms_media` (`site-media/{id}.webp`, `.jpg` for JPEG) plus a `media_assets` row (name, width, height, alt en/hi). It is served by `/api/files/{id}` with `public, max-age=31536000, immutable`, like avatars (03 §6). Width and height are stored for `next/image` (no layout shift).
  - Grid with search (name or alt text), alt text en/hi editing, **Used in** (blocks, pages and site settings whose draft or published content holds the asset id), and **Delete**, refused while it is used (`MEDIA_IN_USE`). Upload, alt edit and delete are audited (`media.upload` / `media.update` / `media.delete`).
- **Markdown** (`lib/cms/markdown.ts` + `<Markdown>`, a Server Component): our own small parser, no package. Headings (shifted: `#` → h2 … h4 at most), paragraphs, line breaks, bold, italic, lists (bulleted / numbered), quotes, inline code and links. Raw HTML is shown as text, never rendered. Links may be `https://`, `http://`, `mailto:`, `tel:` or a path on our site; anything else (e.g. `javascript:`) becomes plain text. External links open with `rel="noopener noreferrer nofollow"`. It renders React elements (no HTML strings), so nothing can inject markup.
- **Sidebar:** **Website** goes live with the Media library; the editors add their tabs later.

**How AC-T10 builds it (site settings + home page editor):**
- **Website tabs:** Home page · Site settings · Media library (`/admin/website` opens Home page).
- **Home sections** (`cms_blocks`, page `home`; one block per type; the code list in `lib/cms/home.ts` is the only place a section type exists):

  | Type | Kind | Fields (en + hi) |
  |---|---|---|
  | `hero` | content | eyebrow, headline (two lines: `title` + `accent`), subtext, CTA label, image (media library; optional — without one the default technician photo `public/images/hero-technician-*.webp` is shown) |
  | `trust_badges` | content | up to 4 × (icon, text) |
  | `featured_services` | auto | eyebrow, title (the cards come from the catalog) |
  | `how_it_works` | content | eyebrow, title, 4 × (icon, title, text) |
  | `cities` | auto | eyebrow, title, text (the chips come from the city list) |
  | `partner_cta` | content | title, text, button label |
  | `install_cta` | content | title, text, button label (shown by default, next to the partner card; the button opens the customer app) |
  | `faq_preview` | auto | eyebrow, title (up to 6 FAQs marked "Home", AC-T12) |
  | `testimonials` | auto | eyebrow, title (up to 6 published testimonials, AC-T12) |

  - Icons come from a fixed list (no uploads), so they stay crisp and accessible.
  - The FAQ preview and testimonials sections were added by AC-T12 (below); each is left out of the page while it has nothing to show.
- **Defaults:** every section has code defaults built from `messages/*.json` (today's texts). The public page uses a section's published block when there is one. Any empty text falls back to the default, and a section never saved keeps its default place and visibility. So an empty CMS shows today's page, and the site never breaks.
- **Editor** (`/admin/website/home`, `cms.edit`):
  - The left column lists the sections: drag to reorder, plus **Move up / Move down** buttons (keyboard and phone), and a visibility switch.
  - The right column has the selected section's form, with English · हिंदी fields side by side. The hero image is picked from the media library. **Back to default** refills a section with the code defaults.
  - Each section shows its state: **Live**, **Unpublished changes** or **Default**.
  - **Autosave:** changes are saved as drafts 10 s after the last edit (and before Preview, Publish or Restore), with a "Saving… / Saved hh:mm / Unsaved changes" indicator. Each block carries the `updatedAt` it loaded (optimistic lock). If someone else saved meanwhile → `CONTENT_CHANGED` and "Reload to see their changes".
  - **Preview:** "Preview English" / "Preview Hindi" open `/api/cms/preview?path=/en|/hi` in a new tab. Public pages are not framed (`X-Frame-Options: DENY` stays), so "mobile preview" means opening the same link on a phone, or making the window narrow. A **preview bar** on public pages in Draft Mode says drafts are shown and has **Exit preview** (a POST back to the same page).
  - **Publish** (`cms.publish`, optional note): first saves pending edits, then publishes the home page's changed blocks (`cms:home` only). Before publishing, every changed block is checked:
    - Each text is filled in both languages, or left empty in both (empty = the default text). Otherwise → `CONTENT_INCOMPLETE`, naming the fields.
    - The hero image exists and has alt text in both languages.
  - **Versions** of the selected section: published versions (who, when, note) with **Restore as draft**.
- **Site settings** (`/admin/website/settings`): saving needs `cms.publish`, because the values go live at once.
  - Stored in `cms_settings` as one row per group: `site` (tagline), `contact` (email, address, opening hours), `social` (Facebook, Instagram, YouTube, X links), `footer` (text), `seo` (default title ≤ 60, description ≤ 160, OG image from the media library).
  - The schemas and defaults live in `lib/cms/site-settings.ts` (defaults = today's texts or empty).
  - One form with a per-group optimistic lock (`CONTENT_CHANGED`) and audit `cms.settings`. Saving expires `cms:settings`.
  - The public footer (tagline, text, contact details, social links), the contact page (email, address, hours) and the default page title, description and OG image read these values.
  - Support phone and WhatsApp stay in **Settings → Contact** (owner, `settings.edit`): bookings, SMS and the WhatsApp button already use them.
- **Media used by the home page:** the hero image's size and alt text are read with the home content. Editing or deleting an image expires `cms:media`, which the cached home content also carries.
- **Known Next.js log noise in Draft Mode:** while a staff member is in preview, their browser's prefetches render pages with the Draft Mode cookie. Draft Mode skips the cache, so Next logs `Unexpected cache miss after cache warming phase` for routes that read cached values (home, service pages, and every route through the default SEO metadata). The pages still render correctly for that staff member, and visitors without the cookie are not affected (checked: none of these warnings without preview). **Exit preview** stops them.

**How AC-T11 builds it (pages: legal & info, with versions and re-consent):**
- **Pages in code** (`lib/cms/pages.ts`, the only list): six fixed pages are always there, with code defaults (en + hi, from `messages/*.json`) until their first publish:

  | Slug | Type | Public URL | Notes |
  |---|---|---|---|
  | `about` | info | `/about` | |
  | `contact` | info | `/contact` | The CMS title and body are the page's heading and intro; email / address / hours (Site settings), the contact form and the stores stay below |
  | `privacy` | legal | `/privacy` | Linked from sign-up's consent checkbox |
  | `terms` | legal | `/terms` | |
  | `refund-policy` | legal | `/refund-policy` | |
  | `partner-terms` | legal | `/partner-terms` | For partners only (re-consent below) |

  - The defaults say honestly that the full text is being prepared (the lawyer-reviewed texts are P8-L1 – L3); the refund policy states the rules the app already follows, without amounts (live amounts arrive as tokens with AC-T24).
  - **Custom pages** ("Careers"…): slug `a-z0-9-` (≤ 80), type `info` or `legal`, served at `/{locale}/{slug}`. A slug may not be a fixed page or any route that already exists under `/{locale}` (`app`, `admin`, `partner`, `login`, `services`, `faq`, `track`, `become-a-partner`…; a unit test compares the list with the `app/[locale]` folders), so a page can never hide or be hidden by a screen. Fixed pages keep their type; a custom page's type can change.
- **Public rendering:** one route `app/[locale]/(marketing)/[slug]` serves every page except contact (`generateStaticParams` = the fixed slugs + the published custom slugs; unknown → 404). The page sets `ensureStatic = "navigation"`: an unlisted slug waits for the whole page instead of streaming the App Shell first, so an unknown address answers a real HTTP 404 (with streaming it would be "Page not found" with status 200), and a new custom page is stored as static after its first visit. It shows the title (h1), "Last updated <date>" on legal pages once published, and the Markdown body (§7.3 renderer). Metadata: SEO title / description, else the title and the site default. Cached by `getPage` (tag `cms:page:<slug>`); the published custom slugs by `getPublishedPageSlugs` (tag `cms:pages`), which the sitemap also reads.
  - The footer gets **About** in its links and a legal row: Privacy · Terms · Refund policy · Partner terms. The partner app's profile also links Partner terms.
- **Editor** (`/admin/website/pages`, `cms.edit`; Website tab **Pages**):
  - **List:** every fixed page and custom page: title, URL, type, state (**Default** / **Live** / **Unpublished changes** / **Scheduled <IST time>**), last published. **New page** (slug, type, English title) creates the draft and opens it.
  - **Edit** (`/admin/website/pages/{slug}`): type (custom pages), title, body and SEO title / description, each English · हिंदी side by side; SEO counters (title ≤ 60, description ≤ 160).
    - The body is a textarea with a small toolbar (heading, bold, italic, bulleted / numbered list, quote, link) that wraps the selection in Markdown, and **Write · Preview** (the same renderer as the site, in the browser).
    - Autosave 10 s after the last change (and before Preview / Publish / Schedule / Restore), with `updatedAt` as the lock (`CONTENT_CHANGED`), like the home editor. **Preview English / Hindi** opens the real page in Draft Mode.
  - **Publish** (`cms.publish`): a note; for legal pages the checkbox **Requires users to re-accept**. **Publish now**, or **Schedule** with an IST date + time in the future (the cron publishes the draft as it is then; **Cancel schedule** removes it). Publishing now clears a schedule.
    - Checked first (`CONTENT_INCOMPLETE`, naming the fields): title and body in both languages; SEO title ≤ 60 and description ≤ 160 characters.
  - **Versions:** the last 20 published versions (who, when, note, "Users asked to re-accept") with **Changes** (a line diff of each field against the version before it; the first against the default) and **Restore as draft**.
- **Scheduled publish:** `cms_pages.publish_at` + `scheduled_by` + `scheduled_note` (+ `requires_reconsent` = the choice made). Cron `/api/cron/cms-publish` (every 5 min, `x-cron-secret`) publishes due pages in the scheduler's name (a version row, audit `cms.publish` with `scheduled: true`), clears the schedule and expires the page's tags with `revalidateTag(tag, { expire: 0 })` (route handlers can't use `updateTag`). Answers `{ published }`; safe to run twice (each page is locked).
- **Re-consent** (the message choices on the sheet — offers and tips, updates on WhatsApp — are P8-T01, guides/05 §5.2):
  - `cms_settings` row `consent`: `{ bumps: [{ version, slug, partnersOnly }] }` (newest last, the last 20 kept). Publishing a legal page with **Requires users to re-accept** adds a bump in the same transaction: `version` = the publish time in UTC (`2026-12-13T10:15:30Z`, fits `profiles.consent_version`), `partnersOnly` for `partner-terms`. It expires `cms:consent`.
  - The current version for **customers** is the newest bump that isn't partners-only; for **partners** the newest bump. With no bump it is `CONSENT_VERSION` (`lib/legal/consent.ts`), the one sign-ups accepted so far. Sign-up (the profile step) now stores the current version for the role.
  - Customer app and partner app pages (inside `RoleGate` / `ApprovedPartnerGate`) compare the signed-in user's `consent_version` with their current version. Different → a **re-consent sheet** over the page that can't be dismissed: "We've updated our terms", links to each page changed since their version (new tab), the message choices (P8-T01), **I agree** (stores the choices, then the current version and `consent_at`, then the page reloads its data) and **Sign out**. Staff (admin) aren't asked.
- **Tables:** migration 0034 adds `cms_pages.scheduled_by` (→ profiles) and `scheduled_note`, and `cms_page_versions.reconsent`.
- **Audit:** `cms.publish` (payload: slug, note, `reconsent`, `scheduled`), `cms.schedule` / `cms.unschedule`, `cms.restore`.

**How AC-T12 builds it (FAQs & testimonials):**
- **Tables** (migration 0036):
  - `cms_faqs`: `id`, `category` (fixed list in code: `booking`, `fees`, `otp`, `cancel`, `payment`, `safety`; the headings are the FAQ page's section titles), `q_en`, `q_hi`, `a_en`, `a_hi` (Markdown + live tokens §7.8), `show_on` (JSON array of `faq` / `home` / `service`), `service_id null` (→ service_categories; null = every service page), `sort`, `is_published`, `updated_by`, timestamps.
  - `cms_testimonials`: `id`, `name` (name or initials, ≤ 60), `city` (a key from the city list, or null), `text_en`, `text_hi` (≤ 400, plain text), `rating` (1–5), `photo_asset_id null` (→ media_assets), `review_id null` (→ reviews.booking_id), `consent bool`, `is_published`, `sort`, `updated_by`, timestamps.
- **No separate draft copy:** a row that is not published is the draft (anyone with `cms.edit` may write it); a published row is live, so saving it, publishing, unpublishing and deleting it need `cms.publish`. In Draft Mode (staff preview) the public pages show unpublished rows too. Each save carries the `updatedAt` it loaded (`CONTENT_CHANGED` otherwise). Every change is audited (`cms.faq_*`, `cms.testimonial_*`, with before/after).
- **Publish checks** (`CONTENT_INCOMPLETE`, naming the fields): FAQ — question and answer in both languages, no `[OWNER: …]` placeholder or broken token (`tokensEn/Hi`, `placeholdersEn/Hi`, §7.8), at least one "show on". Testimonial — name, both texts, a rating, and **consent** ticked ("The customer agreed that we may show their words and photo"). A testimonial linked to a review takes that review's rating, and only visible reviews of 4–5★ can be linked (`VALIDATION`). Lengths: question ≤ 200, answer ≤ 1500.
- **Built-in FAQs:** while `cms_faqs` has no rows, the site shows today's questions from `messages/*.json` (`faq.sections`, now written with tokens: `{{inspection_fee_from}}` — a new token, the lowest inspection fee — `{{late_cancel_fee}}`, `{{warranty_days}}`, and the online-payment line inside `{{#if payment.online_enabled}}`). The FAQs screen shows them with **Start editing these** (`cms.publish`), which copies them into the table as published rows (same text, same places), so nothing changes for visitors. Testimonials have **no** built-in entries: with none published the home section is simply not shown (§1 principle 6).
- **Where they show:**
  - `/faq`: the published FAQs with "FAQ page", grouped by category in the fixed order, each group sorted; `FAQPage` JSON-LD from the same questions (answers as plain text).
  - Service pages: a **Common questions** section with the FAQs marked "Service pages" for every service or for that one (hidden when none).
  - Home: two new **auto** sections in the home editor (§7.3 AC-T10 table): `faq_preview` (eyebrow, title; up to 6 FAQs marked "Home", and a link to `/faq`) and `testimonials` (eyebrow, title; up to 6 published testimonials: name, city, stars, text, photo). Each is hidden on the page while it has nothing to show. New sections take their default place (before "Become a partner").
  - Cached as `cms:faqs` / `cms:testimonials` (plus the token tags for FAQs and `cms:media` for photos); every change to a published row (or a publish / unpublish / delete / reorder) expires its tag.
- **Admin** (Website tabs **FAQs** and **Testimonials**, `cms.edit`):
  - **FAQs** (`/admin/website/faqs`): grouped by category; each row shows the English question, where it shows (chips), the service if any, **Live** / **Not published**, **Move up / Move down** (within the category) and **Edit**. **New question** and Edit open a form below the list: category, show on (FAQ page / Home / Service pages), service (all or one), question and answer in English · हिंदी (the answer uses the §7.8 Markdown field with **Insert token** and preview), **Live on the website** (needs `cms.publish`), **Save**, **Delete** (with a confirm).
  - **Testimonials** (`/admin/website/testimonials`): list with name, city, stars, Live / Not published, consent, Move up / down, Edit. Form: **From a review** (optional: recent visible 4–5★ reviews with a comment, shown as stars · comment · service · date — no customer details; picking one fills the rating and the English text), name, city, rating, text English · हिंदी, photo (media library picker, like the home hero), the consent checkbox, Live, Save, Delete.
  - A media item used by a testimonial shows it under **Used in** and can't be deleted (`MEDIA_IN_USE`).

**How AC-T13 builds it (banners & announcements):**
- **Table** `cms_banners` (migration 0037): `id`, `placement` (`site_top` / `app_home` / `partner_home` / `booking_flow`), `message_en`, `message_hi` (≤ 160, plain text with live tokens §7.8), `link null`, `style` (`info` / `offer` / `warning`), `audience`, `cities` (JSON array of city keys; empty = every city), `starts_at null`, `ends_at null` (UTC, edited as India time), `priority` (1–9, higher shows first), `is_published`, `updated_by`, timestamps.
- **Placement decides the audience** (stored in `audience` for reports, not chosen separately):
  - **Site top** (`site_top`): a strip above the website header for every visitor, `all`. Visitors there are not signed in, so the city list is off for this placement.
  - **App home** (`app_home`) and **Booking flow** (`booking_flow`, above the booking wizard's steps): `customers`. With cities, only customers whose **default address** is in one of them; a customer with no default address sees only the all-city banners.
  - **Partner home** (`partner_home`): `partners`, matched on the partner's **base city**.
- **Time window:** a banner shows while it is published and `starts_at ≤ now < ends_at` (an empty start = from now, an empty end = until unpublished). Public reads are cached per placement and language (tag `cms:banners` plus the token tags); the cache lifetime ends at the **next start or end time** of any banner of that placement (at least 60 s, at most 1 h), so a scheduled banner appears and disappears within about a minute without a cron job. Every change to a published banner expires the tag.
- **One at a time:** each placement shows the highest-priority banner (ties: the latest start, then the newest) that the visitor has not dismissed; up to 3 candidates are sent to the page. **×** hides a banner on this device (localStorage, keyed by id + last change, so an edited banner shows again). A tap on its link sends `banner_clicked` (`banner` = id, `surface` = placement).
- **Link:** an address on this site starting with `/` (opened in the visitor's language, e.g. `/services/geyser-repair` → `/hi/services/geyser-repair`) or an `https://` link (opens in a new tab). Anything else is refused (`VALIDATION`).
- **Rules like FAQs (AC-T12):** an unpublished banner is the draft (`cms.edit`); publishing, unpublishing, changing or deleting a published one needs `cms.publish`; `updatedAt` lock (`CONTENT_CHANGED`); audit `cms.banner_create / _update / _delete` with before/after. **Publish checks** (`CONTENT_INCOMPLETE`): message in both languages, tokens and `[OWNER: …]` (`tokensEn/Hi`, `placeholdersEn/Hi`), and `window` (the end must be after the start and still ahead).
- **Look:** `info` navy on light navy, `offer` ink on light orange with an orange tag icon, `warning` amber (`amber-100` / `amber-800`); the message is one line on desktop and wraps on a phone; the link is a "›" arrow on the whole strip.
- **Admin** (Website tab **Banners**, `/admin/website/banners`, `cms.edit`): list with the state (**Live**, **Scheduled** (starts later), **Ended**, **Not published**), placement, cities, the window in India time, priority and **clicks in the last 30 days**; **New banner** / **Edit** open the §7.5 form below the list (placement, message English · हिंदी with **Insert token**, link, style, cities, starts, ends, priority, **Live on the website**) with a preview of the strip in both languages with today's values; **Delete** with a confirm.
- **Dashboard:** the content card adds "Banners: N live · M scheduled".

**How AC-T18 builds it (hero slides):**
- **Slides replace the hero's text while any is live.** The home page's `hero` block (AC-T10) keeps its place, visibility and texts; when at least one slide is live, the hero section shows the slides instead, and with none it shows the block as before. So an empty table changes nothing.
- **A slide:** title (≤ 80), subtitle (≤ 160, optional), button label (≤ 30) and link (a site path `/…`, the locale added, or `https://`; empty = the services list), each text in English and Hindi with live tokens (§7.8); a **desktop image** (required to publish) and an optional **mobile image** (phones under 640 px; the desktop one otherwise), both from the media library. The slide's **alt text is the desktop image's** alt en/hi in the media library (a `<picture>` has one alt text, also when the phone image shows), required in both languages to publish; starts / ends (India time, optional); **Live**.
- **Order and limit:** one list, sorted by `sort`; the page shows the **first 4 live** slides in that order (a 5th live one is listed as "Not shown: 4 at a time"). Reorder by drag or **Move up / Move down** (keyboard, phone). Reordering renumbers the whole list in one transaction, sent as the full list of ids the editor saw (`CONTENT_CHANGED` if a slide was added or removed meanwhile); it needs `cms.publish` when a published slide moves.
- **Rules (same as FAQs, testimonials and banners):** an unpublished slide is the draft (`cms.edit`); publishing, changing, moving or deleting a published one needs `cms.publish`; `updatedAt` lock (`CONTENT_CHANGED`); publishing is refused with `CONTENT_INCOMPLETE` (detail = the fields: `titleEn/Hi`, `ctaEn/Hi`, `subtitle` when only one language is filled, `tokensEn/Hi`, `placeholdersEn/Hi`, `desktopImage`, `desktopAlt`, `window`); audit `cms.slide_create / _update / _delete / _reorder` with before / after.
- **On time without a cron:** `getHeroSlides(locale)` is cached with `cms:hero-slides`, `cms:media` and the token tags, and its life ends at the next start or end of a published slide (60 s – 1 h), like banners. In Draft Mode it shows unpublished slides too (not ended ones), for preview.
- **Speed (LCP ≤ 2.0 s):** the first slide is rendered on the server as a `<picture>` (mobile source under 640 px, desktop `<img>` with its stored width and height, `fetchpriority="high"`, no lazy loading), so it is in the first HTML and is the LCP image. The other slides are in the HTML but hidden, with `loading="lazy"`, so their images load only when shown. The small client part only switches slides: previous / next, dots, **Pause / Play** (WCAG 2.2.2); it moves every 7 s, never with `prefers-reduced-motion`, and pauses while hovered or focused. One slide = no controls.
- **Media library:** a slide's images count as uses ("Hero slide · <title>"), so they can't be deleted while used; editing an image's alt expires `cms:media`.
- **Admin:** Website → **Hero slides** (`/admin/website/slides`): the sortable list (thumbnail, title, Live / Scheduled / Not published / Ended, window, "Not shown" chip, Edit) and the form (texts English · हिंदी with Insert token, link, the two image pickers with thumbnails and their alt texts, starts / ends, Live, problems, a preview of the slide in both languages, Delete with confirm).

**How P8-T07 + AC-T14 build it (local SEO, city × service pages, service-page SEO):**
- **City pages:** `/{locale}/{city}/{service}` for the six cities in `lib/catalog/cities.ts` × every active service (36 today), e.g. `/hi/begusarai/ac-repair`. The route folder is `(marketing)/[slug]/[service]`: Next allows one parameter name per level, and `[slug]` is the content-page segment; on this route it holds the city key. An unknown city or service (or an inactive one) is 404. The pages are static (`generateStaticParams` for every pair, `ensureStatic`), cached with the catalogue and `cms:city-pages`; a Draft Mode preview shows unpublished content.
- **What a city page shows** (server-rendered, no client JS beyond the call-back form): a link back to the service page; the heading "AC Repair in Begusarai" / "बेगूसराय में एसी रिपेयर" (the catalogue's service name); the **intro** (published CMS text, else a code default built from the service, city and fee); **"Areas we cover in {city}"** as chips (the published list in the page's language, the English list when the Hindi one is empty; left out when empty); the common issues and rate card from the catalogue; the **same side card as the service page** (inspection fee, "Online booking is launching soon" until the public launch, the call-back form → leads, source `service_page`; one shared component, so a later "Book now" changes both); FAQs — one local question "How much does {service} cost in {city}?" answered from the live fee, then the service's published FAQs; "Other services in {city}" and "{service} in other cities" link lists.
- **Search and sharing:** title = the CMS SEO title, else "{Service} in {City} — inspection fee ₹199"; description = the CMS one, else a code default; canonical = the page itself; `hreflang` en / hi / `x-default` (English). A page **without published CMS content** (code default text only) carries `robots: noindex, follow` and is not in the sitemap, so 36 near-identical pages don't count as thin content. The share image is generated (`opengraph-image`, 1200 × 630 PNG, made on request from the cached catalog — only link previews and crawlers fetch it): brand colours, "{Service} in {City}", "Inspection fee ₹199 · Verified technicians", "GharCare". It is **English on both languages**: the image renderer (Satori) can't join Devanagari letters correctly.
- **JSON-LD** (one `@graph`, written with `jsonLdHtml`): `LocalBusiness` (`@id` `<site>/#business`, name, url, telephone = support phone, the office address from Site settings when set, `areaServed` = the six cities), `Service` (name, `serviceType`, provider = the business, `areaServed` = the city in Bihar, IN; `offers` = the inspection fee in INR), `BreadcrumbList` (Home › Service › City) and `FAQPage` when there are questions. The service page gets the same `Service` (area = all six cities), `BreadcrumbList` and `FAQPage`. Google shows FAQ rich results only for government and health sites since 2023, so the rich-results target is the breadcrumb; FAQ, Service and LocalBusiness must still validate without errors.
- **Canonical and hreflang on every public page:** home, service pages, city pages, FAQ, track, become-a-partner, contact and content pages set `alternates` (`lib/seo/alternates.ts`): canonical `/{locale}{path}`, languages en / hi and `x-default` → English. The sitemap lists the same three alternates per URL and adds the **published** city pages. It is made per request (`connection()`) from the cached readers: prerendered at build time its city-page read stalled the build worker's MySQL connection, and per request a newly published city page is listed at once.
- **Service pages link to their city pages** ("AC Repair in your city": the six city names), so every city page is reachable by links, not only through the sitemap. Menus link a city page with a site-address item (`/begusarai/ac-repair`); the menu publish check accepts `/<city>/<active service>`. There is no city hub page (`/begusarai`) yet.
- **Storage (`cms_city_service_content`, migration `0046_city_pages`):** PK (`city`, `service_id`); `intro_en` / `intro_hi` (≤ 1000), `areas` JSON `{ en: string[], hi: string[] }` (≤ 20 names each, ≤ 60 characters), `seo` JSON `{ titleEn, titleHi, descriptionEn, descriptionHi }`, `is_published`, `updated_by`, timestamps. A row that is not published is the draft. Like FAQs and testimonials: saving needs `cms.edit`; publishing, unpublishing or changing a published row needs `cms.publish`; the `updatedAt` the editor loaded is checked (`CONTENT_CHANGED`); audit `cms.city_page_save` (before / after); `cms:city-pages` is expired when live content changed.
- **Publish check (`CONTENT_INCOMPLETE`, detail = the fields):** intro in both languages, each 80–1000 characters (`introEn`, `introHi`); each intro different from every other published city page's intro of the same language (`introEn:duplicate`, `introHi:duplicate` — the "unique intros" rule); SEO title ≤ 60 and description ≤ 160 (enforced on every save), and each pair in both languages or neither (`seoTitle`, `seoDescription`).
- **Service-page SEO:** the `seo` block of page `service:<slug>` in `cms_blocks` (the AC-T09 draft → publish → versions flow): `titleEn/Hi` (≤ 60), `descriptionEn/Hi` (≤ 160), `imageId` (a media item: the share image; empty = the site default from Site settings → SEO). Publishing needs each pair in both languages or neither (`seo.title`, `seo.description`) and an image with alt text in both languages. The service page uses it for its title, description and `og:image`; nothing published → the service's name and description as before. Saving checks the `seo` block's shape (other block types on a service page stay free-form JSON, as in AC-T09).
- **Admin:** Website → **SEO & city pages** (`/admin/website/seo`, `cms.edit`):
  - **Service pages:** one card per active service with its state (Default / Changes not published / Published), SEO title and description in English and हिंदी with character counts, the share-image picker, **Save draft** and **Publish** (`cms.publish`).
  - **City pages:** a grid of cities × services; each cell shows Published / Draft / Empty and opens the editor; "12 of 36 published".
  - **City page editor** (`/admin/website/seo/<city>/<service>`): intro (English, हिंदी, counts), areas (one per line, each language), SEO title and description (both languages, counts, placeholders show the default), **Published**, Save, **Preview** (opens the page in Draft Mode), problems listed by field.

### 7.4 CMS editor UX (wireframe — Home page)
```
┌───────────────────────────────────────────────────────────────────────────────┐
│ Website › Home page                    Draft · saved 10:42   [Preview] [Publish]│
├──────────────────────────────┬────────────────────────────────────────────────┤
│ Sections (drag to reorder)   │  Hero                                    [👁 On] │
│ ≡ Hero                  👁   │  ┌ English ┬ हिंदी ┐                            │
│ ≡ Featured services     👁   │  Headline  [Repairs made easy. Care you trust.] │
│ ≡ How it works          👁   │  Subtext   [Book a verified technician…      ]  │
│ ≡ Trust badges          👁   │  CTA label [Book a service]                     │
│ ≡ Cities served         👁   │  Image     [hero.webp ▾]  [Choose from library] │
│ ≡ Testimonials          ⊘   │                                                 │
│ ≡ FAQ preview           👁   │  ⓘ Hindi missing for "Subtext" — required        │
│ ≡ Become a partner      👁   │                                                 │
│ ≡ Install app           👁   │  Versions ▸  v12 (live) · v11 · v10 …           │
└──────────────────────────────┴────────────────────────────────────────────────┘
```

### 7.5 Banner editor (wireframe)
```
┌ New banner ───────────────────────────────────────────────┐
│ Placement  (•) Site top  ( ) App home  ( ) Partner home    │
│ Message EN [Winter offer: Geyser service at ₹149      ]   │
│ Message HI [सर्दी ऑफर: गीज़र सर्विस सिर्फ ₹149            ]   │
│ Link       [/services/geyser-repair]   Style [Offer ▾]    │
│ Audience   [Customers ▾]  Cities [Begusarai ✕] [+]        │
│ Starts [01 Dec 09:00]  Ends [31 Jan 23:59]  Priority [2]  │
│ Preview:  ┌──────────────────────────────────────────┐   │
│           │ 🔥 Winter offer: Geyser service at ₹149 › │   │
│           └──────────────────────────────────────────┘   │
│                              [Save draft]  [Publish]      │
└───────────────────────────────────────────────────────────┘
```

### 7.6 Full website control map — "what controls what"

Every visible part of the public site and apps, and where staff change it. Anything marked **code** needs a developer by design.

| Public element | Controlled from | Notes |
|---|---|---|
| Logo, favicon, app icon, OG image | Theme & branding | App icons need a rebuild of the manifest icons → auto-generated on publish (§7.9) |
| Brand colours | Theme & branding → **presets only** | Contrast-checked presets (§7.9) |
| Fonts, layout, component design | code | Performance and consistency |
| Announcement bar (top strip, up to 5 rotating lines) | Banners → Announcement bar | Some lines are **derived** (e.g. "Now serving Begusarai & Patna" from active areas) |
| Header menu | Menus → Header | Items: page, service, city page, custom URL; en/hi labels; order; visibility |
| Footer columns, quick links, policy links | Menus → Footer | Policy link labels come from page titles |
| Footer business block (legal name, address, GSTIN, grievance officer) | Site settings → Business | Required before launch; placeholders block publishing |
| Floating WhatsApp button | Site settings → Contact | Number, prefilled message (en/hi), show on which pages |
| Support phone / hours / email | Site settings → Contact | Used everywhere through tokens |
| Home hero (slides) | Home page → Hero slides | Up to 4 slides: desktop + mobile image, alt, title, subtitle, CTA, schedule, drag reorder |
| Home sections (order, show/hide, texts) | Home page | §7.1 |
| Featured / seasonal services | Services → featured toggle | |
| Service pages (text, FAQs, images, SEO) | Services + Home page (`service:<slug>` blocks) | Fees and rate card come from the catalog |
| City × service landing pages | SEO & city pages | |
| About, Contact, legal and custom pages | Pages | Live tokens (§7.8) |
| FAQs (FAQ page, home, service pages) | FAQs | |
| Testimonials | Testimonials / approved reviews | Real reviews 4–5★ or consented entries only |
| Popups / announcement modal | Banners → Popups | Guardrails (§7.12) |
| Contact / callback / partner-enquiry forms | Fields fixed in code; recipients & auto-reply text in Site settings | Submissions go to Leads |
| SEO defaults, sitemap inclusion, redirects | SEO & redirects | Sitemap and robots are generated from published content |
| Tracking IDs (GA4, Meta Pixel, Google Ads) | Site settings → Tracking | IDs only, loaded after consent (§7.13) |
| Maintenance mode, sign-ups on/off per city | Settings & feature flags | |
| Push / in-app notification texts | Notification templates | SMS texts read-only (DLT) |
| UI labels (buttons, form labels) | code (`messages/*.json`) | Copy overrides → PARKING-LOT |

### 7.7 Typed settings registry (pattern from Kratavo, ADR-023)
- One file, `lib/settings/registry.ts`, maps every setting key to `{ zod schema, default, group, label (en/hi), help text, input type, permission }`. Input types: `text | textarea | email | phone | money | int | boolean | lines | image | select | colorPreset | json`.
- Keys are namespaced: `site.*`, `contact.*`, `business.*`, `grievance.*`, `booking.*`, `dispatch.*`, `fees.*`, `warranty.*`, `payment.*`, `notify.*`, `seo.*`, `tracking.*`, `theme.*`, `flags.*`.
- The admin **Settings** screen is generated from the registry (tabs = groups). Adding a setting takes ~2 lines of code and needs no new UI.
- **v2 (AC-T07):**
  - **Registry entry:** `{ schema, default, group, input }` plus optional `permission` (default `settings.edit`; the page only shows, and the save only accepts, keys the staff member may edit) — so a new setting is still ~2 lines plus its two message strings. New input types: `lines`-style `cities` (tick boxes from the active service areas). Keys keep their v1 flat names (no rename migration); the namespaced groups below arrive with the features that use them.
  - **Groups now:** Flags, Dispatch, Bookings & fees, Contact, Partners & payments, Business (P7-T07: `business_name`, `business_address`, `business_gstin` — the seller block of new invoices), SMS — shown as **tabs** (one form; Save covers every tab; a refused save opens the tab of the first highlighted setting, and a tab with a highlighted setting shows a dot).
  - **Later groups, with their tasks:** Site & SEO defaults (AC-T10 / AC-T14), Theme (AC-T20), Tracking tags (AC-T22), Payment env status (AC-T16, Integrations health), Business & grievance (AC-T24), Notifications (AC-T08).
  - **Read path:** `getPublicSettings()` (`lib/settings/cached.ts`, tag `settings`) is the "site info" for pages: support contact, fees text, maintenance banner, partner sign-ups open. Services read `getSetting` / `getAllSettings` uncached, so a flag takes effect on the next request.
- **v1 (P4-T10):** the `app_settings` keys of `lib/settings/registry.ts` gain `group` and `input` (`int | number | money | boolean | phone | text | slots | weights | localizedText`); labels and hints live in `messages/*.json` (`admin.settings.keys.<key>`), like every UI string. One page with a section per group (no tabs while there are four). Concurrency is per key: the form sends each changed key's loaded value, and the save is refused if any of them changed since (`SETTINGS_CHANGED`). Only admins (`settings.edit` comes with staff roles, AC-T01).
- **Write path:**
  - The server validates each key against its schema and rejects unknown keys.
  - Cross-field rules run on the merged result (e.g. late-cancel fee ≤ smallest inspection fee; GSTIN state code matches the business state).
  - All keys are saved in one transaction, with **optimistic concurrency** (reject if changed since load; show a diff).
  - Before/after values are audit-logged.
  - The save triggers `revalidateTag('settings')`.
- **Read path:**
  - `getSetting(key)` is cached (tag `settings`).
  - An invalid or missing value falls back to the default, so a fresh database works like a seeded one.
  - `getSiteInfo()` builds a typed view for the layout (header, footer, WhatsApp button, JSON-LD). A `null` field renders a visible "[to be filled]" only in preview/staging, never in production.
- **Secrets never live in settings.** API keys stay in env; the admin shows only "configured / not configured" (Integrations health).

### 7.8 Live tokens & placeholder guard (pattern from Kratavo)
- Pages, FAQs, banners and notification templates can use **tokens** that render current values:
  - `{{support_phone}}`, `{{support_hours}}`
  - `{{fee.ac-repair}}`, `{{rate.ac-repair.gas_refill}}`
  - `{{warranty_days}}`, `{{late_cancel_fee}}`
  - `{{cities_served}}`
  - `{{grievance.name}}`, `{{business.gstin}}`
- **Conditional blocks:** `{{#if payment.online_enabled}}…{{/if}}`.
- The policy text therefore **can never contradict** the actual fees, warranty or payment options.
- The token parser produces typed nodes (never raw HTML).
- The editor offers an "Insert token" menu, a live preview using the public renderer, and lint warnings (unknown token, missing Hindi, very long lines).
- **Placeholder guard:** text like `[OWNER: grievance officer phone]` is counted per page and shown in a "Needs attention" widget.
  - Publishing is **blocked** while placeholders remain (super_admin can override for staging only).
  - The public-launch gate requires zero placeholders.
  - Kratavo's live contact page shows unfilled placeholders; we prevent that by design.
- **Reset to default:** every page and block has built-in default text in code (`content/defaults/*`), used until the first publish and available via "Reset to default".
- A "Legal reviewed on <date> by <name>" flag is stored per legal page version.

**How AC-T24 builds it (pages now; FAQs, banners and templates reuse it in AC-T12 / AC-T13):**
- **Syntax** (`lib/cms/tokens.ts`, pure, runs in the browser too): `{{name}}` and `{{#if name}}…{{/if}}` (nesting allowed). The parser gives typed nodes (text, token, if); the result is Markdown source that the §7.3 renderer turns into elements, so a value can never become HTML. Values are Markdown-escaped.
- **Tokens** (the catalogue the editor's **Insert token** menu lists, with labels in English and Hindi):

  | Token | Value (in the page's language) | From |
  |---|---|---|
  | `support_phone`, `support_whatsapp` | `+91 98765 43210` | Settings → Contact |
  | `support_email`, `support_hours` | as typed | Website → Site settings |
  | `warranty_days` | `30` | Settings → Bookings |
  | `late_cancel_fee` | `₹49` | Settings → Bookings |
  | `cities_served` | `Begusarai, Patna, …` (हिंदी: `बेगूसराय, पटना, …`) | the city list (`lib/catalog/cities.ts`) |
  | `business.name`, `business.address`, `business.gstin` | as typed | Settings → Business |
  | `grievance.name`, `grievance.email`, `grievance.phone` | as typed | Settings → Business (**new settings** `grievance_name`, `grievance_email`, `grievance_phone`, default empty) |
  | `fee.<service>` | inspection fee, `₹199` | the catalog |
  | `inspection_fee_from` | the lowest inspection fee, `₹149` (AC-T12) | the catalog |
  | `rate.<service>.<item>` | rate card range, `₹800 – ₹2,500` (one amount when min = max) | the catalog |

  Conditions for `{{#if …}}`: `payment.online_enabled` (a Razorpay key is set, 05 §6.1), `late_cancel_fee.next_booking` (the P7-T08 setting), or any token above (true when it has a value).
- **Missing values:** a token without a value (e.g. no grievance officer yet) renders as the placeholder `[OWNER: <token label>]` when the guard checks a page, and as nothing on the public site — the guard keeps such a page from being published, so this only matters for a value cleared after publishing (it then shows on the dashboard, below). Defaults put optional values inside `{{#if}}`.
- **Unknown tokens / broken `{{#if}}`** are lint errors: they block publishing like placeholders (problem `tokensEn` / `tokensHi`), and show under the field. Other lint warnings (don't block): a line over 600 characters.
- **Placeholder guard:** `[OWNER: …]` (after tokens are filled in) is counted per language. Publishing (now or by the cron) is refused with `CONTENT_INCOMPLETE` and the problems `placeholdersEn` / `placeholdersHi` while any remain. **Override for staging only:** when the server has `CMS_ALLOW_PLACEHOLDERS=on` (never set in production, guides/07) a **super_admin** sees "Publish anyway" and the audit records `override: true`. The cron never overrides.
- **Where it shows:** the editor lists the problems under each body (with the count) and its preview fills the tokens with today's values; the Pages list has a **Needs attention** column (placeholders or token errors in the draft, or a live page that now renders a placeholder); the content editor's dashboard card counts those pages and links to the list. The public-launch gate (P8-T12) is "this count is zero".
- **Rendering:** every public content page (and contact's intro) fills tokens with `getTokenValues(locale)` — cached with the `settings`, `catalog` and `cms:settings` tags, so changing the warranty days in Settings updates the Terms page on the next visit, with no republish.
- **Defaults:** the default texts (`messages/*.json` → `cmsPages.*`, both languages, checked by `pnpm i18n:check`; this is what "`content/defaults/*`" means here) use tokens for every amount, day count and contact detail. Fixed pages get **Reset to default** in the editor (the draft becomes the default text; publish to make it live). Home sections already have it (AC-T10).
- **Legal reviewed:** on a published version of a legal page, `cms.publish` staff can record **Legal reviewed** (reviewer's name, date); the version list then shows "Legal reviewed on <date> by <name>". Audit `cms.legal_review`. Columns `cms_page_versions.reviewed_by_name`, `reviewed_on`, `reviewed_marked_by` (migration 0035).

### 7.9 Theme & branding (guard-railed, ADR-024)
- **Editable:** logo (SVG/PNG), favicon, OG/default share image, app icon source (512 px — maskable/192/180 variants generated on publish), and the **colour preset**.
- **Colour presets:** 3–5 palettes defined in code, each pre-validated for WCAG AA in the design system: "GharCare Navy" (default), "Deep Teal", "Royal Blue", "Festive" (seasonal accent).
  - A preset sets CSS variables (`--color-navy-700`, `--color-orange-500`…) through a server-rendered `<style>` in the root layout. No client JS, no layout shift.
  - **Free colour pickers are not offered.** A bad colour choice could make buttons unreadable. A new preset is added in code after a contrast check.
- **Seasonal accent:** an optional festive accent (Diwali, Holi, Chhath) for banners and badges, with a schedule. The base palette stays the same.
- **Not editable:** fonts, spacing, component shapes (performance + consistency).

**How AC-T20 builds it (theme & branding):**
- **Presets (code, `lib/brand/theme.ts`):** "GharCare Navy" (`navy`, today's colours, the default), "Deep Teal" (`teal`), "Royal Blue" (`royal`). A preset replaces the navy family (`--color-navy-50/100/700/900`: header, buttons, links, selected states, footer). **Festive accents** (`diwali`, `holi`, `chhath`) replace the orange family (`--color-orange-50/500/700`: call-to-action buttons, badges, offer banners, highlights) between their start (optional, empty = now) and end, in India time; the preset stays. "Festive" is an accent, not a preset. Every other token in `globals.css` never changes.
- **Contrast test:** `lib/brand/theme.test.ts` checks every text / background pair the site uses (white and the literal light tints on navy-700 / navy-900, navy-700 on white / bg / navy-50 / navy-100, ink on navy-50 / orange-500 / orange-50, orange-700 on white / bg / orange-50, the hero's orange eyebrow on navy…) at ≥ 4.5 : 1 for **every preset × accent**, and that the default preset equals `globals.css`. A colour edited to fail breaks the tests.
- **Showing:** the root layout puts a server-rendered `<style>` (`:root{--color-…}`, only the variables that differ from today's) in `<head>`; no client JS, nothing moves. `getTheme()` is cached on `cms:theme` + `cms:media`, until the accent's next start or end (60 s – 1 h, `stale` 5 min so it stays in the static shell). The viewport `theme-color` and the manifest's `theme_color` follow the preset. The house mark's tile uses `navy-700`, so it follows too.
- **Logo:** a media-library picture shown instead of the house mark next to "GharCare" (header, footer, sign-in), 40 × 40, `object-contain` (a square picture works best); empty = the house mark. The name and tagline stay text.
- **App icon & favicon:** one square picture from the media library. When saved, the browser draws it into a 512 × 512 PNG (media pictures are WebP / JPEG, which the server can't redraw) and samples its corner colour; the server checks the PNG (type, 512 × 512, ≤ 500 KB), stores it (`files`, `site-media/app-icon-<id>.png`) and the old one is removed. `/icons/app/{icon-192,icon-512,maskable-512,apple-180,favicon-48}.png` draw the variants from it (maskable: the picture at 80 % on the corner colour), cached by the browser for a day; the manifest, the favicon and the iOS icon point there (with `?v=<file id>`) while one is set, else to today's icons. The partner app keeps its own icons (ADR-011).
- **Share image:** stays in Site settings → SEO (AC-T10); the Theme tab links to it.
- **Storage and rights:** `cms_settings` key `theme` (`preset`, `logoId`, `appIcon {sourceId, fileId, background}`, `festive {accent, startsAt, endsAt}`), no migration. It goes live when saved, so saving needs `cms.publish` (`cms.edit` can open the tab); the `updatedAt` the form loaded is checked (`CONTENT_CHANGED`); a logo or icon must be a media item (`VALIDATION`); audit `cms.theme` (before/after). The pictures show in the media library as used by "setting · theme" and can't be deleted while used.
- **Admin:** Website → **Theme**: preset cards with swatches, festive accent with start / end, logo and app-icon pickers with previews, a live preview (top bar, buttons, link, badge, offer banner, footer) that follows the choices, Save.

### 7.10 Menu builder
- Menus: `header`, `footer_col_1..3`, `footer_bottom` (policy links), `partner_footer`.
- Item types: page, service, city page, custom URL, or "auto: active services" / "auto: active cities".
- Each item: en/hi label, order (drag + keyboard up/down — accessible sortable list, as in Kratavo `sortable-list.tsx`), visibility, open in new tab, optional badge ("New").
- Draft → publish like other CMS content.
- Broken-link check on publish (an internal target must exist and be published).

**How AC-T19 builds it (menu builder):**
- **Menus now:** `header` (the top bar's links, desktop), `footer_col_1`, `footer_col_2`, `footer_col_3` (the three link columns next to the footer's logo block) and `footer_bottom` (the legal links row). `partner_footer` waits until the partner app has a footer (today it has a bottom bar only); city pages (P8-T07) are linked with a site-address item (`/begusarai/ac-repair`) rather than their own item type; "auto: active cities" still lists the city names as text (there is no city hub page to link to yet).
- **One row per menu:** `cms_menus` keeps the whole menu in `draft` and `published` JSON, like `cms_blocks`: a menu is ordered, nested and published as one piece, so there is no separate items table. No row, or no published copy → the public site shows the **code default**, which is today's header and footer (so nothing changes until someone publishes). The editor starts from the draft, else the published copy, else the default.
- **Menu content:** `titleEn` / `titleHi` (≤ 40; the column heading for footer columns, the list's accessible name for the legal row; the header has none) and `items` (≤ 12). An item: `id`, `type`, `target`, `labelEn` / `labelHi` (≤ 40), `visible`, `newTab`, `badge` (shows "New" / "नया"), and in the header only `children` (≤ 8, one level, no auto types).
  - `page` → a content page by slug (`/about`, `/careers`…); `service` → a service by slug (`/services/<slug>`); `url` → a site address (`/track`, `/#services`; the language is added) or a full `https://` address; `auto_services` → every active service, by name, in catalogue order; `auto_cities` → the city list. Auto types: footer columns only, no label.
  - The editor fills an empty label from the chosen page's title or service's name.
- **Publish check (`CONTENT_INCOMPLETE`, detail = comma-separated codes):** a footer column or the legal row needs both titles (`titleEn`, `titleHi`); each **visible** item (and visible child of a visible item) needs both labels (`<id>:labelEn`, `<id>:labelHi`) and a working target: a page must be a built-in page or a custom page with a published version (`<id>:page`), a service must be active (`<id>:service`), a site address must lead to a page that exists — home (`/`, `/#…`), `/services/<active slug>`, a built-in or published page, or one of the app's own pages (`/track`, `/faq`, `/contact`, `/become-a-partner`, `/login`) — (`<id>:link`). Hidden items aren't checked and aren't shown.
- **Showing:** `getMenus(locale)` (all menus at once) is cached with `cms:menus`, `catalog` and `cms:pages`; Draft Mode shows drafts. While rendering, an item whose page or service has gone away is left out rather than shown broken. Header items with children open a small list (a `<details>` element, no JS). A new-tab link gets `rel="noopener noreferrer"` and a hidden "(opens in a new tab)".
- **Rights and history:** saving the draft needs `cms.edit`; publishing `cms.publish`; "Discard changes" puts the published copy (or the default) back into the draft. Saves carry the `updatedAt` the editor loaded (`CONTENT_CHANGED`). Audit `cms.menu_save` (before/after draft) and `cms.menu_publish` (before/after published).
- **Admin:** Website → **Menus**: the five menus with their state (Default / Changes not published / Published); for the chosen one the titles, the items in a sortable list (drag or Move up / down; the header's sub-items in their own list under their item), an item form (type, page / service / address, labels, shown, new tab, "New" badge, and in the header "Show under"), Save draft, Publish, Discard changes, Start from the default; refused publishes list each problem by the item's label.

### 7.11 Redirect manager
- Table `redirects (from_path, to_path, status 301|302, hits, last_hit_at, created_by)`.
- **Automatic:** changing a slug (service, page, city page) creates a 301 from the old path, so SEO and shared links never break. Kratavo only shows a warning.
- **Manual:** add/edit redirects; detect loops/chains; CSV import.
- Applied in `middleware.ts` from a cached map (tag `redirects`). Hit counts are batched.
- **As built (AC-T21):**
  - **Table `redirects`** (migration 0051): `id`, `from_path` (unique), `to_path`, `status` (301 / 302), `source` (`auto` / `manual` / `import`), `hits`, `last_hit_at`, `created_by`, timestamps.
  - **Paths have no locale:** `/services/ac-repair` covers `/en/services/ac-repair`, `/hi/services/ac-repair` and a bare `/services/ac-repair` (sent straight to the saved language, one hop). The query string is kept. A path starts with `/`, has no `//`, `?` or `#`, at most 255 characters, no trailing `/`; neither side may be under `/admin`, `/api` or `/_next`, and `from` can't be `/`. The target is always on our site (no open redirects).
  - **Automatic, on a service's slug change** (Services editor; the web address is editable now, with a note that old links keep working): in the same transaction, 301s from `/services/<old>`, `/app/book/<old>` and every city × service page `/<city>/<old>` to the new paths; the service's SEO block (`service:<old>` → `service:<new>`) and menu items pointing at it (a "service" item, or a link to `/services/<old>`) move with it. CMS pages and city pages have fixed slugs, so nothing else renames; a moved page gets a manual redirect.
  - **Chains and loops:** saving A → B when B → C exists stores A → C (followed up to 10 hops; back at A → refused `REDIRECT_LOOP`); every X → A becomes X → C; so a chain is always one hop. The same old address twice → `REDIRECT_EXISTS` (edit that one); a bad path → `REDIRECT_PATH`. On a slug change, redirects *from* the new addresses are deleted first (those pages are live again, e.g. a slug renamed back). The SEO block moves only when the new slug has none yet.
  - **Manual:** Website → **Redirects** `/admin/website/redirects` (`cms.edit`): the list (from, to, 301/302, source, hits, last hit), add, edit, delete, **CSV import** (`from,to,status`, header optional, up to 500 rows (`REDIRECT_TOO_MANY`); every row checked, the result lists what was added / updated and the rejected lines with why, a would-be loop included). Audit `redirect.create` / `redirect.update` / `redirect.delete` / `redirect.import`; a slug change's rows are in its `category.update` entry.
  - **Proxy:** `proxy.ts` (Node runtime) can't use `use cache` or cache tags (Next 16), so it keeps the whole map in process memory: reloaded when older than 60 s, and at once in the same process after a save (a stale flag on `globalThis`). A database error or a load slower than 1 s skips redirects for that request. Hits are counted in memory and written in batches (`hits = hits + n`, `last_hit_at`) at most every 10 s. An old map is answered from memory while it reloads in the background. GET/HEAD only; the proxy has its own 2-connection pool and plain SQL (`lib/redirects/mysql-store.ts`). Code: `lib/redirects/paths.ts` (rules), `runtime.ts` (map), `lib/services/redirects.ts` (writes, `moveServiceSlug`).

### 7.12 Popups (with guardrails)
- One popup type: an **announcement bottom-sheet / modal** (title, text, image, CTA, en/hi).
- **Rules:** audience + cities, schedule, frequency cap (once per user per campaign), trigger (after 10 s or 50% scroll — never on first paint), and **never** on login, booking, payment or partner job screens.
- At most 1 active popup per audience at a time. Dismiss is remembered.
- No layout shift: the popup is an overlay loaded lazily after interaction-idle. Clicks are tracked.

### 7.13 Tracking & marketing tags (no arbitrary scripts)
- Settings fields for **GA4 ID, Meta Pixel ID, Google Ads conversion ID** only.
- Loaded with `next/script` `lazyOnload`, **only after the visitor accepts analytics/marketing cookies** (a small consent banner, shown only when any tag is configured).
- **No free-text "head/body script" box.** That is an XSS and performance risk. A new tag type is added in code after review.
- First-party events (ADR-018) keep working without consent because they hold no personal data.

**How AC-T22 builds it (announcement bar, popups, tracking tags):**
- **Announcement bar** (website only, a thin strip above the site-top banner and the header):
  - Stored as one `cms_settings` row, key `announcement`: up to 5 **own lines** (English and Hindi ≤ 100 characters, plain text with live tokens §7.8, optional link: a site path `/…` or `https://`, like banners) and two **derived lines** that can be switched on: "Now serving {{cities_served}}" and "Inspection from {{inspection_fee_from}}". Their text is fixed in code and filled from the active service areas and the catalog, so they can't say anything the settings don't; a derived line whose value is empty is left out. At most 5 lines in all (own + derived). No lines = no bar.
  - Saving makes it live at once: needs `cms.publish`; `updatedAt` lock (`CONTENT_CHANGED`); audit `cms.announcement` with before/after; refused with `CONTENT_INCOMPLETE` when a line misses a language, has a broken token or an `[OWNER: …]` placeholder (detail: `lines.<n>.en` / `.hi` / `.tokensEn` …), `VALIDATION` for a bad link or too many lines.
  - Public read `getAnnouncement(locale)` cached on `cms:announcement` + the token tags (settings, catalog, site settings).
  - **No layout shift:** all lines are in the server HTML, stacked in one grid cell, so the strip is as tall as its tallest line from the first paint; the others are hidden (`invisible`, `aria-hidden`). It moves to the next line every 6 s with a fade, pauses while hovered or focused and has a **Pause / Play** button (WCAG 2.2.2); with `prefers-reduced-motion` it doesn't move by itself and shows **Next** instead. One line = no controls.
  - Admin: Website → Banners → **Announcement bar** (`/admin/website/banners/announcement`): the lines (add, remove, Move up / down, Insert token), the two derived lines with today's text, a preview in both languages, Save and publish.
- **Popups** (`cms_popups`, migration 0040):
  - A popup: title (≤ 60), text (≤ 240, plain text with live tokens), optional picture from the media library (its alt text from the library, needed in both languages), optional button (label ≤ 30 + link, both or neither), all text in English and Hindi; **audience**; cities (customers only); **trigger**; starts / ends (India time, optional); **Live**.
  - **Audience decides where it can appear — an allow-list, so it can never reach login, booking, payment, tracking, partner or admin screens:**
    - `visitors`: the website's pages (the marketing layout), except `/track`. No cities (visitors aren't signed in).
    - `customers`: only the customer app's **home** (`/app`). With cities: customers whose default address is in one of them (as banners).
    - The client part also checks the current path (`popupAllowed(path)`) and closes the popup if the visitor moves elsewhere.
  - **Trigger:** `delay` = 10 s after the page loaded, or `scroll` = once the visitor has scrolled half the page — never on first paint; not while the cookie banner is waiting for an answer.
  - **Once per device:** a popup that has been shown is remembered (localStorage, by id) and never shows again on that device. **One live per audience:** publishing is refused (`CONTENT_INCOMPLETE`, `overlap`) while another published popup of the same audience has an overlapping window (an empty start = now, an empty end = open).
  - **Light:** the page gets only the popup's data and a tiny watcher; the overlay (a native `<dialog>`: a bottom sheet on phones, centred on wider screens, with Close, Esc and a click outside) is a separate chunk loaded when the trigger fires; its picture loads then. Being an overlay, it moves nothing. A tap on its button sends `popup_clicked` (`popup` = id, `surface` = audience).
  - **Rules like banners:** an unpublished popup is the draft (`cms.edit`); publishing, changing, unpublishing or deleting a published one needs `cms.publish`; `updatedAt` lock; audit `cms.popup_create / _update / _delete` with before/after. Publish checks (`CONTENT_INCOMPLETE`): `titleEn/Hi`, `bodyEn/Hi`, `ctaEn/Hi` (a link without a label or the other way round), `tokensEn/Hi`, `placeholdersEn/Hi`, `imageAlt`, `window`, `overlap`. A popup's picture counts as used in the media library ("Popup · <title>").
  - Public read `getPopup(audience, locale)`: the live popup (newest start first) in one language, tokens filled, cached on `cms:popups` + `cms:media` + token tags until its next start or end (60 s – 1 h).
  - Admin: Website → Banners → **Popups** (`/admin/website/banners/popups`): list with Live / Scheduled / Ended / Not published, audience, cities, window and clicks in the last 30 days; the form with a preview in both languages.
- **Tracking tags:**
  - Site settings → **Tracking** (a `cms_settings` group like the others, saved with `cms.publish`, audited `cms.settings`): **GA4 measurement ID** (`G-` + 6–12 letters/digits), **Meta Pixel ID** (10–20 digits), **Google Ads ID** (`AW-` + 6–12 digits). Only these shapes are accepted, so nothing else can reach the page's script.
  - **Cookie banner** on the website and in the customer app, only while at least one ID is set: a small bar fixed to the bottom (an overlay, no layout shift) — "We'd like to use cookies to measure visits (Google Analytics) and ads (Meta, Google Ads)." with **Accept** and **Reject** of equal weight and a link to the privacy policy. The answer is kept on the device (localStorage: the answer and the tag kinds it was given for); a new kind of tag asks again. The footer shows **Cookie choices** (only while an ID is set) to change it.
  - **Nothing third-party loads before Accept.** After Accept, `next/script` with `lazyOnload` loads `gtag.js` once (GA4 and/or Google Ads config) and the Meta Pixel snippet (PageView). Reject, or no answer: no request to Google or Meta. Not loaded on login, partner or admin pages.
  - First-party events (`/api/events`) keep working without consent.
- **Performance check (e2e):** with the bar, a live visitor popup and all three IDs set, the home page makes no third-party request before consent, the popup's chunk isn't loaded before its trigger, CLS stays 0 with the bar and the cookie banner, none of them is the LCP element under throttling (the absolute ≤ 2.0 s check stays with AC-T18's slides test: on a shared laptop the same page measures 0.9–3.3 s from run to run), and the first-load JS stays within the public budget (NFR-P-03: ~189 KB baseline + 25 KB).

## 8. Data model additions (summary — details go in the Drizzle schema and migrations)

MySQL (ADR-030): enums are `ENUM(...)` columns, `JSON` replaces `jsonb`, list columns are `JSON` arrays, timestamps are `DATETIME` in UTC.

| Enum | Values |
|---|---|
| `staff_role` | `super_admin`, `ops_manager`, `ops_agent`, `field_agent`, `finance`, `content_editor` |
| `cms_status` | `draft`, `published`, `archived` |
| `banner_place` | `site_top`, `app_home`, `partner_home`, `booking_flow` |

| Table | Key columns |
|---|---|
| `staff_members` | `user_id PK → profiles`, `staff_role`, `cities json array`, `is_active`, `invited_by`, `created_at` |
| `role_permissions` | `staff_role`, `permission text` — PK (staff_role, permission); seeded by migration |
| `customer_notes` | `id`, `customer_id`, `author_id`, `body`, `created_at` |
| `profiles` (+cols) | `tags json array`, `is_blocked bool`, `blocked_reason text`, `blocked_by uuid` |
| `mechanic_actions` | `id`, `mechanic_id`, `type` (`warning` / `pause` / `unpause` / `suspend` / `reinstate`), `reason`, `until datetime`, `by`, `seen_at` (warnings), `created_at` |
| `mechanics` (+col) | `dispatch_paused_until datetime null` (AC-T06) |
| `cms_settings` | `key PK`, `value json`, `updated_by`, `updated_at` |
| `cms_blocks` | `id`, `page` (`home`, `service:<slug>`), `type` (`hero`, `how_it_works`…), `draft json` and `published json null` (each `{ sort, visible, data }`), `status`, `updated_by`, `updated_at`, `published_at` — unique (page, type) |
| `cms_block_versions` | `id`, `block_id`, `data json`, `published_by`, `published_at`, `note` |
| `cms_pages` | `id`, `slug unique`, `type` (`legal` / `info`), `draft json` and `published json null` (title, body Markdown and SEO in both languages), `status`, `publish_at`, `scheduled_by null`, `scheduled_note null` (AC-T11), `requires_reconsent bool`, `updated_by`, `published_at`, timestamps |
| `cms_page_versions` | `id`, `page_id`, `data json`, `published_by`, `published_at`, `note`, `reconsent bool` (AC-T11), `reviewed_by_name`, `reviewed_on date`, `reviewed_marked_by` (AC-T24) |
| `cms_faqs` | `id`, `category`, `q_en/q_hi`, `a_en/a_hi`, `sort`, `show_on json array`, `service_id null`, `is_published`, `updated_by`, timestamps (AC-T12) |
| `cms_testimonials` | `id`, `name`, `city null`, `text_en/hi`, `rating`, `photo_asset_id null`, `review_id null`, `consent bool`, `is_published`, `sort`, `updated_by`, timestamps (AC-T12) |
| `cms_banners` | `id`, `placement banner_place`, `message_en/hi`, `link null`, `style`, `audience` (`customers` / `partners` / `all`, follows the placement), `cities json array`, `starts_at null`, `ends_at null`, `priority`, `is_published`, `updated_by`, timestamps (AC-T13) |
| `cms_city_service_content` | `city` (key from `lib/catalog/cities.ts`), `service_id`, `intro_en/hi`, `areas json` `{en: string[], hi: string[]}`, `seo json` `{titleEn, titleHi, descriptionEn, descriptionHi}`, `is_published`, `updated_by`, timestamps — PK (city, service_id); migration 0046 (§7.3 "How P8-T07 + AC-T14 build it") |
| `media_assets` | `file_id PK → files` (kind `cms_media`: path, mime, bytes), `name`, `width`, `height`, `alt_en/hi`, `uploaded_by`, `updated_at`, `created_at` |
| `message_templates` | `id`, `event`, `channel` (`push` / `in_app` / `sms`; v1 writes `push` = push + in-app), `title_en/hi`, `body_en/hi`, `variables json array`, `is_active` (one active per event + channel), `version`, `note`, `updated_by`, `created_at` — overrides of the built-in texts (AC-T08); SMS stays read-only from code + env |
| `broadcasts` | `id`, `audience json`, `audience_key`, `channel`, `title_en/hi`, `body_en/hi`, `link`, `scheduled_at`, `status` (`scheduled` / `sent` / `cancelled`), `sent_at`, `recipients_count`, `created_by`, `cancelled_by`, `created_at` |
| `privacy_requests` | `id`, `user_id`, `type` (`export` / `delete` / `correct`), `status`, `due_at`, `handled_by`, `note`, timestamps |
| `cms_hero_slides` | `id`, `title_en/hi` ≤ 80, `subtitle_en/hi` ≤ 160, `cta_label_en/hi` ≤ 30, `link null` ≤ 300, `desktop_asset_id null`, `mobile_asset_id null` (→ `media_assets`; alt texts come from the media library), `sort`, `starts_at null`, `ends_at null`, `is_published`, `updated_by`, `updated_at`, `created_at` (AC-T18, migration 0038) |
| `cms_menus` | `key PK` (`header`, `footer_col_1`…`footer_col_3`, `footer_bottom`), `draft` JSON, `published` JSON null, `updated_by`, `updated_at`, `published_at` — the menu's title and items (`id`, `type` `page` / `service` / `url` / `auto_services` / `auto_cities` (`city_page` with AC-T14), `target`, `label_en/hi`, `visible`, `new_tab`, `badge`, header `children`) live in the JSON (AC-T19, §7.10); migration 0039 |
| `cms_popups` | `id`, `audience` (`visitors` / `customers`), `cities json array`, `title_en/hi` ≤ 60, `body_en/hi` ≤ 240, `image_asset_id null` (→ `media_assets`), `cta_label_en/hi null` ≤ 30, `link null` ≤ 300, `trigger` (`delay` / `scroll`), `starts_at null`, `ends_at null`, `is_published`, `updated_by`, timestamps (AC-T22, migration 0040) |
| `redirects` | `id`, `from_path unique`, `to_path`, `status_code` (301/302), `hits`, `last_hit_at`, `auto bool`, `created_by` |
| `leads` | `id`, `type` (`contact` / `callback` / `partner_enquiry` / `area_interest` / `bulk_amc`), `name`, `phone`, `email null`, `city null`, `message null`, `service_id null` (callback from a service page), `source` (`contact_page` / `service_page` / `booking_help` / `partner_page` / `area_check` for P4-T05), `utm json`, `status`, `assignee_id`, `follow_up_at`, `converted_booking_id null`, `converted_mechanic_id null`, `closed_reason`, timestamps (replaces the separate `area_interest` table from P4-T05 — use `type = 'area_interest'`) |
| `lead_notes` | `id`, `lead_id`, `author_id`, `body`, `created_at` |
| `marketing_subscribers` | `id`, `user_id null`, `phone null unique`, `email null`, `channels json array` (`whatsapp` / `sms` / `email`), `consent_at`, `source`, `unsubscribed_at`, `unsubscribed_by null` |
| `service_pincodes` | `pincode PK`, `city`, `is_active` — fast "Do we serve my area?" check on the marketing site before the map pin |
| Settings | Stored in the existing `app_settings (key, value json)`; the **registry in code** defines the schema, defaults and UI (§7.7). The announcement bar (AC-T22) is the `cms_settings` row `announcement` and the tracking IDs the site-settings group `tracking`. The theme (AC-T20) is one `cms_settings` row, key `theme` (preset, logo, app icon, festive accent; §7.9), like the other Website settings |

**Access rules** (enforced in `web/lib/data/*` and `web/lib/services/*`, ADR-030):
- `cms_*` published content: public pages read published rows only. Write needs `cms.edit`; publish needs `cms.publish`.
- `staff_members` / `role_permissions`: `staff.manage` writes. Each staff member can read their own row.
- All other admin tables: `hasPermission()` + city scope.

**Files:** `site-media` folder under `UPLOADS_DIR` on the hosting disk, outside `public/` and the deploy folder, served publicly by `/api/files/{id}` with long-lived cache headers (write: `cms.edit`, 03 §6).

## 9. Security notes
- Only server actions and route handlers that call `lib/services/*` change data. Staff invites and assisted flows create users through a service function (Better Auth server API); there is no all-powerful browser key.
- Every admin mutation writes `admin_audit_log` (who, what, before/after for settings, catalog and CMS).
- CMS Markdown is sanitised on render. Uploads are images only, re-encoded, size-capped.
- PII reveal is logged. CSV exports are permission-gated and logged. Staff sessions expire after 12 h of inactivity.
- Deactivating a staff member revokes their sessions immediately (their rows in the Better Auth session table are deleted).
- **Guarded by construction** (pattern from Kratavo `adminRoute()` + discovery test):
  - Every admin server action and route handler is wrapped in `adminAction(permission, handler)`. The wrapper re-reads the staff role and active status from the database, checks the permission and city scope, and returns a standard error shape.
  - A unit test **discovers every file under `app/[locale]/admin/**/actions.ts` and `app/api/admin/**`** and fails if any export isn't wrapped.
  - Server Actions keep Next.js's built-in origin check. Route handlers add a same-origin check on mutating methods.
- **Idempotent notifications:** each notification is keyed `(event_id, recipient_id, channel)` (unique) and claimed before sending, so retries never double-send (pattern from Kratavo `NotificationLog`).

## 10. Performance budget (admin)
- First-load JS ≤ 350 KB per admin route. Charts, map and Markdown editor are lazy-loaded.
- Tables always paginate on the server (25 rows default). Heavy reports use summary tables refreshed by cron (`/api/cron/<job>`, small batches under 120 s).
- The CMS editor's Markdown input is a plain textarea with toolbar + preview — no heavy WYSIWYG in v1.

## 11. Where the work is planned
- Already in phases: P2-T09 (shell, dashboard v1), P2-T10 (bookings), P2-T11 (services), P2-T14 (phone booking), P3-T05 (partners), P3-T14 (assisted onboarding), P4-T05 (areas), P4-T10 (settings v1), P5-T07 (live map), P7-T06 (payouts), P7-T08 (refunds), P8-T03 (complaints), P8-T04 (MFA), P8-T13 (warranty), P8-T14 (reports).
- New admin track: **`docs/tasks/admin-console.md`** (AC-T01 … AC-T24), each task scheduled alongside a phase.

## 12. Review of a reference project — Kratavo (2026-12-02)

The owner's other project, **Kratavo** (kratavo.com, code at `D:\Code\Kratavo`), was reviewed as a reference: a Next.js 15 + Prisma/MySQL D2C store with an admin console.

**Adopted from Kratavo (proven patterns):**

| Pattern | Kratavo source | GharCare section |
|---|---|---|
| Typed settings registry (key → zod → default → generated form) | `src/lib/settings-schema.ts`, `components/admin/settings-manager.tsx` | §7.7, ADR-023 |
| Tag-based revalidation helpers after every mutation | `src/lib/cache.ts` | §7.2, §7.7 |
| Live tokens + conditional blocks in policy text, safe mini-markup, live preview, owner-placeholder counter, reset to default, "legal reviewed" flag | `src/lib/policy-text.ts`, `components/admin/policy-editor.tsx` | §7.8 |
| Banner manager with mobile image, schedule window, accessible drag + keyboard reorder | `components/admin/banners-manager.tsx`, `sortable-list.tsx` | §7.6 hero slides, §7.10 |
| Integrations behind provider interfaces that hide when unconfigured; secrets in env, admin shows status | ADR-055 in Kratavo docs | §6.8 Integrations health |
| Truthfulness guards (derived announcement lines, no placeholder testimonials in production, "popular" only with real data) | `src/lib/announcements.ts`, testimonials fallback | §1 principle 6 |
| Export framework (CSV/XLSX/PDF, same filters as the list, row cap) | `services/exports.ts`, `components/admin/export-menu.tsx` | §6.7c |
| `adminRoute()` guard + test that discovers routes from disk | `src/lib/admin-route.ts`, `tests/admin-endpoints.test.ts` | §9 |
| Idempotent once-only notifications, domain audit trails | `NotificationLog`, `OrderStatusHistory` | §9, `booking_events` |
| Dashboard date ranges (today / 7d / 30d / financial year), "items still on placeholder images" counter | `services/dashboard.ts` | §4 |
| Public order tracking by number + phone | `/track-order` | FR-C-27 `/track` |
| Floating WhatsApp button with prefilled message; grievance officer + GSTIN in the footer | storefront layout | §7.6 |

**Added because Kratavo lacks them** (needed for "admin controls almost everything"):
- staff roles & city scope (Kratavo has a single ADMIN role)
- draft/publish/versioning
- home section ordering & visibility
- menu builder
- theme presets
- redirect manager
- media library
- popups with guardrails
- editable notification templates
- lead pipeline & subscribers screen
- general audit log
- i18n
- settings concurrency check
- maintenance mode
- privacy-request queue

**Different by choice:**
- GharCare also uses MySQL (ADR-030), but with Drizzle instead of Prisma, on Hostinger Business web hosting instead of a VPS (the company VPS can't be used — PARKING-LOT Q16).
- Live tracking uses HTTP polling, phone auth uses Better Auth, geo search uses bounding box + haversine. Supabase stays the upgrade path when the business grows.
