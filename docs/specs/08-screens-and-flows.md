# 08 — Screens & User Flows

Mobile-first (designed at 360×800, the most common Android size). The desktop layout uses the same components with wider containers. Visual rules are in `guides/03-ui-design-system.md`.

---

## 1. Screen inventory

### 1.1 Public / marketing (SSG, SEO)
| Route | Screen | Key elements |
|---|---|---|
| `/` | Home | Layout "trust & technician first" (2026-12-20), matched to the owner's Stitch mock: warm `bg-canvas` background, Mulish headings, Instrument Sans text. **Hero**, two columns from 1024 px, stacked below: green trust pill (the CMS eyebrow), headline + accent, text, **Book a service** (orange) and **How it works** (navy), then three facts from real data only — the lowest visit fee in the catalogue, `warranty_days` ("30 days · Repair warranty", left out at 0) and "₹0 · Hidden charges"; on the right the CMS hero photo (or the default technician photo, `public/images/hero-technician-720/1200.webp`) with a "Verified technicians only" card (ID checked · start code on arrival · price before repair) on top of it from 1024 px, under it below. No made-up counts (ratings, homes served, arrival times) and no named technician. Then trust badges as small green pills, **services as a rate card** on a full-width navy band (eyebrow, title, "visit fee shown before you book… nothing starts until you approve", white cards: name, visit fee in green mono, description, **Book {service}**; the whole card links to the service page; 1 / 2 / 3 columns), how it works (4 steps; 1 / 2 / 4 columns), cities served + PIN check, testimonials, FAQ preview, and the **partner / app cards** side by side (the app card is shown by default) (eyebrows "For technicians" / "Customer app"). Section order and texts still come from the CMS (09 §7.1). Site header on tablets (768–1023 px): the menu, without the logo tagline and without the header's **Book a service** (the hero has it), so nothing wraps or scrolls sideways |
| `/plans` | Care plans (P9-T08, 06 §18.2) | The active plans (name, service, summary, visits · months, price) and **Buy in the app** (sign-in → `/app/plans/buy/[planId]`); none active → "Care plans are coming soon"; in the sitemap only while a plan is active |
| `/services` | All services (P8-T17, the owner's Stitch mock "Services 2: Filterable Directory & Booking Summary") | Eyebrow "Home services · Bihar", h1 "What needs fixing?", a line on the visit fee and approving the quote. A city picker (the six cities; Begusarai first) and a search box (name and description, both languages). From 1024 px: the services in two columns on the left (icon, visit fee in green mono, name, description, **Book {service}**) and a sticky navy **booking summary** on the right (chosen service, visit fee, city, three promises, **Continue with {service}**); below 1024 px the cards are one column (two from 768 px) and the summary follows the list. Choosing a card (or its Book button) updates the summary and moves focus to it on phones. Continue goes to the booking wizard (`/app/book/{slug}`) in a live city, else to that city's page for the service (lead form). No results → "No service matches" + clear search. Works without JavaScript as a plain list (each card links to its service page) |
| `/services/[slug]` | Service page | What's included, common issues, inspection fee, FAQ, "Book now"; "Prefer to talk? Request a call back" (AC-T23 → leads); "{Service} in your city" links to the six city pages, SEO title / description / share image from Website → SEO (P8-T07) |
| `/[city]/[service]` | City landing (P8-T07; 6 cities × active services) | "{Service} in {City}", intro from the CMS (code default until published), areas covered, common issues and rate card, the service page's side card (fee, launching-soon note, call-back form), local cost question + the service's FAQs, links to other services in the city and the service in other cities; JSON-LD, canonical / hreflang, generated share image; unpublished pages are `noindex` (09 §7.3 "How P8-T07 + AC-T14 build it") |
| `/about`, `/contact`, `/privacy`, `/terms`, `/refund-policy`, `/partner-terms`, `/{custom-slug}` | Pages from the CMS (AC-T11, 09 §7.3): title, "Last updated" on legal pages, Markdown body; code defaults until first publish. Contact keeps its details, form and stores below the CMS intro | |
| `/become-a-partner` | Partner landing | Benefits, earnings example, "Register" CTA → login as mechanic. **AC-T23:** below it, "Not ready to register? Leave your number" — a partner enquiry form (→ leads, 09 §6.7b); linked from the footer |
| `/offline` | Offline fallback | Illustration, "Internet nahi hai", **Try again** (reloads the page that was asked for; on `/offline` itself it opens the home page). Once the connection is back it reloads by itself. Below it, what the customer app kept on this phone (P6-T08, ADR-031): **Active bookings** — service, status, booking code, date + slot, address, technician with Call (when the booking page showed the number) and the start code; then **Recent bookings** (service, date, status; up to 5); then "Saved on this phone {time}. It may have changed." Start codes with no saved booking are shown as before (P3-T11). Nothing when nothing is kept |
| `/delete-account` | Delete your account (P8-T02, guides/05 §5.1) | The web link for Play's Data safety form. What is erased and what is kept, and that it takes 30 days. Two buttons: **I use the GharCare app** → login → `/app/profile/delete`, **I'm a GharCare partner** → login → `/partner/delete-account`. Support phone |
| `/account-deleted` | Account deleted | Shown after deleting: signed out, erased in 30 days, "Sign in again before then to restore it", Home button. No login needed |
| `/track` | Track booking (no login) | Booking code + phone → status, slot, technician first name, ETA band (FR-C-27). **As built (P6-T11):**<br>• **Form:** Booking ID (filled from `?code=` in the status SMS link, 05 §3.1) + phone number (never in the URL: a Server Action). Linked from the footer (Help) and in the sitemap.<br>• **Answer card:** "Booking ID: GC…", status chip, visit day · slot, technician first name (or "Finding the best technician…"), and while on the way an ETA band ("arriving in about 15–20 min" / "under 5 min" / "more than an hour away", from the last point if it is under 5 min old). Below it: **Check again** and "Log in with this number for the start code and full details".<br>• **Errors:** a wrong pair gets one generic message ("We couldn't find a booking with this ID and phone number"); a malformed ID or phone points at the field; "Too many tries — wait 15 minutes".<br>• Never the address, start code, live map or the technician's number |
| `/contact` | Contact | Contact form (→ leads, AC-T23: name, mobile, email, city, "What is this about?" general / bulk & AMC, message, marketing opt-in; 09 §6.7b), call/WhatsApp buttons, support hours, grievance officer. **Our stores** (P3-T15): each active store's name, address, opening hours, phone and a "Directions" link (Google Maps, when the store has a location); the section is left out while there is no active store |
| *(global)* | Site chrome | Announcement bar, header menu, footer menus + business/grievance block, **floating WhatsApp button**, consent banner (only if tracking tags are set), popups — all admin-controlled (`09 §7.6`) |
| *(widget)* | "Do we serve my area?" | PIN code check (FR-A-12, P4-T05) in the home page's Cities section and on each service page (side card, above the call-back): 6 digits → **Check** (`GET /api/serviceability?pincode=`). Served → "Yes! We serve {city} ({PIN})." + **Book a service** (home: the services list; service page: Book this service) and "We confirm the exact spot when you pin your address". Not served → "Not in {PIN} yet." + **Notify me when you launch here** (the lead form: name, mobile, city, the marketing opt-in; the PIN goes with it). Works before login |

### 1.2 Auth
| Route | Screen |
|---|---|
| *all `/login` steps* | Split layout (P8-T16, owner's Stitch mock "Auth 2"): from 1024 px a navy trust panel on the left (logo, technician photo, "Trusted appliance care across Bihar, one OTP away.", three points: ID-checked local technicians · approve the price before work starts · the served cities from the city list; the support line from the footer settings) and the step on the warm canvas on the right. Below 1024 px: the step first, the trust panel under it without the photo. Top row of the step: **← Back to home** (to `/`), the colour-mode and language toggles. On a laptop (1366×768 screen, ≈ 630 px of browser) the first step fits without scrolling: the photo follows the window height, and windows up to 720 px tall (from 1024 px wide, the `short:` variant in globals.css) get tighter spacing and 48 px fields |
| `/login` | "Log in or sign up". Tabs **Mobile OTP** / **Email** (Email only when set up, ADR-038). Mobile: +91 fixed prefix, numeric keypad, "New to GharCare? Your account is created automatically after OTP." → **Send OTP** (SMS); under it **Continue with Google** and **WhatsApp OTP** (each only when set up). Email: address → **Send code**. Footer: "Are you a technician? Open GharCare Partner login" (→ `/login?next=/partner`), "We use your number only for login and booking updates." |
| `/login/verify` | 6-box OTP input, says where the code went (SMS / WhatsApp to the number, or the e-mail address); auto-read via WebOTP on Android Chrome for SMS; resend timer 30 s (same channel); change number / change e-mail |
| `/login/phone` | After an e-mail or Google sign-in without a number (ADR-038): "Add your mobile number" — technicians call you on it; +91 number → **Send OTP** (SMS) / **WhatsApp OTP** → `/login/verify` → the account of that number, with the e-mail / Google attached. **Use another account** signs out |
| `/login/role` | First time only: two big cards — "Mujhe service chahiye" / "Main technician hoon" |
| `/login/profile` | Name (+ consent checkbox with privacy notice link, hi/en), then the unticked message choices (P8-T01, guides/05 §5.2): customers **Offers and tips** and **Updates on WhatsApp**, partners **Updates on WhatsApp** |
| `/login/two-factor` | Staff only (P8-T04, guides/05 §4.1): after the phone OTP, "Enter the 6-digit code from your authenticator app"; **Use a backup code** instead; wrong code / too many tries (start again) / locked for 15 min / expired (start again) |
| `/login/two-factor/setup` | Staff without two-step sign-in yet: why, **Set up** → the key (grouped, copy) and "Open in authenticator app" link, 10 backup codes (copy, "I have saved these"), the 6-digit code → done. An enrolled account whose session didn't pass the step: "Sign out and sign in again" |
| `/login/restore` | A deleted account signing in again within 30 days (P8-T02): "Your account is set to be erased on {date}", **Restore my account**, **Sign out** |

### 1.3 Customer app (`/app`) — bottom nav: **Home · Bookings · Alerts · Profile**
| Route | Screen | Key elements |
|---|---|---|
| `/app` | Home | (Redesigned 2026-12-25 from the owner's Stitch mock "Customer App Home".) A greeting card — "Namaste, {name}!", the address chip (tap to change), a line on how booking works (from 640 px) and a **search box** that filters the service cards as you type (names, descriptions, common issues, both languages; "No service matches “…”") — and beside it from 1024 px the **In season** card (the first featured service: label, icon, "From ₹X", **Book {service}**; other featured services as rows). **What needs fixing?** with the number of services: on phones compact rows (icon, name, "From ₹X", one line, chevron), from 640 px cards with a green price chip, two lines and an orange **Book {service}** button, three across from 1024 px. Active booking card (if any) under the greeting; under it a **"How was your visit?"** card (P6-T07) for the latest visit completed in the last 7 days and not rated yet — the technician and service, **Rate now**, and **Not now** (hides it for that booking on this phone) — then the **"Turn on notifications"** card (P6-T02, also on the booking detail while the booking is open): asks for permission only after the tap; hidden when on, blocked or unsupported, and for 7 days after "Not now"; on an iPhone outside the Home Screen app it shows the Add-to-Home-Screen hint, in an app's built-in browser "Open in Chrome" |
| `/app/book/[service]` | Book — Step 1: Problem | Service header + fee, issue quick-pick chips, note, add photos |
| `/app/book/[service]/address` | Step 2: Address | Saved addresses (radio), "+ Add new" → address form with map pin. P4-T04: an address without a pin (saved before maps) shows "Exact location not set" and **Set exact location on map** (→ its edit screen, then back here); Continue with it selected says "Set the exact location of this address on the map first." An address saved without a pin because the map wasn't available shows "No exact location — we'll call you to confirm it." and can be booked (flag `location_unconfirmed`). P4-T05: an address outside our areas (its pin outside every active circle; without a pin, its city not live) shows "We don't serve this location yet" and **Notify me when you launch here** (→ "Thanks — we'll tell you when we start there."); Continue with it selected says "We don't serve this area yet. We are expanding soon." |
| `/app/book/[service]/slot` | Step 3: Slot & review | Date pills (next 7 days), slot cards, summary, fee note (P7-T08: "Your unpaid ₹X late-cancel fee from an earlier booking will be added to this booking's bill" when one will be carried, 06 §7), **Confirm booking** P9-T01 (06 §17): under the summary, **Have a coupon or referral code?** (collapsed) → code box + **Apply** → "₹X off" (the visit fee line shows the discount and the new total) or the coupon error; **Remove**. Confirm sends the code P9-T09 (06 §18.3): with a usable plan for the service at the chosen address, **Use my plan — no visit fee** (on by default; plan name, visits left, valid till): fee ₹0 · covered by your plan, the coupon box hidden, days after the plan's end left out. |
| `/app/bookings` | My bookings | Tabs: Active / Past. Cards with status chip |
| `/app/bookings/[id]` | Booking detail | Status timeline, mechanic card, **Start OTP** (big digits), live map (when on the way, refreshed every ~10 s), **live tracking card** (P5-T06, 07 §4) under the header while `on_the_way`: "~12 min · 3.4 km" (or "Your technician is on the way" without a home pin), "Your technician is nearby" within 100 m, "Last updated 2 min ago" / "Location not available right now" / "Waiting for your technician's location…" with **Call technician**; while `arrived`: "Your technician has arrived — share code 4821". Inside the card, with a home pin and while on the way, the **live map** (P5-T06): home pin, the technician's bike gliding between points with a heading arrow, the route line, fitted once and then only when the bike leaves the view; it loads only on this screen and drops out (text only) when the map can't load. **Address map** (P4-T09, 05 §4 mitigation 6): when the address has a pin and the booking isn't finished (completed / cancelled), a small static map of the pin (2:1, from our `/api/maps/static`, light or dark with the colour mode) under the address in the summary, so a wrong pin is noticed before the visit. No pin, or maps not configured → only the written address; the image fails → "The map couldn't load. The address above is still correct." Estimate card (approve/reject), payment summary, help, cancel/reschedule. Status refreshes by push + polling while open. **Technician card** (P3-T11): before anyone is assigned, "Finding the best technician…"; then photo (or initial), name, rating (or "New"), jobs done, skills, and a green **Call** button (`tel:`) — only from `assigned` until 24 h after `completed`, never for a cancelled booking (NFR-S-05); outside that window the card says the number is hidden. **Start code** (P3-T11): from `assigned` until the job starts, a navy-bordered block with the 4 digits in big boxes and "Share this code with the technician when they arrive. Never share it on the phone." **Estimate card** (P3-T09): the lines (name in the viewer's language for rate-card items, Part/Labour, price, an "Above usual range" tag), the technician's note, repair total + inspection fee = **total to pay** ("includes the ₹X inspection fee"). While `estimate_sent`: **Approve** (green) / **Reject** (outline → sheet with an optional reason and "you pay only the ₹X inspection fee"). After the answer the card stays as a record (Approved / Rejected). A superseded estimate is never shown. **Payment** (P3-T10): while money is due (`in_repair`, or `completed` + unpaid) a "To pay ₹X — pay the technician by cash or UPI when the work is done" note. **Pay online** (P7-T02, 05 §6.2): while `completed` + unpaid and online payments are on, a **Pay ₹X online** button (orange, "UPI, card or net banking — secured by Razorpay. Or pay your technician by cash or UPI.") opens Razorpay Checkout (loaded on the tap); success → "Payment successful" and the receipt; closed → nothing; failed → "Payment didn't go through…". Once paid, a **receipt** card: "Payment received", amount, Cash / UPI (to GharCare or to the technician) / Online, date and time (IST), booking ID, and the breakdown (inspection fee, repair, late-cancel fee if any). **Invoice** (P7-T07, FR-C-20): under the receipt, the invoice number, **Download invoice (PDF)** (the page's language; opens the PDF) and, where the phone can share files, **Share** (the system share sheet with the PDF, e.g. to WhatsApp). **Refunds** (P7-T08): the receipt stays after a refund, with "Refunded ₹X" and "Refund of ₹X on its way (5–7 working days)" for one still pending. **Cancelled with a late-cancel fee** (P7-T08, 06 §7): "Late-cancel fee ₹X" with **Pay ₹X online** (setting off, payments on), or "will be added to your next booking" (setting on), or "Added to booking GC…" (a link) once carried; paid → the receipt and invoice. **Rating** (P6-T07): once `completed`, a card under the header — **Rate your technician** (→ the rate page) while it can still be rated (06 §14), or the stars they gave; nothing after 30 days without a rating. `?rated=1` shows "Thank you" after rating. **Complaint** (P8-T03, 06 §15): within 7 days of completion a **Report a problem** link; once sent a card with the category, status, what they wrote, photos, the steps (Received · We're working on it · Resolved) and the resolution note; `?reported=1` shows "We've got your complaint" P9-T09 (06 §18.3): a plan visit's fee row "Visit fee ₹0 · covered by your plan GCP-…" (link to the plan), estimate card / reject sheet in plan wording, the cancel sheet says the plan visit is given back, reschedule days end at the plan's last day. **Chat** (P9-T11, 06 §19): *Chat with {name}* in the technician card (unread badge) while the chat can be read — a sheet on phones, a panel at the right edge from sm; `?chat=1` opens it. Photos (P9-T12, 06 §19.4): a camera button next to the box, the picked photo above it with ×, thumbnails in the bubbles that open full size on the page. **Report** (P9-T13, 06 §19.5): a small flag beside each message of the technician → a sheet with four reasons → "Reported" in the bubble; a message staff hid reads "Message removed by GharCare". |
| `/app/bookings/[id]` (scrap) | Scrap pickup detail | (P8-T18, 06 §16) Same page; for a scrap pickup: "Free pickup" instead of the fee, no payment or invoice cards, no re-visit. **Scrap offer card** while `estimate_sent`: each line (name, 12.5 kg × ₹14/kg, amount), the partner's note, **You get ₹X**; **Accept & get paid** (green) / **Decline** (sheet with an optional reason: "Nothing is paid; the partner leaves the scrap"). `in_repair`: "Accepted — your partner pays you ₹X now". `completed` with a paid offer: **Pickup slip** — the lines, total paid, Cash / UPI, date and time, booking ID |
| `/app/bookings/[id]/report` | Report a problem | (P8-T03, 06 §15) Category (5 radios), what happened (10–1000), up to 3 photos, **Send**. Not allowed / too late / already sent: why, and a link back |
| `/app/bookings/[id]/review` | Rate | (P6-T07, 06 §14) The technician's name and the service. **Five stars** (48 px targets, a radio group: arrows move, each says "4 of 5 stars · Good"), the word for the choice (Very bad · Bad · Okay · Good · Excellent). **Tags** after a choice — 4–5★ "What went well?" (Punctual, Polite, Skilled, Clean work, Fair price), 1–3★ "What went wrong?" (Late, Rude, Poor work, Left a mess, Too expensive); moving between the two sets clears the tags. Optional **comment** (≤ 500, counter). **Submit rating** → the booking with "Thank you". Already rated: the rating they gave (and, if staff hid it, that it doesn't count); not completed or past 30 days: why, and a link back |
| `/app/addresses` | Addresses | List, edit, delete, set default. A card without a pin says "Exact location not set — tap Edit to place the pin." (P4-T04) |
| `/app/addresses/new` | Address form | **Location picker** first (P4-T03, 05 §4 "Location picker": Use my current location, search, map with a centre pin, what's at the pin fills an empty Area / PIN), then the fields. The pin is required (P4-T04): saving without one says "Set your exact location: use your location, search, or move the map." and outlines the picker in red until a pin is set — unless the map couldn't be shown, then the address saves without a pin as `location_unconfirmed` (05 §4 mitigation 8). The edit screen (`/app/addresses/[id]/edit`, also with `?next=`) opens the picker on the saved pin |
| `/app/notifications` | Alerts | (P6-T04, FR-A-08) The newest 50 notifications, grouped by day in India time (**Today** · **Yesterday** · "Thu, 4 Dec"), newest first: title, text and time, in the page's language. Unread ones have a tinted background and a dot. A tap marks it read and opens its page (06 §13: the booking, else Home). **Mark all read** while any is unread (all of them, not just the 50 shown). Empty state: a bell, "No notifications yet" and what will show up here. The **Alerts** tab shows the unread count (1–9, then "9+"; nothing at 0): fetched when the app opens, every 60 s while it is visible, at once when it comes back into view, and updated straight after marking read (03 §5) |
| `/app/profile` | Profile | (Redesigned 2026-12-25.) A header card: the photo with a camera badge (tap → pick → **Save photo** / Cancel), name, phone, "Member since <month year>", and **Edit name** (a disclosure with the name field and "This is your login number…"). Then **Your account** rows with an icon and a line under the label: **Saved addresses** ("2 saved" / "Add your home for faster booking"), **My plans** (while plans are on sale or they have one), **Refer a friend** (while referrals are on). **Language** (a two-way switch), **Notifications** (P6-T02: a switch for this phone — off deletes the subscription — and "Send a test notification" while on; or why it isn't possible here: blocked, unsupported browser, iPhone outside the Home Screen app, an app's built-in browser), **Messages from GharCare** (P8-T01, guides/05 §5.2: Offers and tips, Updates on WhatsApp, Save — in one card), **Help & legal** (Help & support opens the help sheet, Contact us → `/contact`, Privacy Policy, Terms of Service), sign out (also removes this phone's subscription), delete account. The partner profile uses the same layout and Notifications section |
| `/app/profile/delete` | Delete my account | (P8-T02, guides/05 §5.1) What happens (signed out everywhere, erased after 30 days, bookings and payments kept without the name, sign in again to restore), an "I understand" tick and a red **Delete my account** button. With an active booking: the reason and a link to it, no button |
| `/app/plans` | Care plans | (P9-T08, 06 §18.2; Home card while a plan is active, Profile → **My plans**) **My plans** (name, address, visits left, valid till, Active / Ended / Payment not finished (for 24 h) / Refund due) then **Plans you can buy** (name, summary, visits · months, price, **Buy**) |
| `/app/plans/buy/[planId]` | Buy a plan | The plan, **Which home is it for?** (the customer's addresses; none → Add an address), **Pay ₹X** (Razorpay Checkout) → the receipt |
| `/app/plans/[id]` | Plan receipt | Receipt `GCP-…`, plan, service, address, visits left, valid from–until, amount, paid by, paid on (dates with the year); `?bought=1` shows "Your plan is active"; Refund due explains the money comes back P9-T09: **Book a visit** while the plan is usable. P9-T10: an ended plan shows **Buy again** while it is on sale (06 §18.4). |
| `/app/refer` | Refer a friend | (P9-T02, 06 §17.2; link in Profile, only while `referral_enabled`) Your code (big, **Copy**), **Share on WhatsApp**, how it works (friend gets ₹X off their first booking, you get ₹Y off once it's paid), **Your rewards** (code, ₹ off, valid till, used / expired) |

### 1.4 Partner app (`/partner`) — bottom nav: **Home · Jobs · Alerts · Earnings · Profile**

In-house technicians (ADR-028, P3-T15) use the same app without the money screens: their nav is **Home · Jobs · Alerts · Profile**, `/partner/earnings` sends them to Home, and the collect sheet has no "UPI to my account" (they collect cash or UPI to GharCare).

Routing by application status (P3-T04): `draft` → `/partner/onboarding` · `pending_review` / `rejected` / `suspended` → `/partner/status` · `approved` → `/partner`. Home, Jobs, Earnings and Profile open only for `approved`; the wizard only for `draft` / `rejected`; the status screen only for the three middle states. Before any of these, a mechanic who hasn't picked a language yet (`profiles.locale_chosen_at` empty) goes to `/partner/language` (P3-T12).

The installed "GharCare Partner" app opens `/partner`, which goes to the saved language (ADR-011). Both partner layouts show the partner install prompt ("Install GharCare Partner", partner icon). The language picker doesn't.
| Route | Screen | Key elements |
|---|---|---|
| `/partner/language` | First-launch language picker | (FR-M-17, P3-T12) Full screen, no top bar or bottom nav. Logo, "भाषा चुनें / Choose language" (both languages, whatever the URL), two big buttons **हिंदी** and **English**, and "बाद में प्रोफ़ाइल में बदल सकते हैं · You can change this later in Profile". A tap saves the language on the profile (`locale_chosen_at`) and in the cookie, then opens `/{language}/partner`. Plain form post. Asked once: after a choice it sends you to the partner home |
| `/partner/onboarding` | Registration wizard | 1 Personal → 2 Skills & area → 3 Documents → 4 Payout → Submit. One page per step (`/partner/onboarding/personal`, `…/skills`, `…/documents`, `…/payout`) and a final `…/review` (check everything, edit links, submit), no bottom nav, sticky "Save & continue". Each step saves the draft; `/partner/onboarding` opens the first step with something missing (else payout if none is saved, else review). Payout is optional ("Skip for now"). Only reachable while the application is `draft` or `rejected` |
| `/partner/status` | Application status | No bottom nav. **Pending:** what happens next, the usual time (`partner_review_days`), call/WhatsApp support. **Rejected:** the reason, the documents to take again, **Edit & resubmit** (→ wizard). **Suspended:** no new jobs, contact support. Sign out on every state. Refreshes when the app comes back to the foreground |
| `/partner/delete-account` | Delete my account | (P8-T02) The customer screen for partners, open in every application state (no bottom nav); linked from Profile, the status screen and the registration wizard's review step. Also blocked while the ledger balance isn't 0 ("Settle your balance with GharCare first", support link) |
| `/partner` | Home | Big **Online/Offline** switch (optimistic, persists; P3-T06), today's summary — jobs today (not cancelled), done today, and **collected today** (total due of the jobs they completed today, IST; = cash collected, since `completeJob` takes exactly the total due) — and the next job card (a job already in progress first, else the earliest assigned job by date and slot). Incoming offers: see "Partner — Offer" (P4-T08). While online, every partner screen sends the last-known location every 60 s (P4-T06, 07 §3); if location is off or blocked, a note under the top bar says job offers need it and that they will be set offline after 20 min without it. Under the switch, the **"Don't miss new jobs"** notifications card (P6-T02; same rules as the customer's) |
| `/partner/offer/[id]` | Offer (full-screen modal) | Service, area, distance, slot, fee, countdown ring, **Accept** / Reject |
| `/partner/jobs` | Jobs | Tabs with counts (P3-T06): **Today** — jobs scheduled today (any status, cancelled ones marked) plus unfinished jobs from earlier days; **Upcoming** — unfinished jobs after today, by date and slot; **Completed** — newest first (latest 50). Each card: service, day + slot, area, status, and the amount once completed. The card opens the job detail once it exists (P3-T08) |
| `/partner/jobs/[id]` | Job detail | (P3-T08) Header: service, day + slot, booking ID, status. Customer name + **Call** — the number is shown only from `assigned` until 24 h after `completed` (NFR-S-05). Address + landmark + a static map of the pin (P4-T09, the same preview as the customer's; only with a pin and maps configured) + **Navigate** (Google Maps directions by two-wheeler to the pin's **coordinates**, or to the written address when there is no pin — 05 §4; the in-app map comes with tracking, Phase 5). 7 days after the job was completed or cancelled only the area, city and PIN remain, with "The street address is hidden 7 days after a job ends." and no Navigate (Q19). Problem tags + note, photos, inspection fee / total due, job progress timeline. A sticky bottom bar holds the **one action the status allows**: `assigned` → **Start journey** (from 2 h before the slot — before that it's disabled with the opening time; checks location permission first, denied → how-to sheet); `on_the_way` → **I've arrived** (reads the GPS; > 300 m from the pin → a confirm sheet first); `arrived` → **Enter start code** (sheet: 4 boxes, tries left; locked → Call support); `inspecting` → **Send estimate** (opens the builder); `estimate_sent` → the sent estimate card + "waiting for the customer" + **Revise estimate** (confirm sheet: takes the estimate back, then opens the builder); `in_repair` → the approved estimate card + **Complete job**; `completed` and unpaid (the customer rejected the estimate, or pays online) → **Record payment**. Both open the **collect sheet** (P3-T10): the amount to collect (big), then how the customer paid — **Cash**, **UPI to GharCare** (only when `company_upi_id` is set; shows that UPI ID and the amount, for the customer to pay into, e.g. from the company's printed QR card) or **UPI to you** (shows the partner's own UPI ID from their profile, if any) — and **Received ₹X** to confirm. While online payments are on, **Complete job** also offers **Customer pays online** (P7-T02: "The customer pays ₹X in the GharCare app. You'll be told when it's paid. Don't take cash too.", button **Complete — customer pays online**). A completed, unpaid job then says "Waiting for ₹X — the customer can pay online in their app, or collect cash / UPI" (with online off: "Collect ₹X from the customer"). Other states show a status line and no button. **Live location** (P5-T03, 07 §3) while `on_the_way` / `arrived`: a card under the header says what is happening — "Finding your location…", "Sharing your live location with the customer" (green dot), "Couldn't send your location — trying again", no internet, or location off / not supported — with "Keep this screen open while travelling". The screen is kept awake (Wake Lock, taken again on return). Sharing stops when the start code is accepted, the job is cancelled or taken away, or they leave this screen. **Route** (P5-T04, 07 §5) while `on_the_way` with a pin: under the Live location card — the in-app map (route line, home pin, own position, **Show me**), "2.3 km left", the next turn ("In 200 m: Turn right"), and **Open in Google Maps** as a secondary button behind the note "Live tracking pauses while Google Maps is open." (then the address section shows no Navigate). Polls the status (~10 s) and refreshes when it changes. Job cards in the lists open this screen P9-T09 (06 §18.3): a plan visit shows a banner "Plan visit · no visit fee to collect · GharCare pays you ₹X"; while `inspecting` **Finish visit — nothing to repair** opens the collect sheet for what is due (usually ₹0). **Chat with customer** next to Call (P9-T11, 06 §19; unread badge, `?chat=1` opens it; photos and Report as on the customer's side, P9-T12, P9-T13). |
| `/partner/jobs/[id]/weigh` | Weigh & pay (scrap) | (P8-T18, 06 §16) Only for a scrap pickup while `inspecting` (otherwise back to the job; the job's `inspecting` button is **Weigh scrap** instead of Send estimate). Every buying rate of the service as a row: name, "₹14 / kg" (or "/ piece"), a quantity box (kg with up to 3 decimals, or whole pieces), the line amount. Live **Customer gets ₹X**. Optional note (≤ 500). **Send to customer** → back to the job. After **Revise** the rows are filled from the previous offer. On the job: `estimate_sent` → the offer card + "Waiting for the customer to accept" + Revise; `in_repair` → **Pay the customer ₹X** sheet (Cash / UPI, confirm "Paid ₹X"); `completed` → the offer marked Paid. No inspection fee or total due on a scrap job |
| `/partner/jobs/[id]/estimate` | Estimate builder | (P3-T09) Only while `inspecting` (otherwise back to the job). **Quick picks** from the service's rate card: name, Part/Labour, usual range; a tap adds the line with an empty price. **Custom item**: name + Part/Labour. Prices in whole rupees, ₹0–50,000 a line, 1–20 lines. A price above the usual max shows an amber warning (the customer sees "Above usual range"; support may check it). Live repair total and the total with the inspection fee. Optional note to the customer (≤ 500). **Send** → back to the job. After **Revise**, the builder opens with the previous estimate's lines filled in |
| `/partner/notifications` | Alerts | (P6-T04) The same as the customer's `/app/notifications`, with the partner's own notifications. A tap opens the job, the Jobs list when the job was taken away from them, or Home (offers, "set offline"). The Alerts tab has the same unread badge |
| `/partner/earnings` | Earnings (P7-T05) | Partners only; numbers from `mechanic_ledger` (03), server-rendered, no client JS. See §1.4.1 |
| `/partner/profile` | Profile | The customer profile's layout (header card, Language, Notifications, Messages, Help & legal with the contact page and Partner terms). **Your account** holds ratings & reviews (P6-T07: a **Ratings & reviews** row with the average and count → `/partner/profile/reviews`) and **Working hours** (P9-T03: a row with "Every day, all slots" or how many slots are off → `/partner/profile/schedule`). **Messages from GharCare** has Updates on WhatsApp only (P8-T01). Skills, area, documents and payout are set in registration |
| `/partner/profile/schedule` | Working hours | (P9-T03, 06 §3.1, FR-M-16) One card per day (Monday → Sunday) with a toggle button per enabled slot (on = "I work then"; all on at first), **Save**, and the note "New jobs are offered only in the slots you work. Jobs you already have stay." Turning every slot off is refused ("Keep at least one slot on. To stop work for a while, go Offline.") |
| `/partner/profile/reviews` | My reviews | (P6-T07, FR-M-15) The average and count (or "No ratings yet"), how many of each star (5 → 1), and the latest 50 visible reviews: stars, tags, comment, service and day. Never the customer's name or number; hidden reviews are left out (06 §14) |

#### 1.4.1 Earnings (`/partner/earnings`, P7-T05, FR-M-14)
Everything comes from the partner's `mechanic_ledger` (03 §`mechanic_ledger`); a job counts from the moment its money was received (cash / UPI at completion, online at capture). Days, weeks (Monday–Sunday) and months are India time.

1. **Balance card:** "GharCare owes you ₹X" (balance > 0, green), "You owe GharCare ₹Y" (< 0, amber: "Commission on the cash and UPI you collected"), or "All settled" (0). Under a non-zero balance: why, and "Settled in the next payout."
2. **Not paid yet** (only when there are any): "Jobs waiting for payment: N (₹X). They count once the customer pays." (this partner's completed, unpaid bookings).
3. **Period tabs** Today · This week · This month — links (`?period=today|week|month`, default today), so they work without JavaScript. Under them the period's **summary**: jobs, amount collected, commission (−), **your share** (amount − commission), and who holds the money ("You collected ₹A · GharCare collected ₹B").
4. **Last 7 days:** a bar per day (your share), drawn with plain HTML/CSS widths — no chart library (JS budget). Days with nothing show an empty bar.
5. **Jobs in the period**, newest first (up to 100): service + booking code, paid time, amount + how it was paid (Cash · UPI to you · UPI to GharCare · Online), commission, your share. A row opens the job. Empty: "No paid jobs in this period."
6. **Payouts & adjustments** (latest 20; P7-T06 writes them): date, "Paid to you" (−) / "Paid by you" (+) / "Adjustment", amount and the staff note. Empty: "No payouts yet."

### 1.5 Admin (`/admin`) — sidebar on desktop, drawer on mobile

> The **complete admin information architecture, dashboard wireframes, staff roles and website CMS screens** are in `09-module-admin-console.md`. The table below lists only the core operational screens.

Also added on 2026-12-02:
- `/admin` — dashboard; **SMS sent** per month with the estimated cost (P6-T10); at the bottom, **Alerts on this device** (P6-T03): the Notifications switch, for pushes when a booking needs staff or a start code gets locked (09 §4)
- `/admin/bookings/new` — phone/WhatsApp booking (FR-D-13); P9-T09: **Use plan: no visit fee (N visits left)** when the picked saved address and service have a usable plan (06 §18.3)
- `/admin/partners/new` — assisted partner onboarding, mobile-friendly (FR-D-14, P3-T14)
- `/admin/partners/in-house/new` and `/admin/stores` — in-house technicians and stores (ADR-028, P3-T15)
- `/admin/dispatch` — dispatch queue (AC-T04): Unassigned / Offers in progress / At risk, "Offer to…" the 5 nearest eligible technicians (Assign or Offer), refresh every 10 s, optional sound (09 §6.1)
- `/admin/customers` — customers (CRM-lite)
- `/admin/website/*` — CMS: `/admin/website` → `home` (home page editor), `settings` (site settings), `pages` (pages list → `pages/{slug}` editor, AC-T11), `media` (media library); Draft Mode preview via `/api/cms/preview?path=…`
- `/admin/reports/*` — insights
- `/admin/staff` — staff & roles
- Menus by staff role (AC-T01, 09 §2): the sidebar lists only what the role can open (a content editor sees Dashboard, Website and Communication). A page the role can't open sends them back to the dashboard with "You don't have access to that page". An admin without an active staff row sees "No access".

Customer- and partner-side additions:
- Rate card on service pages and booking step 1 (FR-C-23)
- Featured seasonal strip on home (FR-C-24)
- "Request free re-visit" on completed bookings (FR-C-25): a card on the repaired booking while eligible → `/app/bookings/[id]/revisit` (note, day + slot, optional photos); the re-visit booking says "Free warranty re-visit of GC…" and "Waiting for approval" until staff decide (06 §12)
- Partner first-launch language picker (FR-M-17)
| Route | Screen |
|---|---|
| `/admin` | Dashboard: KPI tiles (today's bookings, unassigned, in progress, completed, revenue), alerts list, recent activity. **Needs attention** (P4-T10): pending bookings created more than 10 min ago or that dispatch gave up on, oldest first. Each links to the booking and says why — "Nobody accepted — assign by hand" (dispatch gave up), "No map pin — assign by hand", "Offering to a technician (attempt n of max)" or "No technician free nearby yet (attempt n of max)". **Reported chat messages** (P9-T13): their number and bookings, each opening the booking at its Chat card. The page refreshes itself every 15 s while visible (03 §5 `admin:ops`) |
| `/admin/bookings` | Table with filters, search, status chips, quick assign |
| `/admin/bookings/[id]` | Detail: timeline (with "SMS sent"), parties, estimate, payments (with the invoice number and **Invoice PDF** English / हिंदी links for `payment.view`, P7-T07; P7-T08: a **Payments** card for `payment.view` — each payment's method, state, amount, paid to, when, Razorpay id, its refunds (amount, state, reason, by, when) — and for `payment.refund` a **Refund** form on an online payment: amount (₹, starts at what can still be refunded) + reason → confirm; a cancelled booking's unpaid fee has **Waive fee** with a reason), actions (assign, cancel, note, force-start), **SMS to the customer** (P6-T10: pick a message that fits the status → Send SMS again; or "SMS isn't set up") P9-T09: a **Plan visit** badge (link to the customer's Plans tab), the plan line in the amounts, the plan on `created` and "visit given back" on `cancelled` in the timeline; the cancel dialog says whether the plan visit is given back. **Chat** card (P9-T13, 06 §19.5), only when there are messages: how many, how many reported, **Read the chat** (recorded in the audit log), then the list with Hide / Show again / Mark checked for `chat.moderate`. |
| `/admin/partners` | Tabs with counts: Applications (`pending_review`, oldest `submitted_at` first) / Approved / Rejected / Suspended. Search by name or mobile (last 4+ digits); 25 rows a page. Columns: partner (masked mobile), city, skills, rating, jobs done, and per tab: waiting time / online now / rejected on / suspended on (P3-T05). Draft registrations are not listed. A type filter All / Partners / In-house (`?type=partner|in_house`, kept across tabs and search) and an "In-house" chip on in-house rows; header buttons "Onboard partner" and "Add in-house technician" (P3-T15) |
| `/admin/partners/new` | Assisted onboarding on a phone (P3-T14): mobile number, name, "I explained the privacy notice and they agreed" → Start. A number with a submitted or approved application opens that partner's page instead |
| `/admin/partners/new/[id]/…` | The partner wizard's four steps and review (the same components), saved for the mechanic, under a banner "Registering <name> · <mobile> for them". The photo step uses the back camera. Submit → the partner page with "Application submitted": approve now, and what to tell the mechanic (log in with this number in the partner app) |
| `/admin/partners/in-house/new` | Add in-house technician (P3-T15, ADR-028): mobile number, full name, store (active stores), skills (chips), "I explained the privacy notice and they agreed". **Add technician** → their partner page, approved, with what to tell them (log in to the GharCare Partner app with this number). No documents, no payout details. With no active store yet, the page links to "Add store" instead |
| `/admin/stores` | Stores (P3-T15): name, city, phone, opening hours, in-house technicians, Active/Inactive; "Add store" |
| `/admin/stores/new`, `/admin/stores/[id]` | Store form: name, city (service-area cities), address, phone, opens / closes, closed days, location (latitude/longitude typed in until the Phase 4 map pin), active. The edit page lists the store's in-house technicians |
| `/admin/partners/[id]` | In-house technicians show "In-house · <store>" and no payout row (P3-T15). Profile (experience, city, radius, languages, bio, payout on file), skills, documents with status (viewer: zoom, rotate, next/previous, served by `/api/files/{id}`, `private, no-store`), actions by status — approve / reject (reason 5–500 chars + which documents to take again) / suspend (reason) / reinstate — latest 10 jobs, rating & jobs done, **Working hours** (P9-T03: "Every day, all slots", or the slots off per day), the latest 20 reviews (P6-T07: stars, tags, comment, customer, booking ID → the booking, day; hidden ones marked) with **Hide** (sheet with an optional reason) / **Show** — the rating changes at once (06 §14), and the audit history of this partner (P3-T05). Approved and suspended technicians also show **Performance (last 30 days)** next to the city average, a **Quality actions** card (Give a warning / Pause from new offers 4 h–7 days / End pause now; `partner.suspend`) and the **Quality history** (AC-T06) |
| `/admin/quality` | Quality list (AC-T06, `partner.view`): approved technicians in the staff member's cities with acceptance, response time, drop rate, on-time arrival, rating, re-visits, estimates above the rate card and jobs done over 30 days; values past the Settings → Quality thresholds in red; a city-average row; columns sort by URL (first click worst first); city filter and "Only below thresholds" (`?flagged=1`, the dashboard's Needs attention link) |
| `/admin/communication` | Communication (AC-T08), tabs by permission. **Notifications** (`comms.templates`): every notification type by audience (customers / technicians / staff) with its title now and "Default" or "Edited · vN", each with **Edit** |
| `/admin/communication/templates/[type]` | Template editor (AC-T08, `comms.templates`): English and Hindi title (≤ 80) and message (≤ 240), variable chips that go in at the cursor, a live preview of both languages with sample values, a note, **Send test to me** (sent / no phone / push off), **Save and use from now**; the versions list (who, when, note) with **Restore** and **Back to default**. Broadcast types aren't listed |
| `/admin/communication/sms` | SMS (AC-T08, `comms.templates`, read-only): each DLT template, its variables and the English / Hindi MSG91 template IDs set on this server (or "Not set"); a notice when the MSG91 key is missing |
| `/admin/communication/broadcasts` | Broadcasts (AC-T08, `comms.broadcast`; scoped staff see their cities' only): title, message, audience, time, by, status (Scheduled / Sent / Cancelled), "Reached: N" once sent, **Cancel** (with a confirm) while scheduled; **New broadcast** |
| `/admin/communication/broadcasts/new` | New broadcast (AC-T08): partners or customers, cities (none = all; scoped staff must pick theirs), skills for partners, English and Hindi title (≤ 60) and message (≤ 200), an optional link on our site, **Send now** or **Schedule** (India date and time, ≤ 30 days), "Reaches about N" as the audience changes, a preview; at most 2 per audience per day |
| `/admin/live-map` | Online mechanics + active bookings (Phase 5), polled every 30 s. **As built (P5-T07, 07 §8):** city + status filters; the map (bookings = dots coloured waiting / assigned / travelling / working, technicians = rings, online / on a job) beside a list that works without the map; selecting a booking opens a panel (code → booking page, status, service, slot, technician) and, while on the way / arrived, its live bike (~10 s). Polling pauses in a hidden tab |
| `/admin/reports/funnel` | Funnel report (P8-T14, 09 §6.7, `reports.view`): filters (dates, city, service, entry source, language); visitor-days per stage with share, conversion and drop-off; by service / source / language; "Updated" time of the summary table. `/admin/reports` redirects here |
| `/admin/reports/ops` | Operations report (P8-T14, `reports.view` + `booking.view`, city-scoped): filters (dates, city, service, booking source); bookings by status / source / city / service and per day, average assignment time, on-time %, cancellation reasons, SMS by status / template, maps failures per city and week (ADR-006 trigger 1 in red) |
| `/admin/revisits` | Warranty re-visits (P8-T13, 06 §12, `booking.view`): re-visits in the staff member's cities — Waiting (flag `warranty_review`, the default, oldest first) / Approved / Rejected — with requested at, re-visit code, original code + its technician, customer, service, day + slot and the note. A row opens the booking, where staff with `booking.assign` Approve or Reject (reason). Nav badge = waiting count |
| `/admin/services` | CRUD service categories |
| `/admin/plans` | AMC plans (P9-T07, 06 §18.1, `plan.manage`): name, service, visits / months, price, technician pay per visit, margin, On / Off; **New plan**; `/admin/plans/new` and `/admin/plans/[id]` the form. P9-T10 (06 §18.4): totals above the list (Sold, Active now, Revenue, Refund due when any) and sold / active / revenue per plan |
| `/admin/coupons` | Coupons (P9-T01, 06 §17, `coupon.manage`): code, discount (₹ / % up to ₹), services, valid dates, uses (used / limit), first booking only, On / Off; **New coupon**; referral rewards are not listed |
| `/admin/coupons/new`, `/admin/coupons/[id]` | Coupon form: code (not editable after the first use), flat ₹ or percent + cap, services (none = all), from / until (IST dates), use limit, first booking only, note, Active. Bookings that used it (code, date, discount) |
| `/admin/areas` | Cities & areas (P4-T05, `areas.edit`, sidebar next to Stores). **Service areas:** city, centre, radius, Active / Off, Edit; **Add area**. **PIN codes:** how many are active; search by PIN or city (`?q=`), up to 100 rows (PIN, city, **Switch off** / **Switch on**); **Add or import**: a box for lines `pincode,city[,active]` (or pick a `.csv` file to fill it), up to 2000 lines → **Import** → "N added, N updated, N skipped" with the first skipped lines and why |
| `/admin/areas/new`, `/admin/areas/[id]` | Area form: city (our cities), the map (move it so the centre pin sits in the middle of the area; the circle shows the radius), centre latitude / longitude (typed in too — the map follows), radius 0.5–50 km, Active (the city's launch switch). Without the map (no key, Ola down) the typed fields still work. No delete |
| `/admin/settings` | `app_settings` form (P4-T10), generated from the registry (09 §7.7): sections Dispatch (offer timeout, radius, max attempts, in-house first, score weights), Bookings & fees (slots, late-cancel fee, warranty days), Contact (support phone, WhatsApp number, WhatsApp greeting en/hi), Partners & payments (commission %, review days, GharCare UPI ID). Each field has a hint and a field-level error. Save sends only the changed keys with the values they were loaded with: if someone else changed one of them meanwhile, nothing is saved and the form lists those settings with a Reload button. Saved → "Settings saved". Money is typed in rupees, stored in paise |
| `/admin/payouts` | (P7-T06, 09 §6.5) Cut-off date, To pay / To collect / All, a row form per partner (amount + UTR → Mark paid / received), recent payouts, CSV |
| `/admin/complaints` | Complaints (P8-T03, 06 §15): list of complaints in the staff member's cities (raised, booking code, customer, technician, category, status, assignee), filters status (Active = open + in progress, the default) / category / Mine, page-numbered. Nav badge = open count. `/admin/complaints/[id]`: what the customer wrote, photos, booking / customer / technician links, **Start working on it**, **Resolve** (note for the customer), **Reopen** (reason), internal notes, timeline |

---

## 2. Key wireframes (mobile)

### Customer — Home
```
┌────────────────────────────────┐
│ ⌂✓ GharCare        हिं/EN  🔔  │
│ 📍 Home · Ward 12, Begusarai ▾ │
├────────────────────────────────┤
│ ┌────────────────────────────┐ │  ← active booking card (only if any)
│ │ AC Repair · On the way 🛵  │ │
│ │ Amit K. · ~12 min    Track›│ │
│ └────────────────────────────┘ │
│ Kya theek karwana hai?         │
│ ┌──────┐ ┌──────┐ ┌──────┐     │
│ │ ❄️   │ │ 🧊   │ │ 💧   │     │
│ │AC    │ │Fridge│ │RO    │     │
│ │₹199  │ │₹149  │ │₹99   │     │
│ └──────┘ └──────┘ └──────┘     │
│ ┌──────┐ ┌──────┐ ┌──────┐     │
│ │Geyser│ │Induct│ │Washng│     │
│ └──────┘ └──────┘ └──────┘     │
│ ✓ Verified  ✓ Price first  ✓ OTP│
├────────────────────────────────┤
│  🏠Home  📋Bookings 🔔Alerts 👤 │
└────────────────────────────────┘
```

### Customer — Book step 3 (slot & review)
```
┌────────────────────────────────┐
│ ←  Book AC Repair      Step 3/3│
│ ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  │
│ Date                           │
│ [Aaj 2] [Kal 3] [Thu 4] [Fri 5]│
│ Time                           │
│ ┌──────────┐ ┌──────────┐      │
│ │ 9 – 12   │ │ 12 – 3 ✓ │      │
│ └──────────┘ └──────────┘      │
│ ┌──────────┐                   │
│ │ 3 – 6    │                   │
│ └──────────┘                   │
│ ── Summary ──────────────────  │
│ Not cooling · Home, Ward 12    │
│ Inspection fee          ₹199   │
│ ⓘ Repair cost extra, only after│
│   your approval                │
├────────────────────────────────┤
│ [      Confirm booking  ₹199  ]│  ← sticky bottom CTA (orange)
└────────────────────────────────┘
```

### Customer — Booking detail (on the way)
```
┌────────────────────────────────┐
│ ←  GC2612-00042                │
│ ┌────────────────────────────┐ │
│ │        [  MAP  ]           │ │  ← lazy-loaded MapLibre
│ │   🛵 ·····→ 🏠             │ │
│ └────────────────────────────┘ │
│ On the way · ~12 min · 3.4 km  │
│ ┌────────────────────────────┐ │
│ │ 👤 Amit Kumar  ★4.8 · 212  │ │
│ │ AC, Fridge expert   [📞]   │ │
│ └────────────────────────────┘ │
│ Start code (share on arrival)  │
│        4  8  2  1              │
│ ● Booked  ● Assigned  ◉ On way │
│ ○ Arrived ○ Inspection ○ Done  │
│ Need help?   Cancel (₹49 fee)  │
└────────────────────────────────┘
```

### Partner — Job detail (one big action)
```
┌────────────────────────────────┐
│ ←  AC Repair · 12–3 PM         │
│ Sunita Devi            [📞]    │
│ Ward 12, near Durga Mandir     │
│ [ Static map preview ] Navigate│
│ Problem: Not cooling, noise    │
│ 📷 📷                          │
│                                │
│                                │
├────────────────────────────────┤
│ [   ▶  START JOURNEY          ]│  ← changes per step:
└────────────────────────────────┘    Start journey → I've arrived →
                                      Enter OTP → Send estimate → Complete
```

### Partner — Offer
```
┌────────────────────────────────┐
│        New job request          │
│            ( 74s )              │  ← countdown ring
│  ❄️  AC Repair                  │
│  📍 Ward 12 · 2.1 km away       │
│  🕐 Today 12–3 PM               │
│  💰 Inspection ₹199 + repair    │
│                                 │
│ [ Reject ]   [   ACCEPT      ]  │
└────────────────────────────────┘
```
- **Where and when (P4-T08):** over any partner screen (it sits in the partner app layout), approved partners only, while online and the app is visible. It polls `GET /api/partner/offers` every ~10 s, and at once when the app comes back into view or goes online. Hidden or offline → no polling.
- **What it shows:** service (icon + name); area and city, never the exact address, name or phone before accepting; distance ("800 m away" / "2.1 km away"); day + slot ("Today · 12–3 PM"); "Inspection ₹199 + repair". The ring counts down the seconds left, from the server's `remainingMs`.
- **Getting attention:** a new offer plays a short two-tone sound (Web Audio) and vibrates (`navigator.vibrate`, Android). Browsers allow sound only after the partner has touched the app, which they do when going online. On iPhone the silent switch mutes it; the web can't read silent mode elsewhere.
- **Answers:** Accept → the job detail. Reject → closes. Time up → "Time's up" and closes after 3 s. Taken away meanwhile (staff assigned someone, the customer cancelled) or `OFFER_NO_LONGER_AVAILABLE` → "This job is no longer available" with OK (closes by itself after 5 s).
- **Accessibility:** full-screen native `<dialog>` with `role="alertdialog"`; Escape doesn't dismiss it (the answer is Accept or Reject, or waiting it out); the seconds left are announced every 15 s and in the last 10 s, not every second.

---

## 3. User flows

### F1 — First booking (new customer)
`Home (logged out) → tap AC Repair → Login (phone) → OTP → Role auto-set to customer (came from booking) → Name + consent → Step 1 Problem → Step 2 Add address (pin) → Step 3 Slot → Confirm → Booking detail ("Finding technician…") → push: Assigned → OTP visible → push: On the way → live map → push: Arrived → share OTP → push: Estimate → Approve → push: Completed → pay cash/UPI → Rate`

Target: **under 60 seconds** from Step 1 to Confirm, for a returning customer with a saved address.

### F2 — Mechanic onboarding
`/become-a-partner → Login → role mechanic → Wizard (personal → skills & area → documents → payout) → Submit → Status: Pending → (admin approves) → push: Approved → Partner home → Go online`

### F3 — Mechanic job
`Online → offer modal (sound + vibration) → Accept → Job detail → Start journey (location permission check, wake lock) → in-app route → I've arrived → Enter OTP → Inspect → Estimate builder → Send → (customer approves) → Repair → Complete (cash/UPI collected) → Earnings updated`

### F4 — Admin daily ops
`Dashboard → unassigned alert → booking detail → assign mechanic → monitor live map → handle complaint → approve new partner applications`

### F5 — Edge flows
- Outside area → "Not available yet" + notify-me.
- No technician found → ops calls the customer.
- Wrong OTP × 5 → locked → mechanic calls support → admin force-start.
- Customer rejects estimate → completes with inspection fee only.
- Offline → a page that can't load shows the offline page: the bookings and start code saved on the phone (P3-T11, P6-T08). On an open screen, the global banner says "You are offline", booking and job actions are disabled, and the page refreshes once the connection is back.

### Live updates (ADR-030)
There are no WebSockets on our hosting. Open screens poll while visible (status ~10–15 s, tracking ~10 s, admin badges 30 s) and pause when the tab is hidden; push notifications cover closed screens. A small "Updated 10 s ago" hint is shown where freshness matters (tracking, dispatch queue).

---

## 4. Microcopy principles (hi/en)

- Short, friendly, respectful ("aap"). Example: **"Technician raste mein hain — lagbhag 12 min"**.
- Prices always use the `₹` prefix, no decimals unless needed (₹199, not ₹199.00).
- Always say what happens next: "Booking ho gayi! Hum 10 minute mein technician confirm karenge."
- Errors tell the user how to fix the problem: "Mobile number 10 digit ka hona chahiye", not "Invalid input".
- Hindi strings are written natively (not machine-translated word by word), in Devanagari. A Hinglish tone is fine for button labels where clearer (e.g. "OTP bhejein").
