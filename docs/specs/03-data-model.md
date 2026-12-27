# 03 — Data Model (MySQL 8 / MariaDB 10.11+, ADR-030)

**Where it lives:** the schema is Drizzle TypeScript in `web/lib/db/schema/` (one file per area; enum value lists in `enums.ts`). `drizzle-kit` generates SQL migrations into `web/db/migrations/`, applied with `pnpm db:migrate` and reviewed like code. Only server code touches the database (`web/lib/db/` pool → `web/lib/data/*` reads → `web/lib/services/*` state changes).

Conventions:
- **Portable SQL.** Everything must be valid on MySQL 8 (local) and MariaDB (Hostinger's web hosting; P0-T13 reads the exact version with `SELECT VERSION()`). No MySQL-only features (functional indexes, multi-valued JSON indexes, `->>`, `FOR SHARE`, `LATERAL` — so no Drizzle `db.query.…findMany`; a generated column that copies a `char` column needs `RTRIM(…)`, or MariaDB refuses the table); use `JSON_UNQUOTE(JSON_EXTRACT(…))`.
- **Charset `utf8mb4` everywhere** (Hindi text). Default collation is set at database level, not per column, so the same migrations run on both servers: `utf8mb4_0900_ai_ci` on MySQL 8; `utf8mb4_unicode_520_ci` on MariaDB (it has no `0900` collations; `uca1400_ai_ci` from 11.4). These are case-insensitive, so `phone`, `slug`, `email` compare like the old `citext`. Exact tokens (ids, OTPs, codes, file paths, push endpoints) use `CHARACTER SET ascii COLLATE ascii_bin`.
- **Primary keys:** `CHAR(36) ascii_bin` holding a **UUID v7** generated in app code (`uuidv7()` in `web/lib/db/ids.ts`) — time-ordered, so inserts stay index-friendly, and readable in logs and SQL. Used for every id, including Better Auth's (`generateId` is configured to UUID v7). Exceptions: `profiles.id` and `mechanics.id` equal `user.id`; append-only logs use `BIGINT UNSIGNED AUTO_INCREMENT`.
- **Timestamps:** `DATETIME(3)` in **UTC**. The pool sets the session time zone to `+00:00` (mysql2 `timezone: 'Z'`), so `CURRENT_TIMESTAMP(3)` is UTC; shown in IST via `lib/utils/dates.ts` (ADR-012). All tables have `created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)`. Mutable tables also have `updated_at … DEFAULT CURRENT_TIMESTAMP(3)`, set on every update by Drizzle `$onUpdate` (Drizzle has no `onUpdateNow()` for `DATETIME`; all writes go through Drizzle or Better Auth). Shared column helpers live in `web/lib/db/schema/columns.ts`. `DATE` columns (e.g. `scheduled_date`) are IST calendar days.
- **Money** is **integer paise** (`_paise` suffix), `INT UNSIGNED` (signed `INT` where +/− is allowed). ₹199 = `19900`.
- **Location** is two columns, `lat DECIMAL(9,6)` and `lng DECIMAL(9,6)` (≈ 10 cm precision), always named — never pass a positional `(x, y)` pair. Nearby search = indexed bounding box on `(lat, lng)` + haversine distance in SQL (ADR-030 §7).
- **Enums:** `ENUM(...)` columns for code-driven states (§1). Lists that admins edit are already tables (`service_categories`, `service_areas`, `stores`, `service_pincodes`).
- **JSON** columns are `JSON` (on MariaDB an alias for `LONGTEXT` + `JSON_VALID` check — fine, we never index into them). Shapes are validated with zod in the service/data layer. Former text arrays are JSON arrays; the app writes `[]`, not `NULL`.
- **Strings:** `varchar(255)` unless a length is given; long free text is `text`. `boolean` = `TINYINT(1)`.
- **Foreign keys** are real InnoDB FKs, `ON DELETE RESTRICT` (we soft-delete with `deleted_at`).
- **No database-level security.** Access rules (§3a) are enforced in `web/lib/data/*`; core state changes only through service functions (§4). A query without a permission check is a bug.

---

## 1. Enums

Defined once in `web/lib/db/schema/enums.ts` as `const` arrays and reused by every column (`mysqlEnum('status', bookingStatus)`). Adding a value = a migration; **append new values at the end** (no reordering, no renames) so MySQL can change it in place.

```
user_role        ENUM('customer','mechanic','admin')
mechanic_status  ENUM('draft','pending_review','approved','rejected','suspended')
employment_type  ENUM('in_house','partner')
document_type    ENUM('id_front','id_back','selfie','certificate')
document_status  ENUM('pending','accepted','rejected')
id_kind          ENUM('masked_aadhaar','voter_id','driving_licence','pan')
booking_status   ENUM('pending','assigned','on_the_way','arrived',
                      'inspecting','estimate_sent','in_repair',
                      'completed','cancelled')
time_slot        ENUM('09_12','12_15','15_18','18_20')
offer_status     ENUM('offered','accepted','rejected','expired','withdrawn')
estimate_status  ENUM('pending','approved','rejected')
payment_method   ENUM('cash','upi_direct','razorpay')
payment_payee    ENUM('mechanic','company')                              -- payments.paid_to
payment_status   ENUM('unpaid','paid','refunded','partially_refunded')   -- bookings.payment_status
payment_txn_status ENUM('created','captured','failed','refunded')        -- payments.status
actor_type       ENUM('customer','mechanic','admin','system')
booking_source   ENUM('app','phone','whatsapp','walk_in')
photo_kind       ENUM('problem','before','after')
ledger_entry     ENUM('job_earning','commission','collected','payout','adjustment','scrap_margin','discount_credit','plan_visit')
service_kind     ENUM('repair','scrap')                                  -- service_categories.kind, bookings.service_kind (P8-T18)
scrap_offer_status ENUM('pending','accepted','declined')                 -- scrap_offers.status (P8-T18)
coupon_kind      ENUM('flat','percent')                                  -- coupons.kind (P9-T01)
referral_status  ENUM('pending','rewarded','capped')                     -- referrals.status (P9-T02)
push_app         ENUM('customer','partner')
push_status      ENUM('pending','sent','failed','skipped')               -- notifications.push_status (outbox)
sms_status       ENUM('pending','sent','failed','skipped')               -- sms_messages.status (P6-T10)
complaint_status ENUM('open','in_progress','resolved')
complaint_category ENUM('quality','behaviour','overcharge','damage','other')   -- P8-T03
complaint_event  ENUM('raised','started','note','resolved','reopened')         -- P8-T03
file_kind        ENUM('avatar','mechanic_doc','booking_photo','cms_media','complaint_photo','chat_photo')
chat_sender      ENUM('customer','technician')                                  -- P9-T11
chat_report_reason ENUM('abusive','pay_outside','spam','other')                 -- P9-T13
staff_role       ENUM('super_admin','ops_manager','ops_agent','field_agent','finance','content_editor')  -- staff_members (AC-T01)
```


## 2. Entity relationships

```
user (Better Auth) 1─* session · 1─* account
     │
     1─1 profiles 1─* addresses
                 │
                 ├─1─1 mechanics 1─* mechanic_skills *─1 service_categories
                 │        │ 1─* mechanic_documents *─1 files
                 │        │ 1─1 mechanic_locations (last known)
                 │        │ 1─* mechanic_ledger
                 │
                 └─1─* bookings *─1 service_categories
                          │ 1─1 booking_otps
                          │ 1─0..1 booking_live_location (only while travelling)
                          │ 1─0..1 booking_routes (Directions cache, only while travelling)
                          │ 1─* booking_offers *─1 mechanics
                          │ 1─* booking_events
                          │ 1─* booking_photos *─1 files
                          │ 1─* estimates
                          │ 1─* payments
                          │ 1─1 reviews
profiles 1─* notifications · profiles 1─* push_subscriptions · profiles 1─* files (owner)
service_areas (standalone) · app_settings (key/value) · admin_audit_log · booking_code_counters
bookings 1─0..1 invoices (P7-T07) · invoice_counters (one row per financial year)
```

## 3. Tables

### Better Auth tables (`user`, `session`, `account`, `verification`)
Owned by Better Auth (ADR-030 §5). Defined in `web/lib/db/schema/auth.ts` from Better Auth 1.7's `getAuthTables()` field list (property keys = Better Auth field names, SQL columns snake_case; the CLI generator needs a loadable auth config, which our `server-only` modules prevent) and migrated by drizzle-kit like everything else. When upgrading Better Auth or adding a plugin, re-check the field list. **Don't add business columns here** — they go in `profiles`.

| Table | Key columns | Notes |
|---|---|---|
| `user` | `id`, `name`, `email` unique, `email_verified`, `image`, `phone_number` unique, `phone_number_verified`, timestamps | `phone_number*` come from the phone-number plugin (E.164). Phone sign-up fills the required `email` with a placeholder (`getTempEmail`) |
| `session` | `id`, `user_id`, `token` unique, `expires_at`, `ip_address`, `user_agent`, timestamps | Sessions in MySQL; cookie holds the token. Expired rows are deleted by `data-retention` (§7) |
| `account` | `id`, `user_id`, `account_id`, `provider_id`, … | Provider links (phone only for now) |
| `verification` | `id`, `identifier`, `value`, `expires_at` | Holds pending phone OTPs (sent via MSG91 `sendOTP`; fixed test OTP in dev) |
| `rate_limit` | `key`, `count`, `last_request` | Better Auth rate limiter with `storage: 'database'` — OTP send/verify limits (ADR-030 §5). Also our own counters (`countTry`, `lib/services/rate-limit.ts`; `last_request` = the window's start in ms): the public track page's wrong tries (P6-T11, keys `track:ip:<ip>` / `track:code:<booking ID>`), codes per number and per e-mail (P8-T05, P8-T16, `otp:phone:…`, `otp:email:…`) and the lead forms (AC-T23, `lead:ip:…`, `lead:phone:…`). The keys hold personal data and no window is longer than a day, so `data-retention` (§7) deletes rows older than that |

Staff MFA (ADR-021, P8-T04, guides/05 §4.1) uses Better Auth's two-factor plugin: `user.two_factor_enabled` (bool, default false) and table `two_factor` (`id`, `user_id` unique → user, cascade; `secret` — encrypted with `BETTER_AUTH_SECRET`; `backup_codes` — encrypted; `verified`; `failed_verification_count`; `locked_until`). GharCare adds `session.mfa_verified_at` (datetime, null): set only when the plugin creates the session after a code or backup code; a staff session without it has no staff access.

### `profiles`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK → user.id | Created in Better Auth's `databaseHooks.user.create.after`; `requireSession()` creates it if missing |
| role | user_role null | null until the user picks a role |
| full_name | varchar(120) | |
| phone | varchar(64) unique | E.164, copied from `user.phone_number` (`+91XXXXXXXXXX`); an HMAC after anonymisation (P8-T02) |
| avatar_file_id | char(36) null → files (on delete set null) | Kind `avatar`, served by `/api/files/{id}` (replaces `avatar_url` + public bucket). Changed only by `setAvatar` |
| preferred_locale | ENUM('en','hi') default 'en' | ADR-009 |
| locale_chosen_at | datetime(3) null | When the user last picked a language themselves: the partner first-launch picker (FR-M-17), the profile language buttons, or the header toggle in a signed-in app. Onboarding in a language doesn't count. The partner app shows the picker while it is null (P3-T12) |
| consent_version | varchar(20) | Privacy notice version the user accepted |
| consent_at | datetime(3) | |
| verbal_consent_at | datetime(3) null | Assisted booking (P2-T14, 06 §11) and assisted partner onboarding (P3-T14): the privacy notice read out and ticked by staff. The person still accepts the privacy notice (`consent_at`) at their first app login |
| verbal_consent_by | char(36) null → profiles (on delete set null) | The admin who recorded it |
| deleted_at | datetime(3) null | The user deleted their account (P8-T02, guides/05 §5.1). Signing in again within 30 days can restore it |
| whatsapp_opt_in_at | datetime(3) null | P8-T01 (guides/05 §5.2): when the user opted in to booking / job updates on WhatsApp; null = off. Phase 9 WhatsApp messages go only to these users |
| anonymised_at | datetime(3) null | When the `anonymise_deleted_users` job erased it (30 days after `deleted_at`); `phone` then holds a 64-hex HMAC, not a number |

### `addresses`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| user_id | char(36) → profiles | |
| label | varchar(40) | Home / Office / custom |
| line1 | varchar(255) | House no., building, street |
| area | varchar(120) | Locality |
| landmark | varchar(120) | |
| city | varchar(64) | |
| pincode | char(6) | 6 digits |
| lat / lng | decimal(9,6) null | Set from the map pin (P4-T03). Required on the customer's address form from P4-T04, except when the map can't be shown (05 §4 mitigation 8). Addresses saved before P4-T04 may have none |
| location_unconfirmed | boolean, default false | P4-T04: saved **without** a pin on purpose — the customer's map wasn't available, or staff typed it in (assisted booking). Such an address can be booked; the booking gets the `location_unconfirmed` flag. A pin clears it. Old pinless addresses stay `false` and must get a pin before the customer can book |
| is_default | boolean | Exactly one live address per user is the default (when they have any) |
| deleted_at | datetime(3) null | Soft delete — bookings reference addresses (and keep `address_snapshot`) |
| created_at / updated_at | datetime(3) | |

Rules (`lib/data/addresses.ts`, input schema `lib/validation/address.ts`, shared with the form): the first address is the default; setting a default clears the old one in the same transaction; deleting the default hands it to the newest remaining address. Every write locks the owner's `profiles` row first, so parallel requests can't break the one-default rule. Max 20 live addresses per user (`LIMIT_REACHED`). PIN = 6 digits, not starting with 0. Another user's address answers `NOT_FOUND`.

### `service_categories`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| slug | varchar(64) unique | `ac-repair` |
| name_en / name_hi | varchar(120) | |
| description_en / description_hi | text | |
| icon | varchar(120) | Built-in duotone icon key (`ac`, `fridge`, … — `components/shared/service-icon.tsx`), or `/icons/services/x.svg` |
| inspection_fee_paise | int unsigned | |
| common_issues | json | `[{ "en": "Not cooling", "hi": "ठंडा नहीं कर रहा" }]` |
| rate_card | json | Indicative repair prices (FR-C-23), also used as estimate templates: `[{ "key": "gas_refill", "en": "Gas refill", "hi": "गैस रिफिल", "kind": "part", "min_paise": 150000, "max_paise": 250000 }]` |
| kind | service_kind default `repair` | `scrap`: a scrap pickup — no visit fee, no rate card, buying rates instead (06 §16, P8-T18) |
| buy_rates | json default `[]` | Scrap only: `[{ "key": "newspaper", "en": "Newspaper", "hi": "अख़बार", "unit": "kg"\|"piece", "rate_paise": 1400, "margin_paise": 200 }]` — `rate_paise` to the customer, `margin_paise` to GharCare (staff-only), both per unit |
| is_featured | boolean default false | Seasonal highlight on home (FR-C-24) |
| featured_label_en / featured_label_hi | varchar(60) | e.g. "Winter special" |
| is_active | boolean | |
| sort_order | int | |

### `service_areas`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| city | varchar(64) | |
| center_lat / center_lng | decimal(9,6) | |
| radius_km | decimal(5,2) | |
| is_active | boolean | The city's launch switch (09 §6.4) |

Service: `isServiceable(lat, lng) → boolean` (§4). Staff add and edit areas at `/admin/areas` (P4-T05); there is no delete, an area is switched off. `city` is one of our cities (`lib/catalog/cities.ts`, English name); a city may have more than one circle.

### `service_pincodes` (P4-T05)
| Column | Type | Notes |
|---|---|---|
| pincode | char(6) ascii PK | Indian PIN (`[1-9][0-9]{5}`) |
| city | varchar(64) | One of our cities (English name) |
| is_active | boolean default true | |
| created_at / updated_at | datetime(3) | |

The fast "Do we serve my area?" answer before login (FR-A-12): a PIN is served when it has an active row. Only a hint — a booking is decided by the map pin (`isServiceable`). Staff add, import (CSV) and switch rows off at `/admin/areas`; public reads go through a cached list (cache tag `service-pincodes`).

### `stores` (ADR-028, P3-T15)
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| name | varchar(120) | e.g. "GharCare Store, Begusarai" |
| city | varchar(64) | A service-area city |
| address | varchar(300) | One line, shown on the Contact page |
| lat / lng | decimal(9,6) null | Both or neither. Typed in for now; the map pin comes with Phase 4. Used for the "Directions" link, and later as in-house technicians' start point |
| phone | varchar(16) ascii null | E.164 (`+91…`) |
| opening_hours | json | `{ "open": "09:00", "close": "19:00", "closed": ["sun"] }`: IST, 24-hour, `open` < `close`; `closed` = the weekdays (`mon`…`sun`) the store is shut |
| is_active | boolean default true | Inactive stores are hidden on the website and take no new in-house technicians |
| created_at / updated_at | datetime(3) | |

The service hub: home base of in-house technicians, a walk-in point, and parts stock later. Everyone reads active stores (the Contact page, cached under the `stores` tag); staff read all and write (`lib/data/stores.ts`). No delete: a store is deactivated, and its technicians keep their `store_id`.

### "Notify me" from outside areas (P4-T05)
Stored as `leads` rows with `type = 'area_interest'`, `source = 'area_check'` (09 §6.7b), never a table of its own:
- **From booking step 2** (signed in, the address is outside): name and phone from the profile; `city` = the address's city when it is one of ours, else none; `message` = `PIN 851101 · near 25.42, 86.13` — the pin rounded to 2 decimals (about 1 km), never the house line. An open `area_interest` lead for the same phone in the last 30 days → nothing new is stored (same "We'll let you know").
- **From the PIN check** (anyone): the lead form with name, mobile, city, the PIN checked and the marketing opt-in; `message` = `PIN 848201`. Same honeypot and rate limits as the other lead forms.

### `mechanics`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK → profiles.id | |
| status | mechanic_status default 'draft' | |
| employment_type | employment_type default 'partner' | ADR-028. `in_house`: created by staff (`createInHouseTechnician`, P3-T15), approved at once, no documents or payout details, no commission (P7-T04), no earnings screen |
| store_id | char(36) null → stores (restrict) | Home hub: set for in-house technicians, null for partners (P3-T15) |
| experience_years | tinyint unsigned | |
| bio | text | |
| base_city | varchar(64) | |
| service_radius_km | tinyint unsigned default 8 | |
| languages | json | Array, e.g. `["hi","en","mai"]` |
| id_kind | id_kind null | Which government ID the `id_front`/`id_back` photos show (ADR-017). PAN has nothing on the back, so `id_back` is not required for `pan` (P3-T01) |
| upi_id | varchar(100) | Optional |
| bank_account_name / bank_account_number_last4 / bank_ifsc | varchar | Full account number is stored encrypted in app code (AES-256-GCM, key in env) or not at all until Phase 7. **Until Phase 7 only the last 4 digits are kept** (P3-T01): `updateMechanicProfile` takes the full number, checks its format and drops it |
| is_online | boolean default false | |
| online_since | datetime(3) null | When they last went online (P4-T06); null while offline. The stale job (§7) counts 20 min from the later of this and their last location, so a mechanic who just went online isn't set offline before their first fix arrives |
| rating_avg | decimal(2,1) default 0 | Updated by `submitReview` / review moderation (no trigger) |
| rating_count | int unsigned default 0 | |
| jobs_completed | int unsigned default 0 | |
| rejection_reason | text | Why staff rejected the application (shown to the mechanic); cleared on resubmit |
| submitted_at | datetime(3) null | When the application last went to `pending_review` (P3-T05): the applications queue is oldest first by this |
| reviewed_by / reviewed_at | char(36) / datetime(3) | Admin who approved/rejected |
| onboarded_by | char(36) null | Admin who did assisted onboarding (FR-D-14) |
| agreement_version / agreement_accepted_at | varchar(20) / datetime(3) | Partner agreement acceptance (P8-L3) |

Customers only ever get the public subset `mechanicPublic` (name, photo, rating, skills, jobs_completed) — a data-layer function, not a DB view.

### `mechanic_skills`
`mechanic_id char(36) → mechanics`, `category_id char(36) → service_categories`, PK (mechanic_id, category_id).

### `mechanic_weekly_off` (P9-T03, 06 §3.1)
`mechanic_id char(36) → mechanics (restrict)`, `weekday tinyint unsigned` (0 = Sunday … 6 = Saturday, of the India date), `time_slot time_slot`; PK (mechanic_id, weekday, time_slot). One row per slot the technician does **not** work; no rows = works every slot. `setWeeklySchedule` replaces them all at once.

### `mechanic_documents`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| mechanic_id | char(36) → mechanics | |
| doc_type | document_type | Masked Aadhaar / Voter ID / DL / PAN only — never a full Aadhaar number in any column (ADR-017) |
| file_id | char(36) → files | Kind `mechanic_doc` (replaces `storage_path`) |
| status | document_status default 'pending' | Re-uploading a document resets it to `pending` |
| review_note | text | Why staff rejected it (shown to the mechanic) |
| created_at / updated_at | datetime(3) | |

Unique `(mechanic_id, doc_type)`: one current document per type. Uploading again replaces it (the old file row and file are deleted). Required to submit: `selfie`, `id_front`, and `id_back` unless `id_kind` = `pan`. `certificate` is optional.

### `mechanic_locations` (last known position — **not** a history table)
| Column | Type | Notes |
|---|---|---|
| mechanic_id | char(36) PK → mechanics | |
| lat / lng | decimal(9,6) | Index `(lat, lng)` for the dispatch bounding box |
| heading | smallint unsigned null | degrees |
| accuracy_m | smallint unsigned null | |
| updated_at | datetime(3) | |

Written by `updateMechanicLocation` (P4-T06): at most once per 30 s per mechanic (a post while the row is younger than 30 s is ignored), only while the mechanic is approved and online. Fixes worse than 1 km accuracy are not saved — dispatch distances are in km, so the partner app's low-accuracy (Wi-Fi/cell) fixes are fine. Read by dispatch and the admin live map. The stale job (§7) sets online mechanics without an update for 20 min offline, and deletes the row once they have been offline for 24 h (guides/05 §6).

### `booking_live_location` (ADR-030 §6 — latest point only)
| Column | Type | Notes |
|---|---|---|
| booking_id | char(36) PK → bookings | One row per active trip |
| lat / lng | decimal(9,6) | |
| accuracy_m | smallint unsigned null | |
| heading | smallint unsigned null | degrees |
| speed_kmh | smallint unsigned null | The phone's GPS speed (m/s → km/h, rounded); the ETA's observed speed (07 §4) |
| updated_at | datetime(3) | Server time of the last saved point (a phone's clock can be wrong); the customer UI shows "last updated Xs ago" |

Upserted (`INSERT … ON DUPLICATE KEY UPDATE`) by `shareJourneyLocation` (P5-T01) only while the booking is `on_the_way`/`arrived`, at most one point per 5 s. **Deleted** in the same transaction that moves the booking out of those states — `verifyStartOtp` and `cancelBooking` are the only ways out (06 §1) — and the `purge_location_data` cron is the safety net. No history is kept (ADR-007).

### `booking_routes` (P5-T04 — the Directions cache, 07 §4)
| Column | Type | Notes |
|---|---|---|
| booking_id | char(36) PK → bookings | One row per trip |
| path | json null | The route to draw: `[[lat, lng], …]`, 5 decimals (decoded from the provider's polyline) |
| steps | json null | Turns along it: `[{ "m": maneuver, "lat", "lng" }, …]` — the provider's maneuver word (`turn-left`, `arrive`, …) and where the step starts; `[]` when the provider gives none |
| distance_m / duration_s | int unsigned null | The provider's length and time for the whole route |
| fetched_at | datetime(3) null | When the current route was fetched (null until the first call succeeds) |
| calls | tinyint unsigned | Directions calls made for this booking, failed ones included (≤ 6, 07 §4) |
| last_call_at | datetime(3) null | The last call, for the 1 min gap and the 5 min refresh |

Written only by `getJourneyRoute` (P5-T04) while the booking is `on_the_way`. A call is claimed first (`calls` + 1 and `last_call_at` with a conditional `UPDATE … WHERE calls = <read value>`), so two readers at once never both call the provider, and no lock is held during the HTTP call. **Deleted** with `booking_live_location` (`verifyStartOtp`, `cancelBooking`, `purgeLiveLocations`). The route ends at the customer's pin, so it is kept no longer than the trip.

### `bookings`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| code | varchar(16) unique | `GC` + `YYMM` + `-` + 5-digit sequence, e.g. `GC2612-00042` (IST month; from `booking_code_counters`) |
| customer_id | char(36) → profiles | |
| mechanic_id | char(36) null → mechanics | Set when assigned |
| category_id | char(36) → service_categories | |
| service_kind | service_kind default `repair` | Copied from the category at creation (P8-T18, 06 §16) |
| coupon_id | char(36) null → coupons | The coupon used (null for none and for a referral discount) (P9-T01, 06 §17) |
| coupon | json null | Snapshot `{ code, kind, value, maxPaise }` taken at booking; the discount is recomputed from it |
| discount_paise | int unsigned default 0 | Current discount; `total_due_paise` already has it taken off; 0 once cancelled |
| customer_plan_id | char(36) null → customer_plans (restrict) | The plan whose visit this is (P9-T09, 06 §18.3): `inspection_fee_paise` = 0, no coupon; set only at creation |
| status | booking_status default 'pending' | Changed **only** by service functions |
| address_snapshot | json | Copy of the address at booking time (line1, area, landmark, city, pincode) |
| city | varchar(64) generated stored | `JSON_UNQUOTE(JSON_EXTRACT(address_snapshot,'$.city'))` — indexed for staff city scope (ADR-021) |
| lat / lng | decimal(9,6) | Copy of the address pin |
| scheduled_date | date | IST day |
| time_slot | time_slot | |
| issue_tags | json | Array of quick-pick issue keys |
| issue_note | varchar(500) | max 500 chars |
| inspection_fee_paise | int unsigned | Snapshot of the category fee at booking time (0 on a plan visit and a warranty re-visit) |
| approved_estimate_paise | int unsigned null | |
| total_due_paise | int unsigned | inspection fee (+ approved estimate) |
| payment_status | payment_status default 'unpaid' | |
| cancelled_by | actor_type null | |
| cancel_reason | text | |
| cancellation_fee_paise | int unsigned default 0 | A cancelled booking: its late-cancel fee (06 §7). Any other booking: late-cancel fees carried over from the customer's earlier cancelled bookings (P7-T08, `late_cancel_fee_next_booking`) |
| fee_carried_to | char(36) null → bookings | P7-T08: a cancelled booking whose unpaid late-cancel fee was added to this later booking (06 §7). Set once; the fee is then owed there, not here |
| assigned_at, journey_started_at, arrived_at, started_at, completed_at, cancelled_at | datetime(3) | Set by service functions |
| dispatch_attempts | tinyint unsigned default 0 | Dispatch rounds so far: each offer made, and each round that found nobody (06 §4) |
| dispatch_retry_at | datetime(3) null | When the next dispatch round may run; null = none scheduled (P4-T07). Set to now on create, on `adminUnassign` and on rescheduling a pending booking; now + 2 min after a round that found nobody; null once an offer is open or dispatch gives up |
| dispatch_cycle_at | datetime(3) null | Start of the current dispatch cycle (P4-T10): a mechanic offered this booking since then isn't asked again. Null = since the beginning. The daily future-dispatch restart sets it to now, so a new day may ask earlier mechanics again |
| client_request_id | char(36) null | Idempotency key sent by the client; unique (customer_id, client_request_id) |
| source | booking_source default 'app' | How the booking came in (FR-D-13) |
| created_by | char(36) | The customer, or the admin for assisted bookings |
| parent_booking_id | char(36) null → bookings | Set on warranty re-visits (FR-C-25) |
| is_warranty_revisit | boolean default false | Inspection fee = 0; no commission |
| flags | json | Array, e.g. `["location_mismatch","estimate_out_of_range"]` — for admin review. `location_unconfirmed` (P4-T04): booked without a pin — staff confirm the place by phone; dispatch stays manual |

Indexes: `(customer_id, created_at)`, `(mechanic_id, status)`, `(status, scheduled_date)`, `(city, status, created_at)`, `(lat, lng)`, unique `(customer_id, client_request_id)`, `(coupon_id, status)` (P9-T01), `(customer_plan_id, status)` (P9-T09).

### `booking_code_counters`
`yymm char(4) PK`, `last_seq int unsigned`. `nextBookingCode(tx)` (`lib/services/booking-code.ts`) runs `INSERT … VALUES (yymm, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE last_seq = LAST_INSERT_ID(last_seq + 1)` and reads `LAST_INSERT_ID()`: one statement creates or increments the month's row and keeps it locked until the booking transaction commits (portable replacement for a sequence, same on MariaDB). The caller wraps the transaction in `withTxRetry` (`lib/db/retry.ts`) for the rare deadlock when a new month's row is created by parallel bookings.

### `booking_otps`
`booking_id char(36) PK → bookings`, `otp char(4) ascii` (4 digits), `attempts tinyint unsigned default 0`, `verified_at datetime(3)`.

### `booking_offers`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| booking_id | char(36) → bookings | |
| mechanic_id | char(36) → mechanics | |
| status | offer_status | |
| distance_m | int unsigned null | At offer time; erased (null) after 1 year (P8-T19), so always set while the offer is open |
| offered_at / expires_at / responded_at | datetime(3) | |
| open_booking_id | char(36) generated stored | `IF(status = 'offered', RTRIM(booking_id), NULL)` |

At most one `offered` row per booking: **unique index on `open_booking_id`** (NULLs don't collide — portable stand-in for a partial unique index), plus the booking row lock in the services. Indexes: `(mechanic_id, status)`, `(status, expires_at)` for the expiry job, `(booking_id)`. An `offered` row past `expires_at` is treated as expired by every read and is set to `expired` by the next round (P4-T07). `responded_at` is set on accept, reject and withdraw.

### `booking_events` (append-only audit trail)
| Column | Type | Notes |
|---|---|---|
| id | bigint unsigned auto_increment PK | |
| booking_id | char(36) → bookings | Index `(booking_id, id)` |
| actor_type | actor_type | |
| actor_id | char(36) null | |
| from_status / to_status | booking_status null | |
| event | varchar(40) | `created`, `offer_sent`, `assigned`, `otp_failed`, `estimate_submitted`, `note`… |
| payload | json | |
| created_at | datetime(3) | |

Inserted only inside service-function transactions. Nothing deletes rows, and nothing changes them except `data-retention` (§7), which takes `distanceM` out of payloads older than 1 year. Events hidden from the booking's customer and mechanic (staff only) are listed in `INTERNAL_EVENTS` (`lib/data/bookings.ts`): `note`, `offer_sent`, `offer_rejected`, `offer_expired`, `offer_withdrawn`, `dispatch_no_candidates`, `otp_failed`, `flagged`, `dispatch_exhausted`, `unassigned_alert`, `dispatch_restarted`, `slot_reminder`, `not_started_alert`, `reviewed`, `sms_sent`, `whatsapp_sent` (P9-T05), `payment_failed`, and from P7-T08 `refund_started`, `refund_failed`, `fee_carried`, `fee_waived`.

### `booking_photos`
`id`, `booking_id`, `uploaded_by`, `file_id → files` (kind `booking_photo`), `kind photo_kind` (`problem` | `before` | `after`). Deleted with their files 90 days after the booking was completed or cancelled (`data-retention`, §7).

### `booking_messages` (P9-T11, 06 §19)
The booking's chat between its customer and its assigned technician. Rows are inserted by `sendChatMessage` / `sendChatPhoto` only.

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | uuidv7, so ids sort by time (the poll's `after`) |
| booking_id | char(36) → bookings (cascade) | |
| sender_id | char(36) → profiles (cascade) | The customer or the technician |
| sender_role | chat_sender: customer, technician | |
| mechanic_id | char(36) null → profiles (set null) | The booking's technician when it was sent; a technician reads only their own (06 §19.1) |
| client_id | char(36) | Made in the browser; unique with `sender_id`, so a retry stores the message once |
| body | varchar(1000) | Plain text; empty for a photo without words (P9-T12) |
| photo_file_id | char(36) null → files (restrict), unique | P9-T12: the message's one photo (kind `chat_photo`, 06 §19.4) |
| photo_width, photo_height | smallint unsigned null | The photo's size from its header (1–1600 px), so the thumbnail's space is kept before it loads |
| hidden_at, hidden_by, hidden_reason | datetime(3) null, char(36) null → profiles (set null), varchar(200) null | P9-T13 (06 §19.5): hidden by staff; the two sides get no text or photo |
| reported_at, report_reason | datetime(3) null, chat_report_reason null: abusive, pay_outside, spam, other | P9-T13: reported by the other side (the only one who can, so one report per message) |
| report_checked_at, report_checked_by | datetime(3) null, char(36) null → profiles (set null) | P9-T13: staff looked at the report (or hid the message) |
| deleted_at | datetime(3) null | P9-T13: the sender's account was erased; `body` empty, no photo |
| changed_at | datetime(3) null | P9-T13: last hidden / shown again / deleted; always later than the booking's other `changed_at`, so an open panel's poll (`since`) never misses one |
| created_at | datetime(3) | |

Indexes: (booking_id, id), unique (sender_id, client_id), (booking_id, changed_at), (reported_at).

### `booking_chat_reads` (P9-T11)
How far each party has read a booking's chat: `booking_id` (→ bookings, cascade), `user_id` (→ profiles, cascade), `last_read_id char(36)` (the newest message they have seen), `updated_at`. Primary key (booking_id, user_id). Unread = messages after `last_read_id` that they may read and didn't send.

### `chat_blocks` (P9-T14, 06 §19.6)
A customer and a technician of whom one blocked the other in the chat: one row per pair and side. While either row exists their chats are closed and dispatch doesn't match them. Written by `lib/services/chat-block.ts` only; undoing deletes the row.

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| customer_id | char(36) → profiles (cascade) | |
| mechanic_id | char(36) → profiles (cascade) | The technician |
| blocked_by | chat_sender: customer, technician | The side that blocked; only they can undo it |
| booking_id | char(36) null → bookings (set null) | The booking whose chat it was made in |
| created_at | datetime(3) | |

Unique (customer_id, mechanic_id, blocked_by); index (mechanic_id).

### `estimates`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| booking_id | char(36) → bookings | |
| items | json | `[{ "kind": "part"\|"labour", "name": "Gas refill", "amount_paise": 150000, "key": "gas_refill"\|null, "above_range": false }]` — `key` = rate-card item it was picked from; `above_range` set by the service (06 §6) |
| total_paise | int unsigned | Computed in `submitEstimate`, never trusted from the client |
| status | estimate_status | `rejected` with `responded_at` null = superseded by a revision; with `responded_at` = the customer said no |
| note | text null | Mechanic's note to the customer |
| responded_at | datetime(3) null | When the customer approved/rejected |
| pending_booking_id | char(36) generated stored | `IF(status = 'pending', RTRIM(booking_id), NULL)`, unique |
| created_at | datetime(3) | |

Only one `pending` estimate per booking at a time (the unique generated column + booking row lock). Index `(booking_id, created_at)`. The customer's reject reason goes in the `estimate_rejected` event payload.

### `scrap_offers` (P8-T18, 06 §16)
The partner's weighing of a scrap pickup: what the partner will pay the customer. Same shape and rules as `estimates` (one `pending` per booking; a revision → `declined` with `responded_at` null).

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| booking_id | char(36) → bookings | |
| items | json | `[{ "key": "newspaper", "en": …, "hi": …, "unit": "kg"\|"piece", "qty": 12500, "rate_paise": 1400, "margin_paise": 200, "amount_paise": 17500, "margin_amount_paise": 2500 }]` — `qty` in grams (kg) or pieces; rates copied from the category |
| total_paise | int unsigned | To the customer; computed in `submitScrapOffer` |
| margin_paise | int unsigned | GharCare's margin on it |
| status | scrap_offer_status | |
| note | text null | Partner's note |
| responded_at | datetime(3) null | Customer accepted / declined |
| paid_method | payment_method null | `cash` / `upi_direct` — how the partner paid the customer |
| paid_at | datetime(3) null | |
| pending_booking_id | char(36) generated stored | `IF(status = 'pending', RTRIM(booking_id), NULL)`, unique |
| created_at | datetime(3) | |

Index `(booking_id, created_at)`. The decline reason goes in the `scrap_offer_declined` event payload.

### `coupons` (P9-T01, 06 §17)
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| code | varchar(20) ascii unique | Upper-case; staff codes never start with `REF` / `RW` |
| kind | coupon_kind | |
| value | int unsigned | Paise (`flat`) or percent 1–100 (`percent`) |
| max_discount_paise | int unsigned null | Cap for `percent` |
| category_ids | json | `[]` = every repair service |
| valid_from / valid_until | date null | IST dates |
| max_uses | int unsigned null | Total bookings (cancelled ones don't count) |
| first_booking_only | boolean | |
| owner_id | char(36) null → profiles | Referral rewards: only this customer (P9-T02) |
| active | boolean | |
| note | varchar(200) null | Staff note (campaign) |
| created_by | char(36) null → profiles | Null for referral rewards |
| created_at / updated_at | datetime(3) | |

Uses are counted from `bookings.coupon_id` (status ≠ cancelled); `createBooking` locks the coupon row while it counts.

### `plans` (P9-T07, 06 §18.1, ADR-041)
AMC plans staff offer. A sold plan keeps its own snapshot (`customer_plans`, P9-T08), so editing a plan never changes what a buyer paid for.

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| name_en / name_hi | varchar(80) | |
| summary_en / summary_hi | varchar(300) | |
| category_id | char(36) → service_categories | One repair service |
| visits | tinyint unsigned | 1–12, no visit fee each |
| months | tinyint unsigned | 3–24 from the day paid |
| price_paise | int unsigned | ₹1–₹50,000 |
| technician_pay_paise | int unsigned | Per visit, ₹0–₹5,000; `visits × technician_pay_paise ≤ price_paise` |
| active | boolean, default false | |
| sort_order | smallint unsigned, default 0 | |
| created_by | char(36) null → profiles | |
| created_at / updated_at | datetime(3) | |

### `customer_plans` (P9-T08, 06 §18.2)
A plan bought by a customer for one of their addresses, with the plan's terms copied at purchase. `pending` = the Razorpay order is open; `active` once paid (Checkout, webhook, or staff recording UPI / cash); `cancelled` with `paid_at` set = paid, but another plan for that service was already active at that home (refund due, 06 §18.2); `expired` once its `ends_on` has passed (cron `plan-reminders`, P9-T10, 06 §18.4); staff cancelling comes later.

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | The receipt number is `GCP-` + its last 8 characters |
| customer_id | char(36) → profiles | |
| plan_id | char(36) → plans (restrict) | |
| address_id | char(36) → addresses (restrict) | The home the plan is for (soft-deleted addresses keep it) |
| category_id | char(36) → service_categories (restrict) | Snapshot |
| name_en / name_hi | varchar(80) | Snapshot |
| visits / months | tinyint unsigned | Snapshot |
| price_paise / technician_pay_paise | int unsigned | Snapshot |
| status | customer_plan_status: pending, active, expired, cancelled | |
| visits_used | tinyint unsigned, default 0 | +1 when a plan visit is booked (row locked), −1 when it is cancelled before the start OTP (never below 0) (P9-T09, 06 §18.3) |
| starts_on / ends_on | date null | IST days; set when paid |
| visit_reminders_sent | tinyint unsigned, default 0 | Visit reminders handled so far: `k + 1` after visit `k`'s reminder day (sent or not needed) (P9-T10, 06 §18.4) |
| end_reminded_at | datetime(3) null | When "ends soon" was sent (P9-T10) |
| method | customer_plan_method: razorpay, upi, cash | |
| razorpay_order_id | varchar(40) null, index | |
| razorpay_payment_id | varchar(40) null, unique | |
| reference | varchar(40) null | Staff's UPI reference |
| sold_by | char(36) null → profiles | Staff who recorded a phone sale |
| paid_at / created_at | datetime(3) null / datetime(3) | |

Indexes: (customer_id, status), (address_id, category_id, status).

### `referrals` (P9-T02, 06 §17.2)
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| referrer_id | char(36) → profiles | The friend whose code was used |
| referee_id | char(36) → profiles, unique | The new customer: referred once |
| booking_id | char(36) → bookings, unique | The referee's first booking; the row is deleted if it is cancelled |
| status | referral_status | |
| reward_coupon_id | char(36) null → coupons | |
| created_at / rewarded_at | datetime(3) / datetime(3) null | |

Index `(referrer_id, rewarded_at)` for the monthly cap. `profiles.referral_code` varchar(9) ascii unique null (`REF` + 6); cleared when the account is anonymised (P8-T02), and a blocked or deleted customer's code is refused.

### `payments`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| booking_id | char(36) → bookings | |
| amount_paise | int unsigned | |
| method | payment_method | |
| status | payment_txn_status | `created` / `captured` / `failed` / `refunded` |
| collected_by | char(36) null → profiles | Mechanic, for cash/UPI-direct |
| paid_to | payment_payee | Whose account got the money (P3-T10): cash → `mechanic`; UPI-direct → `company` (paid to GharCare's UPI ID, `company_upi_id`) or `mechanic` (their own UPI); Razorpay → `company` (Phase 7). The Phase 7 ledger uses it: money the mechanic holds → they owe the commission; money GharCare holds → GharCare owes the earning |
| razorpay_order_id / razorpay_payment_id | varchar(40) ascii null | Phase 7. Unique on payment_id (idempotency) |
| raw | json null | The last Razorpay facts (P7-T03): event, id, status, method, amount, currency, order id, error code / reason — never contact, email, VPA or card details |
| refunded_paise | int unsigned default 0 | Refunded so far — processed refunds only (P7-T03 `refund.processed`, P7-T08 `refunds`); = `amount_paise` → status `refunded` |
| captured_at | datetime(3) null | When the money was received (P7-T02): the receipt's "Paid on". Cash / UPI rows: the time they were recorded; Razorpay: the verified Checkout result (or the webhook). Null while `created` |
| created_at | datetime(3) | |

Index `(booking_id)`, `(razorpay_order_id)` (P7-T03: webhooks find the row by order). v1 (P3-T07): `completeJob` / `recordPayment` insert one `captured` row for the cash or UPI-direct money the mechanic collected.

### `refunds` (P7-T08)
One row per refund of an online payment (05 §6.4): started by staff on the booking page, or made in Razorpay's dashboard and learnt from the webhook.

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | Sent to Razorpay as the refund's note `gc_refund`, so a webhook finds the row even when the API answer was lost |
| payment_id | char(36) → payments | A `razorpay` payment |
| booking_id | char(36) → bookings | |
| amount_paise | int unsigned | ≥ 1 |
| status | ENUM('requested','pending','processed','failed') | `requested`: saved before the API call · `pending`: Razorpay accepted it · `processed`: the money went back (`refunded_paise` counts it) · `failed`: not made (the API refused or Razorpay's `refund.failed`) |
| razorpay_refund_id | varchar(40) ascii null unique | `rfnd_…` — a refund is applied once |
| reason | varchar(500) null | Staff's reason; null for a dashboard refund |
| error | varchar(60) ascii null | Why it failed (`http_400`, `timeout`, Razorpay's code…) |
| created_by | char(36) null → profiles | The staff member; null = made in Razorpay's dashboard |
| created_at / processed_at | datetime(3) | `processed_at` null until processed |

Indexes `(payment_id)`, `(booking_id)`. What can still be refunded = `amount_paise − refunded_paise − (requested + pending refunds)`. FKs RESTRICT.

### `webhook_events` (P7-T03)
One row per payment-provider webhook handled — the idempotency log (05 §6.3). Written in the same transaction as the change it caused.

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| provider | ENUM('razorpay') | |
| event_id | varchar(64) ascii | `X-Razorpay-Event-Id` (or the body's SHA-256). Unique with `provider` — a repeat is skipped |
| event | varchar(40) ascii | `payment.captured`, `payment.failed`, `refund.processed`, … |
| entity_id | varchar(40) ascii null | `pay_…` / `rfnd_…`. A refund id is applied once |
| booking_id | char(36) null → bookings | When the event matched one of our payments |
| outcome | ENUM('applied','ignored') | `ignored` = nothing changed (unknown event or order, already done, amount mismatch) |
| note | varchar(100) ascii null | A short code for why (`unknown_order`, `amount_mismatch`, `already_captured`, Razorpay's error code…) — never the payload |
| received_at | datetime(3) | |

Index `(event, entity_id)`, `(booking_id)`, `(received_at)`. Kept with the payments (8 years, guides/05 §6).

### `reviews`
One per booking: the customer's rating of the technician (P6-T06, rules in 06 §14).

| Column | Type | Notes |
|---|---|---|
| booking_id | char(36) PK → bookings | One review per booking |
| customer_id | char(36) → profiles | The booking's customer, who wrote it |
| mechanic_id | char(36) → mechanics | The booking's technician, who is rated |
| rating | tinyint unsigned | `CHECK (rating BETWEEN 1 AND 5)` (enforced on MySQL 8.0.16+ and MariaDB) |
| tags | json | Array of tag keys from 06 §14; `[]` when none |
| comment | varchar(500) null | Trimmed; null when empty |
| is_hidden | boolean default false | Staff moderation: hidden reviews don't count and only staff and their author see them |
| created_at / updated_at | datetime(3) | |

Index `(mechanic_id, created_at)` (the technician's list and the rating recompute). FKs RESTRICT.
`submitReview` and `setReviewHidden` recompute `mechanics.rating_avg/rating_count` from the visible rows in the same transaction — this replaces the trigger.

### `mechanic_ledger` (Phase 7, P7-T04)
What GharCare and a **partner** technician owe each other. **Balance = sum of `amount_paise`**: positive → GharCare owes the technician; negative → the technician owes GharCare. In-house technicians (ADR-028) never get entries.

| Column | Type | Notes |
|---|---|---|
| id | uuid | |
| mechanic_id | uuid FK mechanics | |
| booking_id | uuid null FK bookings | Set on job entries |
| payment_id | uuid null FK payments | Set on job entries: the payment that paid the booking |
| entry_type | ledger_entry | See below |
| amount_paise | int (signed) | |
| note | varchar(200) null | Commission: the percent applied (`20%`); payouts: "up to <date>" (P7-T06) |
| reference | varchar(40) ascii null | Payouts: the bank / UPI reference (UTR); unique per partner (P7-T06) |
| created_by | uuid null FK profiles | The staff member who recorded a payout / adjustment |
| created_at | datetime(3) | |

Entries written by `postJobLedger` (`lib/services/ledger.ts`) in the transaction that makes the booking `paid` — `completeJob` / `recordPayment` (cash, UPI) or `settleCaptured` (online, P7-T02/T03):
- `job_earning` **+ total** (the whole amount paid);
- `commission` **− round(total × commission_percent / 100)** (setting read in the transaction; skipped when 0);
- `collected` **− total**, only when the technician kept the money (`payments.paid_to = 'mechanic'`: cash or UPI to their own account).

So an online / UPI-to-GharCare job leaves **+ earning** (GharCare owes it) and a cash job leaves **− commission** (the technician owes it). A coupon job (P9-T01, 06 §17) also gets `discount_credit` **+ discount** and its commission is taken on paid + discount; a job whose paid + discount is 0 writes nothing. A plan visit (P9-T09, 06 §18.3) also gets `plan_visit` **+ the purchase's technician pay** (note = receipt `GCP-…`), even when nothing was paid; no commission on it (not on a cancelled booking's late-fee payment). A scrap pickup (P8-T18, 06 §16) writes one `scrap_margin` **− margin** in `payScrapOffer` (booking id, no payment id). Later: `payout` (money that moved to settle: GharCare paid the technician → −, the technician paid GharCare → +) and `adjustment` (staff, signed, with a note) — P7-T06/T08. Refunds don't change the ledger by themselves; staff add an adjustment when the technician's share should change.

Unique `(payment_id, entry_type)` (a payment is posted once; payouts and adjustments have no payment) and `(mechanic_id, reference)` (a UTR is recorded once per partner). Indexes `(mechanic_id, created_at)` (balance, earnings list), `booking_id`. FKs RESTRICT.

### `invoices` (P7-T07, FR-C-20)
One per paid booking. `issueInvoice` (`lib/services/invoices.ts`) writes it in the transaction that makes the booking `paid`, next to `postJobLedger` (`completeJob` / `recordPayment` / `settleCaptured`). The number never changes and is never reused. A booking paid before invoices existed gets its invoice on the first download (`ensureInvoice`, booking locked).

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | |
| booking_id | char(36) unique → bookings | |
| payment_id | char(36) → payments | The payment that paid the booking |
| number | varchar(32) ascii unique | `GC/INV/<FY>/<seq, 5 digits>`, e.g. `GC/INV/2026-27/00001`. FY = the Indian financial year (1 April – 31 March, IST) of `issued_at` |
| financial_year | char(7) ascii | `2026-27` |
| seq | int unsigned | From `invoice_counters` |
| amount_paise | int unsigned | = the payment's amount |
| details | json | Frozen at issue (zod `invoiceDetails`): seller (`business_name`, `business_address`, `business_gstin`, `support_phone` at that moment), booking code, service name `{en, hi}`, completed at, lines `[{ kind: "inspection" \| "part" \| "labour" \| "repair" \| "late_cancel", label: {en, hi} \| null, text: string \| null, amount_paise }]` (estimate lines: the rate-card name in both languages, else the technician's own text; one `repair` line for the approved amount if the approved estimate's lines can't be found or don't add up to it), payment (method, paid_to, paid_at), `warranty_days` |
| issued_at | datetime(3) | = when the money was received |

The customer's name and address are **not** copied: the PDF reads them from `profiles` and `bookings.address_snapshot` when it is made, so the Phase 8 account-deletion anonymiser covers them (it must also delete the booking's cached PDFs, `invoices/{booking_id}/`, §6). Refunds don't change an invoice (credit notes later, 09 §6.5). Kept 8 years with the payments (guides/05 §6). FKs RESTRICT.

### `invoice_counters` (P7-T07)
`financial_year char(7) PK`, `last_seq int unsigned`. Same one-statement `LAST_INSERT_ID` counter as `booking_code_counters`: the row stays locked until the paying transaction commits, so numbers are consecutive per year without gaps (a payment that rolls back takes its number back too).

### `notifications`
One in-app notification per recipient; it is also the **outbox** for its push copy (P6-T01, sent from P6-T03).

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | UUID v7 |
| user_id | char(36) → profiles | The recipient |
| type | varchar(40) ascii | What happened: a type from 06 §13 (`booking_created`, `offer_sent`, `booking_needs_staff`, `set_offline`…; listed in `lib/notifications/catalog.ts`) |
| title_key / body_key | varchar(100) ascii | Translation keys `notifications.<type>.title` / `.body` (`messages/*.json`), so the text renders in the reader's language when sent and when read |
| params | json | Values for the keys' `{placeholders}` (name, appliance, amount…); `{}` when none |
| booking_id | char(36) null → bookings | The booking it is about; the tap opens it |
| read_at | datetime(3) null | Set when the owner marks it read |
| push_status | push_status, default `pending` | `pending`: not sent yet · `sent`: at least one of the recipient's phones accepted it · `failed`: every phone failed with a retryable answer (the cron tries again) · `skipped`: no push wanted or possible (push off: no VAPID keys; no subscription, or every one was gone; too late: past its TTL) |
| push_attempts | tinyint unsigned, default 0 | Tries so far; the retry cron stops at 5 |
| push_tried_at | datetime(3) null | Last try |
| created_at | datetime(3) | |

Indexes `(user_id, created_at)` (the owner's list, unread count) and `(push_status, created_at)` (the retry cron).
The services that write a `booking_events` row insert the recipients' rows **in the same transaction** (P6-T03). The push goes after commit, so a crash between the two leaves a `pending` row for the cron rather than a lost or doubled message. `set_offline` is about no booking (`booking_id` null).

### `push_subscriptions`
| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | UUID v7 |
| user_id | char(36) → profiles | |
| endpoint | varchar(1024) ascii, unique | The push service URL: https on a known push service only (FCM, Mozilla, Apple, Windows) — the server POSTs to it, so any other host is refused (SSRF guard). Saving an endpoint another account holds moves it to the new owner: one phone, one signed-in user |
| p256dh / auth | varchar(128) / varchar(64) ascii | The browser's keys, base64url (a 65-byte P-256 key / a 16-byte secret) |
| user_agent | varchar(255) null | For the profile's device list and support |
| app | push_app | Which installed app (scope) subscribed: `customer` or `partner` |
| created_at / updated_at | datetime(3) | `updated_at`: last saved by the browser (the app re-saves on start) |
| last_used_at | datetime(3) null | Last successful send (P6-T03); 404 / 410 from the push service deletes the row |

Index `(user_id, updated_at)`. At most **10** per user: saving an 11th drops the least recently saved (bounds the sends per notification).

### `sms_messages` (P6-T10)
The status SMS outbox and log (05 §3.1), and since P9-T05 the WhatsApp booking updates too (05 §3.3). The text is never stored: it is the DLT or WhatsApp template, filled from the booking when it is sent.

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | UUID v7 |
| user_id | char(36) → profiles | The recipient (their phone and language are read when it is sent) |
| booking_id | char(36) null → bookings | Null for the partner welcome |
| template | varchar(40) ascii | `booking_confirmed`, `technician_assigned`, `on_the_way`, `job_completed`, `revisit_approved`, `partner_welcome`; WhatsApp only: `partner_job_assigned`, `partner_job_rescheduled`, `partner_job_cancelled` (P9-T06) |
| channel | enum(`sms`,`whatsapp`), default `sms` | P9-T05 (05 §3.3) |
| fallback_sms | boolean, default false | WhatsApp rows: an SMS goes if MSG91 refuses this one (the customer would have got the SMS) |
| status | sms_status, default `pending` | `pending` · `sent` (MSG91 took it) · `failed` (retry) · `skipped` (SMS or template off, too late, booking cancelled, values missing) |
| attempts | tinyint unsigned, default 0 | The cron stops at 3 |
| tried_at / sent_at | datetime(3) null | |
| provider_ref | varchar(64) ascii null | MSG91's request id |
| error | varchar(100) ascii null | Why the last try failed or was skipped (`http_503`, `network`, `too_late`…) |
| created_at | datetime(3) | |

Indexes `(status, created_at)` (the retry cron) and `(booking_id, created_at)` (a booking's SMS; staff resend guard). Inserted in the transaction that writes the event (`queueSms`); each sent one also writes the staff-only event `sms_sent` (WhatsApp: `whatsapp_sent`).

### `app_settings`
`key varchar(100) PK`, `value json`, `updated_at`. Keys, zod schemas and defaults are defined in code (`lib/settings/registry.ts`); the table stores overrides, and a missing/invalid value falls back to the default. Examples:
`offer_timeout_seconds: 90`, `dispatch_radius_km: 10`, `max_dispatch_attempts: 5`, `dispatch_score_weights: { distance: 0.6, rating: 0.3, acceptance: 0.1, inHouse: 0.2 }` (06 §4 score; P4-T07), `commission_percent: 20`, `late_cancel_fee_paise: 4900`, `warranty_days: 30`, `support_phone: "+91…"`, `support_whatsapp: ""` (empty = same as `support_phone`), `whatsapp_greeting: { en, hi }` (first message from the website's WhatsApp button), `slots_enabled: ["09_12","12_15","15_18"]`, `sms_status_updates_enabled: true` (status SMS to customers push can't reach, P6-T10), `sms_price_paise: 25` (one SMS, for the dashboard's monthly estimate), `whatsapp_status_updates_enabled: false` and `whatsapp_price_paise: 15` (WhatsApp booking updates for opted-in customers and the price of one, P9-T05, 05 §3.3), `whatsapp_partner_updates_enabled: false` (WhatsApp job updates for opted-in technicians, P9-T06), `partner_review_days: 2` (working days the partner status screen says a review usually takes; P3-T04), `late_cancel_fee_next_booking: false` (P7-T08, 06 §7: on = an unpaid late-cancel fee is added to the customer's next booking; off = they pay it online on the cancelled booking), `company_upi_id: ""` (GharCare's UPI ID, e.g. `gharcare@okaxis`; empty = the complete sheet offers no "UPI to GharCare"; P3-T10), `business_name: "GharCare"`, `business_address: ""`, `business_gstin: ""` (the seller block on invoices, P7-T07; the GSTIN only once GharCare is registered — Q6/Q11; empty = no GSTIN line), `slot_capacity_enabled: false` (P9-T04, 06 §3.2: on = a slot with no free technician for that service in the city shows Full), `dispatch_prefer_in_house: true` (in-house technicians first: listed first in the assign picker now, a score bonus in dispatch from P4-T07; ADR-028, P3-T15).
Public pages read the support contact, late-cancel fee and warranty days through `lib/settings/cached.ts` (cache tag `settings`, ≤ 1 h). Whoever changes them in the app expires that tag. Staff edit every key on `/admin/settings` (P4-T10, `saveSettings`); `pnpm db:seed --set key=value` still writes a value from the command line.

### `analytics_events` (ADR-018)
| Column | Type | Notes |
|---|---|---|
| id | bigint unsigned auto_increment PK | |
| anon_id | varchar(40) | Random id in localStorage (not a fingerprint). There is no user id (dropped by P8-T19): the privacy policy says these rows hold no personal data |
| event | varchar(40) | Allow-listed names: `service_viewed`, `booking_step_viewed`, `booking_confirmed`, `booking_abandoned`, `maps_lookup_failed`, `address_pin_set` (P4-T03), `push_enabled`, `install_prompt_shown`, `app_installed`, `payment_started`, `payment_succeeded`, `banner_clicked` (AC-T13: props `banner` = the banner's id, the one UUID a prop may hold, and `surface` = its placement), … |
| props | json | Non-personal only: `{ "step": 2, "service": "ac-repair", "city": "Begusarai", "locale": "en" }` — never phone, name, address or exact coordinates. Allowed keys: `path`, `locale`, `step`, `service`, `city`, `surface`, `source`, `outcome`, `method`, `photos`, `standalone`, `banner`, `popup`, `query_length` (P4-T03: the length of a failed map search, never its text) |
| created_at | datetime(3) | |

Insert only via the `/api/events` route (server, validated against the allow-list, rate-limited; it doesn't read the session). Admin read. Retention 180 days (`data-retention`, §7).

### `funnel_daily` and `report_rollups` (P8-T14, 09 §6.7)
Summary tables for the funnel report, written only by `lib/services/reports.ts` (`rollupFunnel`, cron `report-rollup`); read by staff with `reports.view`.
- `funnel_daily`: `day date` (IST), `service varchar(80)`, `city varchar(80)` ('' = unknown), `source varchar(80)` (''), `locale varchar(8)` (''), `viewed`, `step1`, `step2`, `step3`, `confirmed` (int unsigned: visitor-days that reached that stage). PK `(day, service, city, source, locale)`. A day is rebuilt whole (delete + insert in one transaction).
- `report_rollups`: `report varchar(40)` (`funnel`), `day date`, `refreshed_at datetime(3)`. PK `(report, day)`. Says which days are built and when.

**Booking funnel (P2-T15, FR-D-15)** — sent by `web/lib/analytics/funnel.ts`:

| Event | Sent when | Props |
|---|---|---|
| `service_viewed` | Public service page `/services/[slug]` opens | `service`, `locale`, `source` |
| `booking_step_viewed` | Each visit to wizard step 1, 2, 3 (going back counts again) | + `step`; + `city` from step 3 (the chosen address) |
| `booking_confirmed` | The booking is created | `step: 3`, `city`, `photos` |
| `booking_abandoned` | The wizard is left without confirming (best effort): `outcome: "left"` = navigated elsewhere in the app; `"closed"` = tab closed or reloaded (sent from `pagehide`) | the last `step` seen, `city` if known |

- **`source`** is the entry channel for the browser-tab session, fixed by the first page opened (kept in `sessionStorage`, so it survives the login redirect).
  - It is `utm_source` cleaned to a short slug if present. Otherwise it comes from the referrer site: `google`, `bing`, `whatsapp`, `facebook`, `instagram`, `youtube`, `twitter`, `other`, or `internal`.
  - With no referrer it is `pwa` for an installed-app launch, otherwise `direct`.
  - `page_view` carries it too.
- `analytics_events.source` is not the same thing as `bookings.source` (app / phone / whatsapp / walk_in), which says who created the booking.

### `admin_audit_log`
`id bigint unsigned auto_increment`, `admin_id`, `action`, `target_table`, `target_id varchar(36)`, `payload json`, `created_at`. Written by every admin service function, in the same transaction. Writer: `lib/services/audit.ts` `writeAudit(tx, actor, entry)` (no-op for non-staff actors). Actions so far: `booking.cancel` (payload: from status, reason), `setting.update` (target id = key, payload: value), `booking.assign` / `booking.reassign` / `booking.unassign` / `booking.note` (P2-T10), `booking.offer` (staff offer from the dispatch queue, AC-T04; payload: `mechanicId`, `offerId`), `category.create` (payload: `after`) / `category.update` (payload: `before` / `after` of the changed fields only), `booking.create` (assisted booking, P2-T14; payload: `source`, `customerId`, `newCustomer`, `newAddress`), `mechanic.approve` / `mechanic.reject` (payload: `reason`, `rejectDocs`) / `mechanic.suspend` / `mechanic.reinstate` (payload: `from`, `reason`) (P3-T01), `mechanic.onboard` (payload: `newAccount`) / `mechanic.assisted_edit` (payload: `step`, `fields` or `docType`) / `mechanic.assisted_submit` (P3-T14), `store.create` / `store.update` and `mechanic.create_in_house` (payload: `storeId`, `categoryIds`, `newAccount`) (P3-T15), `admin.grant` (written by `pnpm db:seed --admin`; admin id = the new admin). Indexes: `created_at`, `(admin_id, id)`, `(target_table, target_id)`. Rows are kept 3 years, then deleted (`data-retention`, §7).

### `complaints` (P8-T03, 06 §15)
`id`, `booking_id` (unique: one per booking, → bookings), `raised_by` (→ profiles, the customer), `mechanic_id null` (the booking's technician when raised, → profiles on delete set null), `city null` (the booking's, for staff scope; null = every scope, like a lead without a city), `category complaint_category`, `description varchar(1000)` (emptied on erasure), `photo_file_ids json` (≤ 3 `files` ids, kind `complaint_photo`), `status complaint_status` (`open` | `in_progress` | `resolved`), `assignee_id null`, `resolution_note varchar(1000) null`, `resolved_by null`, `resolved_at null`, timestamps. Indexes `(status, created_at)`, `(mechanic_id, created_at)`, `raised_by`.

### `complaint_events` (P8-T03)
`id bigint auto_increment`, `complaint_id` (→ complaints, cascade), `actor_id null` (→ profiles, set null), `event complaint_event`, `from_status null`, `to_status null`, `note varchar(1000) null` (internal notes, reopen reasons, the resolution note), `created_at`. Index `(complaint_id, id)`. The customer's timeline shows only `raised`, `started` and `resolved`.

---

## 3a. Access rules (enforced in `web/lib/data/*`)

The browser never talks to MySQL. Every Server Component, Server Action and route handler goes through `web/lib/data/*` (reads) or `web/lib/services/*` (writes), which take the session from `requireSession()` and check role, ownership and staff permission + city (`hasPermission(perm, city)`, ADR-021) **before** querying. Staff city scope filters bookings by `bookings.city`. Tables not listed are server-only: services write them, staff read them with the matching permission. Each rule has a test (`pnpm test:db`, one case per role).

| Table | Read | Write |
|---|---|---|
| `profiles` | Own row. Staff (`customer.view`). Mechanics see a customer's name only through booking-scoped reads (`getBookingForMechanic`); the customer's phone, and for the customer their technician's phone (`getBookingForCustomer`), only inside the NFR-S-05 window | Own row, except `role` (only `setRole`, once) and `phone` (copied from auth) |
| `addresses` | Owner. Staff (`customer.view`) | Owner |
| `service_categories` | Everyone (anon too): active rows. Staff: all | Staff (`catalog.edit`) |
| `service_areas` / `stores` / `service_pincodes` | Everyone (active rows; areas via `isServiceable`, PINs via the PIN check) | Staff (`areas.edit`, in their cities) |
| `mechanics` | Own row. Customers: `mechanicPublic` subset, only for their assigned bookings. Staff (`partner.view`) | Own profile fields only (not `status`, `rating_*`, `employment_type`, `store_id`). Everything else via services |
| `mechanic_documents` | Own documents. Staff (`partner.view`). Files only via `/api/files/{id}` | Mechanic inserts own; staff (`partner.approve`) update status/note |
| `mechanic_locations` | Staff (live map); dispatch service | `updateMechanicLocation` only |
| `booking_live_location` | Booking's customer, assigned mechanic, staff (`booking.view`, city) — the point only while `on_the_way`/`arrived` (`getJourneyLocation`, P5-T01); anyone else is told "not found" | Assigned mechanic via `shareJourneyLocation`, only while `on_the_way`/`arrived` |
| `booking_routes` | The same people as `booking_live_location`, through `getJourneyRoute` (the route only while `on_the_way`) | Only `getJourneyRoute` (any of those readers may cause the Directions call; the server decides when) |
| `bookings` | Customer: own. Mechanic: `mechanic_id` = them. Staff (`booking.view`, city). **Anyone with the booking ID + the customer's phone** (`/track`, P6-T11, `lib/data/public-tracking.ts` `trackBooking`): status, day + slot, the technician's first name and an ETA band only — rate-limited | **Service functions only** — no direct insert/update/delete |
| `booking_otps` | Booking's customer only (to show the code), while `assigned` / `on_the_way` / `arrived` and unused. The mechanic **never** reads it; they verify through `verifyStartOtp` | Service functions only |
| `booking_offers` | Mechanic: own offers. The partner app reads only the live one (`getOpenOfferForMechanic`, P4-T08): service, area and city (not the exact address), distance, date + slot, inspection fee and time left. Never the customer's name, phone or exact address before accepting. Staff (`booking.view`) | Service functions only |
| `chat_blocks` | The person who made it: their own (`lib/data/chat-blocks.ts`). Staff: on the booking page and in the assign list (`booking.view` / `booking.assign`, city). The other side is never told | `setChatBlock` / `removeOwnChatBlock` only (P9-T14) |
| `booking_events` | Customer and mechanic of the booking: events not in the internal list. Staff: all | Insert inside services only; nobody updates/deletes |
| `booking_photos` / `estimates` / `payments` | Booking parties + staff (`booking.view`; payments also `payment.view`) | Photos: booking's customer/mechanic. Estimates/payments: services only |
| `refunds` | Staff (`payment.view`, the booking's city) on the booking page. The customer sees only amounts and states on their receipt (pending / processed), never the reason or who | `startRefund` (staff, `payment.refund`) and the Razorpay webhook (P7-T08) |
| `invoices` | The booking's customer; staff (`payment.view`, the booking's city). The PDF only through `GET /api/bookings/{id}/invoice` (§6); anyone else gets 404 | `issueInvoice` inside the paying transaction; `ensureInvoice` for a paid booking without one (P7-T07) |
| `reviews` | Its author (the booking's customer). The rated technician: their visible reviews (not hidden), without the customer's phone. Staff (`partner.view`): all. Nobody else in v1 (no public reviews) | `submitReview` (the booking's customer) and `setReviewHidden` (staff) only (06 §14) |
| `notifications` / `push_subscriptions` | Own (`lib/data/notifications.ts`) | Own: mark read; subscribe / unsubscribe. New notifications: `notifyBookingEvent` / `queueNotifications` (`lib/services/notify.ts`) only, inside the transaction that writes the booking event (06 §13). The push sender and its cron update the `push_*` columns and delete gone subscriptions |
| `analytics_events` | Staff (`reports.view`) | `/api/events` only |
| `admin_audit_log` | Staff (`audit.view`) | Insert inside admin services only |
| `staff_members` / `role_permissions` | Own row (read by `getSession()` to build the actor). Staff (`staff.manage`) | `role_permissions`: migrations only. `staff_members`: `staff.manage` (AC-T17's Staff page); until then `pnpm db:seed --admin` |
| `files` | By `kind`: see §6 | Upload route only |

## 4. Service functions (`web/lib/services/*`) — the only way to change important state

Common rules for every function:
- Signature `fn(actor, input)`. `actor` comes from the session, never from the client. `input` is zod-validated.
- Runs in **one `db.transaction`**: lock the rows it changes with `SELECT … FOR UPDATE` (Drizzle `.for('update')`), validate the state machine (`assertTransition(from, to)`), write, insert the `booking_events` row (and `admin_audit_log` for staff actions), return the updated row.
- **Lock order:** booking → its child row (offer / estimate / OTP) → mechanic. Always in this order, to avoid deadlocks. On deadlock or lock-wait timeout, retry once.
- No network calls inside the transaction. The `notifications` rows are written inside it (06 §13); the push goes after commit (`afterCommit` hooks run by `withTxRetry`, 05 §5), and SMS likewise (P6-T10).

| Function (inputs) | Caller | Checks | Locks (`FOR UPDATE`) | Writes (same transaction) |
|---|---|---|---|---|
| `setRole(role)` | new user | `profiles.role` is null; role ∈ customer/mechanic (admin is never self-assignable); `mechanic` only while `partner_signups_enabled` (`PARTNER_SIGNUPS_PAUSED`, AC-T07) | profile | `profiles.role`; `mechanics` row (`draft`) for mechanics |
| `isServiceable(lat, lng)` | anyone | Inside an active `service_areas` circle: haversine ≤ `radius_km` (+ 1 m, so a point on the edge is inside). The active rows are a handful, so they are read and checked in code (no SQL bounding box needed); `lib/areas/rules.ts` `inAnyArea` is the pure part, shared with booking step 2 | — (read) | — |
| `createBooking(categoryId, addressId, scheduledDate, timeSlot, issueTags, issueNote, clientRequestId)` | customer | Own address, serviceable (P4-T05: a pinned address by `isServiceable` on its pin; one without a pin by its city having an active area — also for `adminCreateBooking`; else `AREA_NOT_SERVICEABLE`), category active, slot enabled and in the future, room in the slot while `slot_capacity_enabled` (`SLOT_FULL`, 06 §3.2; not for `adminCreateBooking`), rate limit; same `clientRequestId` → return the existing booking | customer's `profiles` row (serializes their bookings for the rate limit + idempotency) → `booking_code_counters` row | `bookings` (fee + address snapshot, `dispatch_retry_at` = now), `booking_otps`, event `created`; after commit `advanceDispatch`. P9-T09 (06 §18.3, also `adminCreateBooking`): `customerPlanId` → that `customer_plans` row locked last and checked (`PLAN_NOT_USABLE`, `PLAN_NO_VISITS`, `PLAN_AFTER_END`, `PLAN_WITH_COUPON`), fee 0, `visits_used` + 1. P7-T08, with `late_cancel_fee_next_booking` on (also `adminCreateBooking`): the customer's unpaid, uncarried late-cancel fees are added (`cancellation_fee_paise`, `total_due_paise`), those bookings locked and marked `fee_carried_to` with an event `fee_carried` |
| `cancelBooking(bookingId, reason)` | customer / admin (`booking.cancel`) | Owner or staff in city; not `completed`/`cancelled`; cancellation policy → fee | booking → customer_plans (P9-T09) | `bookings` (cancelled, fee — plus any fee it had carried over, P7-T08 — `cancelled_by`, `cancelled_at`), open offer → `withdrawn`, delete `booking_live_location` and `booking_routes`, event (+ audit). A plan visit not started (`started_at` empty) gives the visit back: `customer_plans.visits_used` − 1 (P9-T09) |
| `sendChatMessage(bookingId, { text, clientId })` (P9-T11, 06 §19) | customer / technician | Booking's customer or current technician (else `NOT_FOUND`); `chatOpen` (`CHAT_CLOSED`); not blocked / suspended (`FORBIDDEN`); 20 a minute per sender per booking (`RATE_LIMITED`), 500 per booking (`LIMIT_REACHED`); same `clientId` → the stored message | booking | `booking_messages`; the other party's `chat_message` / `job_chat_message` notification (one unread row per booking, `messageId` in its params) |
| `sendChatPhoto(bookingId, { text, clientId }, bytes)` (P9-T12, 06 §19.4) | customer / technician | The bytes first (`VALIDATION` / `FILE_TOO_LARGE` / `FILE_TYPE_NOT_ALLOWED`: WebP/JPEG ≤ 400 KB, sides 1–1600 px); party, client id and `chatOpen` before the file is written; then every `sendChatMessage` check and 20 photos per booking (`LIMIT_REACHED`); text optional | booking | the file at `chat-photos/{booking_id}/`, `files` (kind `chat_photo`), `booking_messages` with `photo_file_id` / size; the same notice. A failed transaction or a reused client id removes the written file |
| `reportChatMessage(bookingId, { messageId, reason })` (P9-T13, 06 §19.5) | customer / technician | May read the message, it is the other side's, not hidden or deleted (else `NOT_FOUND`); reason ∈ `chat_report_reason` (`VALIDATION`); already reported → nothing changes | booking | `booking_messages.reported_at`, `report_reason` |
| `setChatBlock(bookingId, { blocked, assignedAt })` — `lib/services/chat-block.ts` (P9-T14, 06 §19.6) | customer / technician | May read the chat (else `NOT_FOUND`); a technician is assigned, and for the customer the one their page shows (`assignedAt` = `bookings.assigned_at`, else `NOT_FOUND`); done before → nothing changes | booking | `chat_blocks`: the row inserted or deleted. Answers `{ open, blockedByMe }` |
| `removeOwnChatBlock(id)` — same file (P9-T14) | customer / technician | The caller made it; for any other id nothing changes | — (one delete) | `chat_blocks`: the row deleted |
| `openBookingChat(bookingId)` — `lib/services/chat-moderation.ts` (P9-T13) | staff (`booking.view`, the booking's city) | Else `FORBIDDEN` / `NOT_FOUND` | booking | One audit `chat.view` per staff member, booking and India day; answers every message |
| `hideChatMessage(bookingId, messageId, reason)` / `showChatMessage(bookingId, messageId)` / `checkChatReport(bookingId, messageId)` — same file (P9-T13) | staff (`chat.moderate`, the booking's city) | Reason 5–200 characters (`VALIDATION`); another booking's or a deleted message `NOT_FOUND`; done before → nothing changes | booking | `booking_messages` (`hidden_*`, `report_checked_*`, `changed_at`), the text in the recipient's chat notification, audit `chat.hide` / `chat.unhide` / `chat.report_check` |
| `cleanUpChats()` — `lib/services/chat-cleanup.ts` (P9-T13) | system (cron `/api/cron/chat-cleanup`) | Bookings completed / cancelled ≥ 180 days ago with messages, by id, within 60 s | booking, one transaction each | The folder `chat-photos/{booking_id}/` removed first; then `booking_messages`, their `files`, `booking_chat_reads` and the booking's chat notifications deleted. Answers `{ bookings, messages, photos }` |
| `deleteOldData()` — `lib/services/retention.ts` (P8-T19) | system (cron `/api/cron/data-retention`) | What is past its time in guides/05 §6 and no other job deletes (§7) | photos: booking, one transaction each; the rest: batches of 1000 rows | `booking_photos` + `files` + the folder on disk, `analytics_events`, `booking_events.payload.distanceM`, `booking_offers.distance_m`, `offer_sent` notifications, `admin_audit_log`, expired `session` rows, old `rate_limit` rows |
| `rescheduleBooking(bookingId, date, slot)` | customer | Owner; status before `on_the_way`; slot valid; room in the slot while `slot_capacity_enabled` (`SLOT_FULL`, 06 §3.2) | booking | `bookings` date/slot, event |
| `findNearbyMechanics(lat, lng, categoryId, radiusM)` | system (internal) | Approved, online, has skill, fresh location, within own `service_radius_km`, no chat block with the customer (P9-T14). Bounding box on `mechanic_locations (lat, lng)`, then haversine ≤ radius, ordered by distance then rating | — (read) | — |
| `advanceDispatch(bookingId)` — `lib/services/dispatch.ts` (P4-T07; the old name `dispatchNextOffer` is one round of it) | system: after `createBooking` / `adminCreateBooking` commit, status poll, cron sweep | Expires an overdue open offer first. Then, if `pending`, no open offer, a pin, and `dispatch_attempts` < max: one round (06 §4 rules) | booking | Offer expired (event `offer_expired`); then `booking_offers` (`offered`, `distance_m`, `expires_at` = now + `offer_timeout_seconds`) + event `offer_sent` (payload `offerId`, `mechanicId`, `distanceM`, `score`), or event `dispatch_no_candidates` + `dispatch_retry_at` = now + 2 min; `dispatch_attempts` + 1. Max reached with no open offer → event `dispatch_exhausted` |
| `respondOffer(offerId, accept)` — same file | mechanic | Own offer (else `NOT_FOUND`), still `offered`, `expires_at` > now, booking still `pending` (first valid accept wins; else `OFFER_NO_LONGER_AVAILABLE`, after expiring an overdue offer and running the next round). Accept: still approved, free in that slot and no chat block with the customer (P9-T14), else the offer is withdrawn, next round, `OFFER_NO_LONGER_AVAILABLE` | booking → offer → mechanic | Accept: offer `accepted` + `responded_at`, booking `assigned` + `mechanic_id` + `assigned_at`, event `assigned` (actor mechanic). Reject: offer `rejected`, event `offer_rejected`, then the next round in the same transaction |
| `runDispatchSweep()` — same file | system (cron `/api/cron/dispatch`) | Bookings with an overdue open offer, and `pending` bookings with a pin, no open offer, `dispatch_attempts` < max and `dispatch_retry_at` ≤ now; up to 100 of each kind per run, within 60 s | per booking (`advanceDispatch`) | As `advanceDispatch`; answers `{ advanced }` |
| `restartFutureDispatch()` — same file (P4-T10) | system (cron `/api/cron/dispatch-future`, 8 AM IST) | `pending` bookings with a pin, scheduled today or later, no open offer, `dispatch_attempts` ≥ max; up to 100 per run, within 60 s | per booking | `dispatch_attempts` = 0, `dispatch_cycle_at` = now, `dispatch_retry_at` = now, event `dispatch_restarted` (staff only, payload `reason: "daily"`); then one round each. Answers `{ restarted }` |
| `alertUnassignedBookings()` — `lib/services/alerts.ts` (P4-T10) | system (cron `/api/cron/unassigned-alert`) | `pending` bookings that need staff (03 §7) without an `unassigned_alert` event yet; up to 200 per run | — (insert-only; the event check makes a second run a no-op) | Event `unassigned_alert` (staff only, payload `reason`: `no_pin` / `exhausted` / `waiting`). Each new alert also notifies every admin (`booking_needs_staff`, 06 §13). Answers `{ alerted }` |
| `sendBookingReminders()` — `lib/services/reminders.ts` (P6-T05) | system (cron `/api/cron/booking-reminders`) | `assigned` bookings in the slot that is due (03 §7) without that marker for their day and slot; up to 200 of each kind per run | booking (re-checked under the lock) | Event `slot_reminder` (payload `date`, `slot`) or `not_started_alert` (+ `minutesLate`), both staff only, and their notifications (06 §13). Answers `{ reminded, alerted }` |
| `notifyBookingEvent(tx, { bookingId, event, actor, payload })` / `queueNotifications(tx, drafts)` — `lib/services/notify.ts` (P6-T03) | the services in this table, inside their own transaction | Recipients and text per 06 §13 (`lib/notifications/rules.ts`); other events add nothing | — (inside the caller's locks) | `notifications` rows (`push_status = pending`), and the after-commit push |
| `retryPendingPushes()` — same file (P6-T03) | system (cron `/api/cron/send-pending-push`) | Rows `pending` / `failed`, 1 min – 12 h old, fewer than 5 tries, not tried in the last 2 min; up to 200 | — (each try is claimed by a conditional update on `push_attempts`) | `push_status`, `push_attempts`, `push_tried_at`; `push_subscriptions.last_used_at`; deletes subscriptions that answer 404/410. Answers `{ sent, failed, skipped }` |
| `saveSettings(changes)` — `lib/services/settings.ts` (P4-T10) | admin | Each key known and valid for its registry schema; cross-field rules on the merged result (late-cancel fee ≤ smallest active inspection fee; distance + rating + acceptance weights > 0); each changed key's stored value still equals the value the form loaded (else `SETTINGS_CHANGED` with the keys) | `app_settings` rows of the changed keys | `app_settings` upserts, one audit row per key (`setting.update`, before/after), all in one transaction. The action then expires the `settings` cache tag |
| `advanceOwnOverdueOffers()` — same file (P4-T08) | mechanic (the offer poll) | Their own `offered` rows past `expires_at` | per booking (`advanceDispatch`) | As `advanceDispatch`: the offer expires and the next round runs, so the next mechanic is asked within one poll |
| `adminAssign(bookingId, mechanicId, overrideReason?)` / `adminUnassign(bookingId, reason?)` | admin (`booking.assign`) | Staff in city; mechanic approved. Skill and "free in that slot" are checked too; an override reason lets staff skip those two (06 §2). Assign/reassign while `pending`/`assigned`; unassign only from `assigned` (the state machine has no way back from `on_the_way`) | booking → mechanic | `bookings` (`mechanic_id`, `assigned_at`, status), open offer → `withdrawn` (Phase 4), event `assigned`/`reassigned`/`unassigned` + audit |
| `addBookingNote(bookingId, text)` | admin | Staff; 1–1000 chars | booking | Internal event `note` (`payload.text`) + audit |
| `setOnline(isOnline)` — `lib/services/mechanics.ts` | mechanic | Going online: status `approved` (else `MECHANIC_NOT_APPROVED`). Going offline: always allowed (P3-T06) | mechanic | `mechanics.is_online`; `online_since` = now when going online (also when already online), null when going offline (P4-T06) |
| `setWeeklySchedule(off)` — `lib/services/mechanics.ts` (P9-T03, 06 §3.1) | mechanic | Status `approved` (else `MECHANIC_NOT_APPROVED`); `off` = up to 28 distinct `weekday:slot` pairs (weekday 0–6, a known slot; else `VALIDATION`); at least one enabled slot stays on in the week (`SCHEDULE_EMPTY`) | mechanic | Replaces `mechanic_weekly_off` (delete + insert). No audit (their own setting) |
| `updateMechanicLocation(lat, lng, heading, accuracy)` — `lib/services/locations.ts` | mechanic | Coordinates inside India's box (lat 6–37.5, lng 68–97.5), heading 0–359, accuracy ≥ 0 (else `VALIDATION`). Not approved or offline → nothing saved, answer `{ saved: false, online: false }` (the app stops sending). Row younger than 30 s or accuracy > 1000 m → `{ saved: false, online: true }` | mechanic (shared with `setOnline`, so a fix can't land after going offline) | Upsert `mechanic_locations` (at most every 30 s). No audit (not a staff action) |
| `shareJourneyLocation(bookingId, { lat, lng, heading, speed, accuracy })` — `lib/services/tracking.ts` (P5-T01) | mechanic (else `FORBIDDEN`) | The booking's assigned mechanic (else `NOT_FOUND`). Coordinates and heading as above, speed (m/s) and accuracy ≥ 0 (else `VALIDATION`). Status not `on_the_way`/`arrived` → nothing saved, answer `{ saved: false, status }` (the app stops). Accuracy worse than 100 m, or the saved point younger than 5 s → `{ saved: false, status }` | booking (locked, so `verifyStartOtp` / `cancelBooking` can't delete the row in between) | Upsert `booking_live_location` with the server's time → `{ saved: true, status }`. After commit the same fix goes to `updateMechanicLocation` (its own 30 s and online rules), so a journey keeps the last-known position fresh. No audit |
| `purgeLiveLocations()` — `lib/services/tracking.ts` (P5-T01) | system (cron) | — | — | Deletes `booking_live_location` and `booking_routes` rows whose booking is no longer `on_the_way`/`arrived` (a safety net; the services delete them) |
| `getJourneyRoute(bookingId)` — `lib/services/routes.ts` (P5-T04) | customer / mechanic / staff | Like `getJourneyLocation` (else `NOT_FOUND`). Not `on_the_way`, no home pin, or no live point yet → `{ status, route: <cached or null> }` without a call | — (a conditional `UPDATE` claims the call) | When `directionsDue` (07 §4: first call; off the route by > 500 m after 1 min; every 5 min; ≤ 6 per booking) and maps are configured: claim the call, ask the provider for a two-wheeler route from the live point to the home pin, save it. A failed call still counts. Answers `{ status, route: { path, steps, distanceM, durationS, fetchedAt } \| null }`. No audit |
| `setStaleMechanicsOffline(now)` — `lib/services/locations.ts` | system (cron) | Online mechanics whose `online_since` and last location are both older than 20 min (or missing); up to 2,000 per run. Each one is re-checked under its row lock, so a fix that arrives meanwhile wins | mechanic (one transaction each) | `is_online` = false, `online_since` = null, and a `set_offline` notification (P6-T03); then deletes `mechanic_locations` rows of offline mechanics older than 24 h |
| `startJourney(bookingId)` — `lib/services/jobs.ts` (P3-T07; errors as in 06 §2) | mechanic | Assigned to them; mechanic `approved`; status `assigned`; now ≥ slot start − 2 h (`NOT_ALLOWED`) | booking | assigned → on_the_way, `journey_started_at`, event `journey_started` |
| `markArrived(bookingId, position?)` | mechanic | Assigned to them; status `on_the_way`; `position` = `{lat, lng}` from the phone, optional | booking | on_the_way → arrived, `arrived_at`, event `arrived` with `distanceM` (null without a position); > 300 m → `location_mismatch` flag + `flagged` event |
| `verifyStartOtp(bookingId, otp)` | mechanic | Assigned to them; status `arrived`; 4 digits (`VALIDATION`); `attempts` < 5 (`OTP_LOCKED`); constant-time compare | booking → OTP | Wrong: `attempts`+1, event `otp_failed`, committed, then `OTP_INVALID` (`OTP_LOCKED` on the 5th). Right: `verified_at`, arrived → inspecting, `started_at`, delete `booking_live_location` and `booking_routes`, event `otp_verified` |
| `submitEstimate(bookingId, {items, note})` | mechanic | Assigned; status `inspecting`; no pending estimate; items per 06 §6 (`ESTIMATE_INVALID`); total computed here; item above the rate-card max → flag `estimate_out_of_range` (not blocked) | booking | `estimates` (`pending`), inspecting → estimate_sent, `flags` (+ `flagged` event), event `estimate_submitted` |
| `reviseEstimate(bookingId)` | mechanic | Assigned; status `estimate_sent` | booking → estimate | Pending estimate → `rejected` (superseded, `responded_at` stays null), estimate_sent → inspecting, event `estimate_revised` |
| `respondEstimate(estimateId, approve, reason?)` | customer | Owner; booking `estimate_sent`; estimate `pending` (a superseded one → `INVALID_TRANSITION`); reason ≤ 500 chars | booking → estimate | Approve: → in_repair, `approved_estimate_paise`, `total_due_paise` = fee + estimate + cancellation fee. Reject: → completed, `completed_at`, `total_due_paise` = fee (+ cancellation fee), mechanic `jobs_completed`+1. Estimate status + `responded_at`, event `estimate_approved` / `estimate_rejected` (+ reason) |
| `completeJob(bookingId, paymentMethod, amountPaise, paidTo?)` | mechanic | Assigned; status `in_repair`; method `cash`/`upi_direct`, or `razorpay` while online payments are on (`PAYMENTS_OFF`; P7-T02: no `payments` row, `payment_status` stays unpaid) (`VALIDATION`); amount = `total_due_paise` (`PAYMENT_MISMATCH`); `paidTo` `mechanic` (default) or `company` — `company` only with `upi_direct` and only while `company_upi_id` is set (`VALIDATION`). In-house technicians take no UPI to their own account: `upi_direct` + `mechanic` → `VALIDATION` (P3-T15) | booking → mechanic | in_repair → completed, `completed_at`, `payment_status` = paid, `payments` row (`captured`, `collected_by`, `paid_to`), `jobs_completed`+1, event `completed` |
| `finishPlanVisit(bookingId, paymentMethod, amountPaise, paidTo?)` — `lib/services/jobs.ts` (P9-T09, 06 §18.3) | mechanic | Assigned; status `inspecting`; a plan visit (`customer_plan_id` set) else `INVALID_TRANSITION`; method `cash`/`upi_direct` (not online); amount = `total_due_paise` (`PAYMENT_MISMATCH`); `paidTo` as for `completeJob` | booking → mechanic | inspecting → completed, `completed_at`, `payment_status` = paid, `payments` row, ledger (incl. `plan_visit`), invoice, `jobs_completed`+1, event `completed` (`planVisit: true`) |
| `recordPayment(bookingId, paymentMethod, amountPaise, paidTo?)` | mechanic | Assigned; status `completed` (else `INVALID_TRANSITION`); `payment_status` unpaid (else `NOT_ALLOWED`); method (`cash`/`upi_direct`), amount and `paidTo` as `completeJob` | booking | `payments` row, `payment_status` = paid, event `payment_recorded` (no status change) |
| `recordPayout({mechanicId, until, amountPaise, reference})` — `lib/services/payouts.ts` (P7-T06, 09 §6.5) | admin (`payout.manage`) | Partner in the staff's cities (`NOT_FOUND`); `until` a past or today IST date; due at the cut-off ≠ 0 (`NOT_ALLOWED`); amount 1 – |due| paise (`VALIDATION` / `PAYOUT_TOO_MUCH`); reference 4–40 `[A-Za-z0-9_-]`, new for this partner (`PAYOUT_REFERENCE_USED`) | mechanic | `payout` ledger entry (−amount GharCare paid / +amount partner paid), audit `payout.record` |
| `issueInvoice(tx, booking, payment, now)` — `lib/services/invoices.ts` (P7-T07) | the paying transaction (`completeJob`, `recordPayment`, `settleCaptured`) | The booking has no invoice yet (unique `booking_id`); details from the booking, its approved estimate, the category and the settings, checked by the `invoiceDetails` schema | (booking already locked) `invoice_counters` row of the FY | `invoices` row |
| `ensureInvoice(bookingId)` — same file | `GET /api/bookings/{id}/invoice`, after the read check | Paid (or refunded) booking with a captured payment and no invoice — one paid before P7-T07 (`NOT_FOUND` otherwise) | booking | `invoices` row, issued now |
| `startRefund(paymentId, { amountPaise, reason })` — `lib/services/refunds.ts` (P7-T08, 05 §6.4) | admin (`payment.refund`) | Online payments on (`PAYMENTS_OFF`); the payment's booking in the staff's cities (`NOT_FOUND`); a `captured` Razorpay payment with its payment id (`NOT_ALLOWED`); reason 5–500 chars and amount whole paise ≥ ₹1, Razorpay's minimum (`VALIDATION`); amount ≤ what can still be refunded (`REFUND_TOO_MUCH`) | booking → payment | `refunds` row `requested` + audit `payment.refund` (one transaction) → Razorpay refund (no lock held) → row `pending` + staff-only event `refund_started`, or applied at once when Razorpay says `processed` (as the webhook), or `failed` + staff-only `refund_failed` and `PAYMENT_PROVIDER_ERROR` (`REFUND_UNSURE` after a timeout / network error: check Razorpay's dashboard first) |
| `waiveCancellationFee(bookingId, reason)` — same file (P7-T08, 06 §7) | admin (`payment.refund`) | In the staff's cities (`NOT_FOUND`); `cancelled`, unpaid, fee > 0, not carried (`NOT_ALLOWED`); reason 5–500 chars | booking | `cancellation_fee_paise` = `total_due_paise` = 0; staff-only event `fee_waived` (amount, reason); audit `booking.fee_waive` |
| `startOnlinePayment(bookingId)` — `lib/services/online-payments.ts` (P7-T02, 05 §6.2) | customer | Online payments on (`PAYMENTS_OFF`); owner (`NOT_FOUND`); status `completed`, or `cancelled` with a late-cancel fee that wasn't carried while `late_cancel_fee_next_booking` is off (P7-T08) (`INVALID_TRANSITION`); unpaid (`ALREADY_PAID`); total due ₹1 – ₹5,00,000 (`VALIDATION`). Razorpay order failed → `PAYMENT_PROVIDER_ERROR` | booking (after the API call, re-checked) | Reuses the newest `created` row with the same amount younger than 12 h, else a new Razorpay order + `payments` row (`created`, `razorpay`, `company`, `razorpay_order_id`). Answers key id, order id, amount, booking code, name + phone to prefill |
| `confirmOnlinePayment(bookingId, { orderId, paymentId, signature })` | customer | Online payments on; ids well-formed (`VALIDATION`); signature valid and the order one of this booking's rows (`PAYMENT_INVALID`); owner | booking → payment row | Row → `captured` (`razorpay_payment_id`, `captured_at`); unpaid booking with the same total → `paid` + event `payment_recorded` (actor customer, notifies the technician); already paid → flag `double_payment`, amount ≠ total → `payment_mismatch` (+ `flagged` events). The same payment id again → no change |
| `submitReview(bookingId, { rating, tags, comment })` — `lib/services/reviews.ts` (P6-T06) | customer | Owner (else `NOT_FOUND`); booking `completed` (else `NOT_ALLOWED`); within 30 days of `completed_at` (else `REVIEW_WINDOW_CLOSED`); no review yet (else `ALREADY_REVIEWED`); input per 06 §14 | booking → mechanic | `reviews`, recomputed `rating_avg`/`rating_count`, event `reviewed` (staff only, payload `rating`) |
| `setReviewHidden(bookingId, hidden, reason?)` — same file (P6-T06) | admin | The review exists (else `NOT_FOUND`); no change → nothing written | booking → review → mechanic | `reviews.is_hidden`, recomputed `rating_avg`/`rating_count`, audit `review.hide` / `review.unhide` (payload `reason`, `rating`) |
| `updateMechanicProfile(input)` — `lib/services/mechanics.ts` | mechanic | Own row; status `draft`/`rejected` (the application is frozen while `pending_review`; edits after approval come with the partner profile screen). Input is a strict allow-list: `fullName`, `experienceYears`, `bio`, `baseCity` (a live service area), `serviceRadiusKm` (3–20), `languages`, `idKind`, `upiId`, bank name / account number (→ last 4 only) / IFSC. `status`, ratings, `employment_type`, `store_id` are refused (`VALIDATION`). Changing `idKind` from one kind to another deletes the `id_front`/`id_back` documents, because they show the other ID (P3-T03); their files are removed after commit | mechanic | `mechanics` (+ `profiles.full_name`, `mechanic_documents`) |
| `setMechanicSkills(categoryIds)` | mechanic | Status `draft`/`rejected`; 1–20 active categories | mechanic | Replaces `mechanic_skills` |
| `uploadMechanicDocument(docType, bytes)` / `removeMechanicDocument(docType)` | mechanic | Status `draft`/`rejected`. WebP/JPEG (from the bytes) ≤ 400 KB (compressed in the browser). Remove: `certificate` only | mechanic | `files` (kind `mechanic_doc`, `mechanic-docs/{id}/{file id}.webp`) + `mechanic_documents` (status `pending`); the replaced file row is deleted and its file removed after commit |
| `submitMechanicApplication()` | mechanic | Status `draft` or `rejected` (resubmit after fixing). Complete: name, experience, base city, ≥ 1 language, ≥ 1 skill, `id_kind`, required documents present and not `rejected` — else `APPLICATION_INCOMPLETE` (missing items in the message) | mechanic | → pending_review, `submitted_at` = now, `rejection_reason` cleared; admin notification after commit (Phase 6) |
| `reviewMechanic(mechanicId, {approve, reason, rejectDocs})` | admin (`partner.approve`) | Status `pending_review`. Reject needs a reason (5–500 chars) | mechanic | Approve: → approved, all documents `accepted`. Reject: → rejected, `rejection_reason`; documents named in `rejectDocs` → `rejected` with the reason as `review_note`, the rest `accepted`. `reviewed_by/at`, audit `mechanic.approve` / `mechanic.reject`; notify after commit (Phase 6) |
| `setMechanicStatus(mechanicId, status, reason)` | admin (`partner.suspend`) | approved → `suspended` (reason required, 5–500 chars) or suspended → `approved` (reinstate, reason optional); anything else `INVALID_TRANSITION` | mechanic | `status`, `rejection_reason` kept for the record; suspend → `is_online` = false; audit `mechanic.suspend` / `mechanic.reinstate`. Assigned bookings are not touched (staff reassign them) |
| `adminCreateBooking(input)` — `lib/services/assisted-booking.ts`; input = phone, fullName, verbalConsent, saved `addressId` or `newAddress`, categoryId, date, slot, issues, note, source (`phone`/`whatsapp`/`walk_in`), clientRequestId | admin (`booking.create_assisted`) | Same slot/address/category/area rules as `createBooking` (shared `insertBookingTx`). New number: name + verbal consent required. Technician/staff/deleted numbers → `NOT_A_CUSTOMER`. No customer 5-a-day limit; 50 per admin per IST day (`ASSISTED_LIMIT_REACHED`) | admin profile (cap), customer profile, `booking_code_counters` row | Find or create the customer's Better Auth `user` (`phone_number_verified` = true) + `profiles` row (role customer, `verbal_consent_at/by`), optional new address, then the booking with `source`/`created_by` = admin, event actor `admin` — all in one transaction (FR-D-13). Audit `booking.create` |
| `startAssistedOnboarding({phone, fullName, verbalConsent})` — `lib/services/assisted-onboarding.ts` | admin (`partner.onboard_assisted`) | New number: name (2–120) + verbal consent required (`NAME_REQUIRED` / `CONSENT_REQUIRED`). Customer, staff or deleted numbers → `NOT_A_MECHANIC` | user (by phone) → mechanic | Find or create the Better Auth `user` (`phone_number_verified` = true) + `profiles` (role mechanic, name, `verbal_consent_at/by`) + `mechanics` (draft, `onboarded_by`) in one transaction (FR-D-14). An existing account with no role becomes a mechanic the same way; a missing name or consent is filled in, a name on file is kept. An existing draft/rejected application is continued (`onboarded_by` set if empty). A submitted, approved or suspended one is returned as not editable (the UI opens the partner page). Audit `mechanic.onboard` (payload: `newAccount`). Returns `{ mechanicId, editable, newAccount }` |
| Wizard services with `{ onBehalfOf: mechanicId }` (P3-T14): `updateMechanicProfile`, `setMechanicSkills`, `uploadMechanicDocument`, `removeMechanicDocument`, `submitMechanicApplication`, and `setAvatar` (`lib/services/files.ts`) | admin (`partner.onboard_assisted`) | The same rules as for the mechanic (status `draft`/`rejected`); a mechanic passing `onBehalfOf` → `FORBIDDEN` | as for the mechanic | The same changes on the given mechanic's application; files are owned by the mechanic. Audit `mechanic.assisted_edit` (payload: `step`, and the changed field names or `docType` — never the values) / `mechanic.assisted_submit` |
| `createStore(input)` / `updateStore(id, input)` — `lib/data/stores.ts` (P3-T15) | admin (`areas.edit`) | Name 2–120; city = a service-area city; address 5–300; phone an Indian mobile or empty; opening hours as in `stores`; lat/lng both or neither, inside India; active. An update writes only the fields that change | store | `stores`; audit `store.create` (payload: `after`) / `store.update` (`before`/`after` of the changed fields). The action then expires the `stores` cache tag |
| `createInHouseTechnician({phone, fullName, verbalConsent, storeId, categoryIds})` — `lib/services/in-house.ts` (P3-T15) | admin (`partner.approve`) | Name 2–120; verbal consent for a new account (`CONSENT_REQUIRED`); an active store and 1–20 active skills (`VALIDATION`). A new number, or an account with no role yet. Customer, staff or deleted numbers → `NOT_A_MECHANIC`; a number that already has a technician record (partner or in-house) → `ALREADY_TECHNICIAN` | user (by phone) | Find or create the Better Auth `user` (`phone_number_verified` = true) + `profiles` (role mechanic, name, `verbal_consent_at/by`) + `mechanics` (`in_house`, `approved`, `store_id`, `base_city` = the store's city, `languages` `["hi"]`, `onboarded_by` / `reviewed_by` / `reviewed_at` = this admin) + `mechanic_skills`, in one transaction. Audit `mechanic.create_in_house` (payload: `storeId`, `categoryIds`, `newAccount`). The technician then logs in with OTP, accepts the privacy notice and picks a language like any mechanic. Returns `{ mechanicId, newAccount }` |
| `requestWarrantyRevisit(parentBookingId, {issueNote, scheduledDate, timeSlot})` — `lib/services/warranty.ts` (P8-T13) | customer | Owner; parent repaired (completed + approved estimate), not a re-visit, within `warranty_days` of `completed_at`, no earlier re-visit (`REVISIT_NOT_ALLOWED` / `REVISIT_WINDOW_CLOSED` / `REVISIT_EXISTS`); note 10–500; open slot; not blocked, not in maintenance | customer, parent booking | New `pending` booking: `parent_booking_id`, `is_warranty_revisit`, the parent's service / address copy / pin, fee 0, total 0, start code, flag `warranty_review`, no dispatch; event `revisit_requested` on both; notices to the customer and the city's staff (06 §12) |
| `reviewWarrantyRevisit(bookingId, approve, reason)` — same file | admin (`booking.assign` in the city) | `pending` with flag `warranty_review` (else `INVALID_TRANSITION`); reject needs a reason 3–500 | booking | Approve → flag removed, dispatch starts (original mechanic offered first); reject → `cancelled` by admin with the reason, no fee. Event `revisit_approved` / `revisit_rejected`, customer notice, audit `booking.revisit_approve` / `booking.revisit_reject` |

## 5. Live updates (HTTP polling, ADR-030 §6)

No WebSockets on Hostinger. Clients poll route handlers that apply the §3a rules and answer with `Cache-Control: no-store`. Polling pauses while the tab is hidden.

| Was (Realtime channel) | Now | Who |
|---|---|---|
| `booking:{id}:loc` | Partner app `POST /api/bookings/{id}/location` `{ lat, lng, heading, speed, accuracy }` every ~10 s while `on_the_way`/`arrived` (→ `shareJourneyLocation`), answer `{ saved, status }`. Customer page and the admin live map `GET` the same route every ~10 s (→ `getJourneyLocation`): `{ status, position: { lat, lng, heading, speedKmh, accuracyM } \| null, updatedAt }` — a position only while `on_the_way`/`arrived`. No session → 401; not the booking's party (GET) or its assigned mechanic (POST) → 404, the same as a missing booking; a non-mechanic posting → 403; bad body → 400; more than 20 posts or 30 reads a minute → 429; `private, no-store` (P5-T01) | Post: assigned mechanic. Get: booking's customer, assigned mechanic, staff |
| `booking:{id}` | The same `GET` also returns the booking `status`; other booking screens re-fetch every ~15–30 s. Push/SMS notifications are unchanged | Booking's customer, mechanic, staff |
| `mechanic:{id}:offers` | Partner app polls `GET /api/partner/offers` every ~10 s while online and visible (P4-T08). The route first runs `advanceOwnOverdueOffers`, then answers `{ offer }`: the live offer (fields as §3a, plus `remainingMs` so the phone's clock doesn't matter) or `null`. Accept / Reject go through `respondOffer` (server action). No session → 401, not a mechanic → 403, more than 20 a minute → 429; `private, no-store`. A push for each new offer comes with P6-T03 | That mechanic |
| `admin:ops` | Admin dashboard polls every ~15 s | Staff (`dashboard.view`) |
| — (unread badge, P6-T04) | The customer and partner apps `GET /api/notifications/unread` → `{ unread }` (all own unread notifications) when they open, every 60 s while visible and when they come back into view. `POST /api/notifications/read` `{ ids? }` marks own notifications read — the given ids (up to 100; others' are skipped), or all of them without `ids` — and answers `{ unread }`; a tap on a notification and "Mark all read" use it. No session → 401, bad body → 400, > 30 a minute (each route) → 429; `private, no-store` | Any signed-in user, own rows |

Expect ~10 s lag (fine for a technician driving across town).

## 6. Files (`files` table + private folder)

Files live on the hosting disk under `UPLOADS_DIR` (env). This folder is outside `public/` and outside the deployed app folder, so a redeploy doesn't wipe it. They are served only by `GET /api/files/{id}`, which checks the read rule for the file's `kind`.

| Column | Type | Notes |
|---|---|---|
| id | char(36) PK | Also the file name on disk |
| owner_id | char(36) → profiles | Uploader |
| kind | file_kind | Decides the read rule |
| path | varchar(255) ascii | Relative to `UPLOADS_DIR`, built by the server, never from user input |
| mime | varchar(100) | Allow-listed; checked from the file bytes, not the client header |
| size_bytes | int unsigned | |
| created_at | datetime(3) | |

| Kind | Path | Who writes | Who reads |
|---|---|---|---|
| `avatar` | `avatars/{user_id}/{id}.webp` | Owner | Everyone (public cache headers) |
| `mechanic_doc` | `mechanic-docs/{mechanic_id}/{id}.webp` | Owner mechanic | **Owner + staff (`partner.view`) only**, `private, no-store` |
| `booking_photo` | `booking-photos/{booking_id}/{id}.webp` | Customer / mechanic of booking | Booking parties + staff |
| `cms_media` | `site-media/{id}.webp` (`.jpg` for JPEG) | Staff (`cms.edit`) | Everyone. `media_assets` (09 §8) points to `files.id` |
| `complaint_photo` | `complaint-photos/{complaint_id}/{id}.webp` | The customer raising the complaint | The customer + staff (`complaint.manage`, the booking's city); never the technician |
| `chat_photo` | `chat-photos/{booking_id}/{id}.webp` | The booking's customer / current technician (P9-T12) | The customer, the technician who may read that message, staff (`booking.view`, the booking's city); **no** uploader shortcut (06 §19.4). Hidden by staff (P9-T13) → staff only |

Images are compressed on the client to WebP, max 1600 px, ≤ 400 KB, before upload. The server re-checks type and size. **Avatars** are centre-cropped to a square, max 512 px, ≤ 100 KB (`lib/files/limits.ts`). Browsers that can't encode WebP (Safari) send JPEG instead; the server accepts `image/webp` and `image/jpeg` for avatars, detected from the bytes, and the stored file gets the matching extension (`.webp` / `.jpg`). Unknown or private file ids both answer 404. In production `UPLOADS_DIR` must be set (the app refuses to guess).

**Invoice PDFs (P7-T07)** are a cache, not uploads: `invoices/{booking_id}/{invoice_id}-v{template}-{en|hi}.pdf` under `UPLOADS_DIR`, with no `files` row. `GET /api/bookings/{id}/invoice?lang=en|hi` checks who may read it (the booking's customer; staff with `payment.view` in the booking's city; anyone else 404, like a booking without an invoice), then sends the cached file or makes it from the `invoices` row (pdfkit, ADR-034) and saves it. `private, no-store`, `Content-Disposition: inline` with the invoice number as the file name. Deleting the folder is safe: the next download makes the PDFs again; a new template version (`v{template}`) does the same.

## 7. Scheduled jobs (Hostinger cron → `/api/cron/<job>`)

Hostinger cron runs `curl -fsS -H "x-cron-secret: $CRON_SECRET" https://<domain>/api/cron/<job>`. Each route checks the secret (`lib/cron/auth.ts`, constant-time compare: wrong or missing header → 401; `CRON_SECRET` unset or shorter than 32 characters → 503, so a misconfigured server never runs jobs) and works in small batches so it finishes well within the 120 s request limit. Jobs must be safe to run twice (row locks / conditional updates).

Every route runs its work through `runCronJob(job, fn)` (`lib/cron/run.ts`, AC-T16), which keeps one row per job in `cron_runs` (last start and finish, `running` / `ok` / `error`, duration, error code) for Integrations health (09 §6.8). The intervals below are also in `lib/cron/jobs.ts`.

| Job | Route | Every | Does |
|---|---|---|---|
| `dispatch` | `/api/cron/dispatch` | 1 min* | `runDispatchSweep` (P4-T07): offers past `expires_at` → expired → next round; due retries of bookings nobody was found for |
| `stale_online_mechanics` | `/api/cron/stale-online-mechanics` | 5 min | `setStaleMechanicsOffline`: set `is_online = false` if no location update (and no going online) in 20 min; each one gets "You were set offline" (`set_offline`, P6-T03); delete last-known rows of mechanics offline for 24 h. Answers `{ setOffline, cleared }` (P4-T06) |
| `booking_reminders` | `/api/cron/booking-reminders` | 5 min | `sendBookingReminders` (P6-T05), for `assigned` bookings of today's slots (India time):<br>• **Reminder**, from 60 min before the slot starts until it starts: one staff-only `slot_reminder` event, and the customer and the technician are told (`visit_reminder`, `job_reminder`). Not for a booking assigned within that hour: its assignment message has just said the same.<br>• **Not started**, from 30 min into the slot until it ends, the journey still not started: one staff-only `not_started_alert` event, and every admin is told (`job_not_started`).<br>Each marker is per booking, day and slot (payload `date`, `slot`), so a rescheduled booking is due again. Answers `{ reminded, alerted }` |
| `unassigned_alert` | `/api/cron/unassigned-alert` | 5 min | `alertUnassignedBookings` (P4-T10): bookings that need staff — `pending` and created more than 10 min ago, or dispatch gave up — get one staff-only `unassigned_alert` event; the admin dashboard lists them live with the reason. Each alert also notifies every admin (`booking_needs_staff`, P6-T03). Answers `{ alerted }` |
| `send_pending_push` | `/api/cron/send-pending-push` | 5 min | `retryPendingPushes` (P6-T03): re-sends notification pushes that are `pending` or `failed` (1 min – 12 h old, fewer than 5 tries, not tried in the last 2 min; 200 per run, stops after 60 s). Past its TTL → `skipped`. Answers `{ sent, failed, skipped }`. Also retries status SMS (P6-T10): `pending` after 1 min or `failed` 2+ min ago, fewer than 3 tries, at most 12 h old; answers `{ …push, sms: { sent, failed, skipped } }` |
| `cms-publish` | `/api/cron/cms-publish` | 5 min | `publishDuePages` (AC-T11, 09 §7.3): content pages whose `publish_at` has come, up to 20 per run, each in its own transaction with the page locked; published in the scheduler's name, schedule cleared, tags expired. Answers `{ published }` |
| `broadcasts` | `/api/cron/broadcasts` | 1 min* | `runDueBroadcasts` (AC-T08, 09 §6.6): `scheduled` broadcasts whose time has come, oldest first, up to 5 per run. One transaction per broadcast locks it, writes one in-app notification per recipient and marks it `sent`; the push goes after commit in groups of 50 for up to 60 s per run (the rest: `send_pending_push`). Answers `{ sent, recipients }` |
| `dispatch_future` | `/api/cron/dispatch-future` | daily 02:30 UTC (8:00 IST) | `restartFutureDispatch` (P4-T10): pending pinned bookings for today or later that dispatch gave up on start a new cycle. Answers `{ restarted }` |
| `purge_location_data` | `/api/cron/purge-location-data` | daily | `purgeLiveLocations` (P5-T01): delete any `booking_live_location` / `booking_routes` row whose booking is no longer `on_the_way`/`arrived`. Also `purgeIdentityOnlyUsers` (P8-T16): e-mail / Google sign-ins that added no mobile number within 7 days. Answers `{ purged, identities }` |
| `ops_watch` | `/api/cron/ops-watch` | 15 min | `watchOps` (P8-T08): reads Integrations health; red lines → `ops_alert` to active staff with `settings.edit`, unless the latest `ops_alert` named the same lines less than 6 h ago. Answers `{ red, notified }` |
| `anonymise_deleted_users` | `/api/cron/anonymise-deleted-users` | daily | `anonymiseDeletedUsers` (P8-T02, guides/05 §5.1): profiles with `deleted_at` older than 30 days and no `anonymised_at`, 50 per run, one transaction each; files removed after commit. Answers `{ anonymised }`; safe to run twice |
| `plan_reminders` | `/api/cron/plan-reminders` | daily 04:30 UTC (10:00 IST) | `runPlanReminders` (P9-T10, 06 §18.4): `active` plans past `ends_on` → `expired` (`plan_ended` while the plan is on sale); "ends soon" 15 days before (`plan_ending`, `end_reminded_at`); the latest due visit reminded once (`plan_visit_due`, `visit_reminders_sent`). One transaction per plan, row locked; pages of 200 for up to 60 s. Answers `{ expired, ending, due }` |
| `chat_cleanup` | `/api/cron/chat-cleanup` | daily 20:45 UTC (2:15 IST) | `cleanUpChats` (P9-T13, 06 §19.5): chats of bookings that ended 180 days ago or more — photos on disk first, then messages, `files` rows, read marks and chat notifications, one transaction per booking, up to 60 s. A booking that fails is logged and left for the next run; the job then ends in error. Answers `{ bookings, messages, photos }` |
| `data_retention` | `/api/cron/data-retention` | daily 21:00 UTC (2:30 IST) | `deleteOldData` (P8-T19, guides/05 §6), in this order: photos of bookings that ended 90 days ago or more (the folder `booking-photos/{booking_id}/` first, then `booking_photos` and their `files`, one transaction per booking); `analytics_events` of 180 days or more; distances from the pin of 1 year or more (`distanceM` out of `booking_events`, `booking_offers.distance_m` null, the technicians' `offer_sent` notifications deleted: their text has it); `admin_audit_log` of 3 years or more; `session` rows past `expires_at`; `rate_limit` rows older than a day. Rows go in batches of 1000; each step has 15 s, the rest waits for the next run. A step that fails is logged, the others go on, and the job ends in error. Answers how many of each: `{ bookingPhotos, statistics, distances, staffActions, sessions, counters }` |
| `report_rollup` | `/api/cron/report-rollup` | 15 min | `rollupFunnel` (P8-T14, 09 §6.7): rebuilds `funnel_daily` for today and yesterday (IST) and up to 30 older days within 180 without a `report_rollups` row, newest first (empty days are marked too). Answers `{ days, rows }` |
| `db_backup` | `/api/cron/db-backup` | weekly (Sat 21:30 UTC) | `writeBackup` (P8-T09, guides/07 §7): every table in one consistent snapshot as `gharcare-<UTC time>.sql.gz` in `BACKUP_DIR` (503 `NO_BACKUP_DIR` when production has none); backups older than 4 weeks deleted, the newest always kept. Answers `{ file, bytes, tables, rows, pruned }` (name only, no path); a second run in the same second fails instead of overwriting |

\*Cron can't do the old 15 s schedule, and Hostinger's minimum is one minute. Two safety nets cover the gap. `respondOffer` rejects an offer whose `expires_at` has passed. The booking status poll (§5) also calls `advanceDispatchIfDue(bookingId)` for its own booking when an offer is overdue or a retry is due, and the partner offer poll expires that mechanic's own overdue offer (P4-T08). So dispatch moves on within ~10 s while someone is watching.

## 8. Admin console & CMS tables

Staff roles (`staff_members`, `role_permissions`), customer CRM fields (`profiles.tags`, `is_blocked`, `customer_notes`), partner quality actions (`mechanic_actions`), CMS (`cms_settings`, `cms_blocks`, `cms_pages`, versions, `cms_faqs`, `cms_testimonials`, `cms_banners`, `cms_city_service_content`, `media_assets`), communication (`message_templates`, `broadcasts`) and `privacy_requests` are specified in **`09-module-admin-console.md §8`**. They follow the conventions above (MySQL types, access rules in `lib/data`, `files` instead of buckets).

Admin checks use `hasPermission(actor, perm, city)` (`web/lib/auth/permissions.ts`) instead of a plain "is admin" check (AC-T01, 09 §2).
- System pages (migration 0050, AC-T16, 09 §6.8): `privacy_requests` (`id`, `user_id` → profiles, `type`, `channel`, `details`, `status`, `due_at`, `created_by` / `handled_by` → profiles, `resolution`, `completed_at`, timestamps; index (`status`, `due_at`)), `cron_runs` (`job` PK, last run), `integration_counters` ((`day` IST, `name`) PK, `count`; `maps` = failed Ola calls).
- `staff_members` (migration 0021): `user_id` PK → profiles, `staff_role`, `cities` JSON array (empty = all), `is_active`, `invited_by` → profiles (null), timestamps.
- `role_permissions`: (`staff_role`, `permission`) PK, seeded by the same migration from the code matrix. A new permission comes with its own migration (0022 adds `booking.export`, AC-T02).
- Every profile with `role = 'admin'` at migration time became a `super_admin`.
- Customers (migration 0023, AC-T05):
  - `profiles` gains `tags` JSON array (null = none), `is_blocked` (default false), `blocked_reason` varchar(500), `blocked_by` → profiles (set null) and `blocked_at`.
  - `customer_notes`: `id`, `customer_id` → profiles (cascade), `author_id` → profiles (set null), `body` varchar(1000), `created_at`; index (customer_id, created_at).
  - Access: staff with `customer.view` read them (city-scoped through the customer's bookings and addresses); notes and tags need `customer.note`, block / unblock `customer.block`. Only service functions write them, each with an audit row.

## 9. Seed data (local/staging)

Seeded by a script (`web/db/seed.ts`) against the local MySQL 8.4 Docker database: 6 service categories (with hi/en names and common issues), 6 cities in `service_areas` (Begusarai active), 1 admin, 2 customers, 4 mechanics (2 approved with locations around Begusarai). Development uses the **fixed test OTP** (ADR-030 §5), so no SMS is sent.

---

**Upgrade path (ADR-030 "Moving to Supabase later"):** the schema ports to Postgres (`CHAR(36)` → `uuid`, `DATETIME(3)` UTC → `timestamptz`, `JSON` → `jsonb`, `lat`/`lng` → PostGIS `geography`, generated-column uniques → partial unique indexes). Polling becomes Realtime, and RLS can be added on top of the `lib/data` checks.
