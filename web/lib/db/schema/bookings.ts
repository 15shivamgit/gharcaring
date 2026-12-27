import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  datetime,
  decimal,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  smallint,
  text,
  tinyint,
  uniqueIndex,
  varchar,
  type AnyMySqlColumn,
} from "drizzle-orm/mysql-core";
import { asciiChar, asciiVarchar, createdAt, updatedAt, uuidColumn } from "./columns";
import {
  actorTypes,
  bookingSources,
  bookingStatuses,
  estimateStatuses,
  offerStatuses,
  paymentMethods,
  paymentPayees,
  paymentStatuses,
  paymentTxnStatuses,
  refundStatuses,
  photoKinds,
  scrapOfferStatuses,
  serviceKinds,
  timeSlots,
  webhookOutcomes,
  webhookProviders,
} from "./enums";
import { profiles } from "./profiles";
import { mechanics } from "./mechanics";
import { serviceCategories } from "./catalog";
import { files } from "./files";
import { coupons, type CouponSnapshot } from "./coupons";
import { customerPlans } from "./plans";

/*
 * Bookings and their child tables (03-data-model §3, 06-module-booking.md).
 * `bookings.status` and everything else here change ONLY inside lib/services transactions.
 */

/** Copy of the address at booking time (the saved address may change or be deleted later). */
export type AddressSnapshot = {
  label: string;
  line1: string;
  area: string;
  landmark: string | null;
  city: string;
  pincode: string;
};

const dt = (name: string) => datetime(name, { mode: "date", fsp: 3 });

export const bookings = mysqlTable(
  "bookings",
  {
    id: uuidColumn("id").primaryKey(),
    // GC + YYMM (IST) + "-" + 5-digit sequence, e.g. GC2612-00042 (lib/services/booking-code.ts)
    code: asciiVarchar("code", { length: 16 }).notNull().unique(),
    customerId: uuidColumn("customer_id")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    mechanicId: uuidColumn("mechanic_id").references(() => mechanics.id, { onDelete: "restrict" }),
    categoryId: uuidColumn("category_id")
      .notNull()
      .references(() => serviceCategories.id, { onDelete: "restrict" }),
    // Copied from the category at creation (P8-T18, 06 §16).
    serviceKind: mysqlEnum("service_kind", serviceKinds).notNull().default("repair"),
    status: mysqlEnum("status", bookingStatuses).notNull().default("pending"),
    addressSnapshot: json("address_snapshot").$type<AddressSnapshot>().notNull(),
    // Staff city scope (ADR-021). Portable JSON functions only (MariaDB, 03 conventions).
    city: varchar("city", { length: 64 }).generatedAlwaysAs(
      sql`JSON_UNQUOTE(JSON_EXTRACT(address_snapshot, '$.city'))`,
      { mode: "stored" },
    ),
    lat: decimal("lat", { precision: 9, scale: 6, mode: "number" }),
    lng: decimal("lng", { precision: 9, scale: 6, mode: "number" }),
    scheduledDate: date("scheduled_date", { mode: "string" }).notNull(), // IST calendar day
    timeSlot: mysqlEnum("time_slot", timeSlots).notNull(),
    issueTags: json("issue_tags").$type<string[]>().notNull(),
    issueNote: varchar("issue_note", { length: 500 }),
    inspectionFeePaise: int("inspection_fee_paise", { unsigned: true }).notNull(),
    approvedEstimatePaise: int("approved_estimate_paise", { unsigned: true }),
    totalDuePaise: int("total_due_paise", { unsigned: true }).notNull(),
    // Coupons (P9-T01, 06 §17): the coupon (null for a referral discount), its rule at booking and the current discount.
    couponId: uuidColumn("coupon_id").references(() => coupons.id, { onDelete: "restrict" }),
    coupon: json("coupon").$type<CouponSnapshot>(),
    discountPaise: int("discount_paise", { unsigned: true }).notNull().default(0),
    // A plan visit (P9-T09, 06 §18.3): the customer's plan whose visit this uses; no visit fee, no coupon.
    customerPlanId: uuidColumn("customer_plan_id").references(() => customerPlans.id, { onDelete: "restrict" }),
    paymentStatus: mysqlEnum("payment_status", paymentStatuses).notNull().default("unpaid"),
    cancelledBy: mysqlEnum("cancelled_by", actorTypes),
    cancelReason: text("cancel_reason"),
    // Cancelled: its late-cancel fee. Otherwise: fees carried over from earlier cancelled bookings (P7-T08, 06 §7).
    cancellationFeePaise: int("cancellation_fee_paise", { unsigned: true }).notNull().default(0),
    // P7-T08: this cancelled booking's unpaid fee was added to that later booking (owed there now).
    feeCarriedTo: uuidColumn("fee_carried_to").references((): AnyMySqlColumn => bookings.id, { onDelete: "restrict" }),
    assignedAt: dt("assigned_at"),
    journeyStartedAt: dt("journey_started_at"),
    arrivedAt: dt("arrived_at"),
    startedAt: dt("started_at"),
    completedAt: dt("completed_at"),
    cancelledAt: dt("cancelled_at"),
    dispatchAttempts: tinyint("dispatch_attempts", { unsigned: true }).notNull().default(0),
    // When the next dispatch round may run; null = none scheduled (06 §4, P4-T07).
    dispatchRetryAt: dt("dispatch_retry_at"),
    // Start of the current dispatch cycle (P4-T10): offers before it don't block a mechanic; null = all count.
    dispatchCycleAt: dt("dispatch_cycle_at"),
    // Idempotency key from the client (double tap / retry → same booking).
    clientRequestId: uuidColumn("client_request_id"),
    source: mysqlEnum("source", bookingSources).notNull().default("app"),
    // The customer, or the admin for assisted bookings (FR-D-13).
    createdBy: uuidColumn("created_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    parentBookingId: uuidColumn("parent_booking_id").references((): AnyMySqlColumn => bookings.id, {
      onDelete: "restrict",
    }),
    isWarrantyRevisit: boolean("is_warranty_revisit").notNull().default(false),
    // e.g. ["location_mismatch"] for admin review; always an array.
    flags: json("flags").$type<string[]>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("bookings_customer_created_idx").on(t.customerId, t.createdAt),
    index("bookings_mechanic_status_idx").on(t.mechanicId, t.status),
    index("bookings_status_date_idx").on(t.status, t.scheduledDate),
    index("bookings_city_status_created_idx").on(t.city, t.status, t.createdAt),
    index("bookings_lat_lng_idx").on(t.lat, t.lng),
    uniqueIndex("bookings_customer_request_uq").on(t.customerId, t.clientRequestId),
    index("bookings_coupon_idx").on(t.couponId, t.status),
    index("bookings_customer_plan_idx").on(t.customerPlanId, t.status),
  ],
);

export type Booking = typeof bookings.$inferSelect;

/** One row per IST month; locked FOR UPDATE to hand out the next booking number. */
export const bookingCodeCounters = mysqlTable("booking_code_counters", {
  yymm: asciiChar("yymm", { length: 4 }).primaryKey(),
  lastSeq: int("last_seq", { unsigned: true }).notNull().default(0),
});

/** Start-of-job OTP. Read only by the booking's customer; mechanics verify via the service. */
export const bookingOtps = mysqlTable("booking_otps", {
  bookingId: uuidColumn("booking_id")
    .primaryKey()
    .references(() => bookings.id, { onDelete: "restrict" }),
  otp: asciiChar("otp", { length: 4 }).notNull(),
  attempts: tinyint("attempts", { unsigned: true }).notNull().default(0),
  verifiedAt: dt("verified_at"),
  createdAt: createdAt(),
});

/** Append-only audit trail; inserted inside service transactions, never updated or deleted. */
export const bookingEvents = mysqlTable(
  "booking_events",
  {
    id: bigint("id", { mode: "number", unsigned: true }).autoincrement().primaryKey(),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    actorType: mysqlEnum("actor_type", actorTypes).notNull(),
    actorId: uuidColumn("actor_id"),
    fromStatus: mysqlEnum("from_status", bookingStatuses),
    toStatus: mysqlEnum("to_status", bookingStatuses),
    event: varchar("event", { length: 40 }).notNull(),
    payload: json("payload").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("booking_events_booking_idx").on(t.bookingId, t.id)],
);

export type BookingEvent = typeof bookingEvents.$inferSelect;

export const bookingPhotos = mysqlTable(
  "booking_photos",
  {
    id: uuidColumn("id").primaryKey(),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    uploadedBy: uuidColumn("uploaded_by")
      .notNull()
      .references(() => profiles.id, { onDelete: "restrict" }),
    fileId: uuidColumn("file_id")
      .notNull()
      .references(() => files.id, { onDelete: "restrict" }),
    kind: mysqlEnum("kind", photoKinds).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("booking_photos_booking_idx").on(t.bookingId)],
);

/** One estimate line (06 §6). JSON keys are snake_case like `rate_card`. */
export type EstimateItem = {
  kind: "part" | "labour";
  name: string;
  amount_paise: number;
  /** Rate-card item it was picked from; null for a custom item. */
  key: string | null;
  /** Above that rate-card item's max — set by the service, shown to the customer. */
  above_range: boolean;
};

/**
 * Repair estimates (P3-T07). A revision supersedes the pending one (→ `rejected`, no
 * `responded_at`). At most one `pending` row per booking: unique `pending_booking_id`.
 */
export const estimates = mysqlTable(
  "estimates",
  {
    id: uuidColumn("id").primaryKey(),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    items: json("items").$type<EstimateItem[]>().notNull(),
    totalPaise: int("total_paise", { unsigned: true }).notNull(),
    status: mysqlEnum("status", estimateStatuses).notNull().default("pending"),
    note: text("note"),
    respondedAt: dt("responded_at"),
    pendingBookingId: uuidColumn("pending_booking_id").generatedAlwaysAs(sql`IF(status = 'pending', RTRIM(booking_id), NULL)`, { mode: "stored" }),
    createdAt: createdAt(),
  },
  (t) => [index("estimates_booking_created_idx").on(t.bookingId, t.createdAt), uniqueIndex("estimates_pending_booking_uq").on(t.pendingBookingId)],
);

export type Estimate = typeof estimates.$inferSelect;

/** One line of a scrap weighing (P8-T18): `qty` in grams (kg) or pieces; rates copied from the category. */
export type ScrapLine = {
  key: string;
  en: string;
  hi: string;
  unit: "kg" | "piece";
  qty: number;
  rate_paise: number;
  margin_paise: number;
  amount_paise: number;
  margin_amount_paise: number;
};

/**
 * Scrap pickups (P8-T18, 06 §16): what the partner weighed and will pay the customer. Like
 * `estimates`: one `pending` per booking; a revision → `declined` with no `responded_at`.
 */
export const scrapOffers = mysqlTable(
  "scrap_offers",
  {
    id: uuidColumn("id").primaryKey(),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    items: json("items").$type<ScrapLine[]>().notNull(),
    totalPaise: int("total_paise", { unsigned: true }).notNull(),
    marginPaise: int("margin_paise", { unsigned: true }).notNull(),
    status: mysqlEnum("status", scrapOfferStatuses).notNull().default("pending"),
    note: text("note"),
    respondedAt: dt("responded_at"),
    paidMethod: mysqlEnum("paid_method", paymentMethods),
    paidAt: dt("paid_at"),
    pendingBookingId: uuidColumn("pending_booking_id").generatedAlwaysAs(sql`IF(status = 'pending', RTRIM(booking_id), NULL)`, { mode: "stored" }),
    createdAt: createdAt(),
  },
  (t) => [index("scrap_offers_booking_created_idx").on(t.bookingId, t.createdAt), uniqueIndex("scrap_offers_pending_booking_uq").on(t.pendingBookingId)],
);

export type ScrapOffer = typeof scrapOffers.$inferSelect;

/**
 * Dispatch offers (P4-T07, 06-module-booking §4): a booking offered to one mechanic at a time.
 * At most one `offered` row per booking: unique `open_booking_id`. An `offered` row past
 * `expires_at` counts as expired everywhere and is set to `expired` by the next round.
 */
export const bookingOffers = mysqlTable(
  "booking_offers",
  {
    id: uuidColumn("id").primaryKey(),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    mechanicId: uuidColumn("mechanic_id")
      .notNull()
      .references(() => mechanics.id, { onDelete: "restrict" }),
    status: mysqlEnum("status", offerStatuses).notNull().default("offered"),
    /** Always set while the offer is open; erased after 1 year (P8-T19). */
    distanceM: int("distance_m", { unsigned: true }),
    offeredAt: dt("offered_at").notNull(),
    expiresAt: dt("expires_at").notNull(),
    respondedAt: dt("responded_at"),
    openBookingId: uuidColumn("open_booking_id").generatedAlwaysAs(sql`IF(status = 'offered', RTRIM(booking_id), NULL)`, { mode: "stored" }),
  },
  (t) => [
    uniqueIndex("booking_offers_open_booking_uq").on(t.openBookingId),
    index("booking_offers_mechanic_status_idx").on(t.mechanicId, t.status),
    index("booking_offers_status_expires_idx").on(t.status, t.expiresAt),
    index("booking_offers_booking_idx").on(t.bookingId),
  ],
);

export type BookingOffer = typeof bookingOffers.$inferSelect;

/**
 * The mechanic's latest point while travelling to a booking (P5-T01, 07 §1, ADR-007): one row per
 * booking in `on_the_way` / `arrived`, overwritten by each post, deleted when the booking leaves
 * those states (`verifyStartOtp`, `cancelBooking`). No history.
 */
export const bookingLiveLocation = mysqlTable("booking_live_location", {
  bookingId: uuidColumn("booking_id")
    .primaryKey()
    .references(() => bookings.id, { onDelete: "restrict" }),
  lat: decimal("lat", { precision: 9, scale: 6, mode: "number" }).notNull(),
  lng: decimal("lng", { precision: 9, scale: 6, mode: "number" }).notNull(),
  // Degrees, 0–359.
  heading: smallint("heading", { unsigned: true }),
  speedKmh: smallint("speed_kmh", { unsigned: true }),
  accuracyM: smallint("accuracy_m", { unsigned: true }),
  // Server time of the saved point (a phone's clock can be wrong).
  updatedAt: dt("updated_at").notNull(),
});

export type BookingLiveLocation = typeof bookingLiveLocation.$inferSelect;

/** A step of a route: the provider's maneuver word and where the step starts (P5-T04). */
export type RouteStepRow = { m: string; lat: number; lng: number };

/**
 * The Directions cache for a trip (P5-T04, 03 `booking_routes`, 07 §4): the route from the
 * technician's live point to the home pin and the call count (≤ 6 per booking). Deleted with
 * `booking_live_location`.
 */
export const bookingRoutes = mysqlTable("booking_routes", {
  bookingId: uuidColumn("booking_id")
    .primaryKey()
    .references(() => bookings.id, { onDelete: "restrict" }),
  // [[lat, lng], …], 5 decimals.
  path: json("path").$type<[number, number][]>(),
  steps: json("steps").$type<RouteStepRow[]>(),
  distanceM: int("distance_m", { unsigned: true }),
  durationS: int("duration_s", { unsigned: true }),
  fetchedAt: dt("fetched_at"),
  calls: tinyint("calls", { unsigned: true }).notNull().default(0),
  lastCallAt: dt("last_call_at"),
});

export type BookingRoute = typeof bookingRoutes.$inferSelect;

/** Money movements for a booking. v1: cash / UPI collected by the mechanic (`captured`). */
export const payments = mysqlTable(
  "payments",
  {
    id: uuidColumn("id").primaryKey(),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    amountPaise: int("amount_paise", { unsigned: true }).notNull(),
    method: mysqlEnum("method", paymentMethods).notNull(),
    status: mysqlEnum("status", paymentTxnStatuses).notNull(),
    collectedBy: uuidColumn("collected_by").references(() => profiles.id, { onDelete: "restrict" }),
    // Cash → mechanic; UPI-direct → company (company_upi_id) or mechanic; Razorpay → company.
    paidTo: mysqlEnum("paid_to", paymentPayees).notNull(),
    // Phase 7 (Razorpay). Unique payment id = webhook idempotency.
    razorpayOrderId: asciiVarchar("razorpay_order_id", { length: 40 }),
    razorpayPaymentId: asciiVarchar("razorpay_payment_id", { length: 40 }).unique(),
    raw: json("raw").$type<Record<string, unknown>>(),
    // Refunded so far, processed refunds only (P7-T03, P7-T08); equal to the amount → status `refunded`.
    refundedPaise: int("refunded_paise", { unsigned: true }).notNull().default(0),
    // When the money was received (P7-T02): the receipt's "Paid on". Null while `created`.
    capturedAt: dt("captured_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("payments_booking_idx").on(t.bookingId),
    index("payments_order_idx").on(t.razorpayOrderId),
    // The admin Payments list, newest first (P8-T05: EXPLAIN showed a full scan + filesort).
    index("payments_created_idx").on(t.createdAt, t.id),
  ],
);

export type Payment = typeof payments.$inferSelect;

/** Payment-provider webhooks handled (P7-T03, 05 §6.3): the idempotency log, written with the change. */
export const webhookEvents = mysqlTable(
  "webhook_events",
  {
    id: uuidColumn("id").primaryKey(),
    provider: mysqlEnum("provider", webhookProviders).notNull(),
    // X-Razorpay-Event-Id (the same on Razorpay's retries), or the body's SHA-256.
    eventId: asciiVarchar("event_id", { length: 64 }).notNull(),
    event: asciiVarchar("event", { length: 40 }).notNull(),
    // pay_… / rfnd_…: a refund is applied once per refund id.
    entityId: asciiVarchar("entity_id", { length: 40 }),
    bookingId: uuidColumn("booking_id").references(() => bookings.id, { onDelete: "restrict" }),
    outcome: mysqlEnum("outcome", webhookOutcomes).notNull(),
    // A short code for why (never the payload).
    note: asciiVarchar("note", { length: 100 }),
    receivedAt: dt("received_at").notNull(),
  },
  (t) => [
    uniqueIndex("webhook_events_provider_event_uq").on(t.provider, t.eventId),
    index("webhook_events_entity_idx").on(t.event, t.entityId),
    index("webhook_events_booking_idx").on(t.bookingId),
    index("webhook_events_received_idx").on(t.receivedAt),
  ],
);

export type WebhookEvent = typeof webhookEvents.$inferSelect;

/** Refunds of online payments (P7-T08, 05 §6.4): staff's, or made in Razorpay's dashboard (webhook). */
export const refunds = mysqlTable(
  "refunds",
  {
    // Also sent to Razorpay as the note `gc_refund`, so a webhook finds the row if the API answer was lost.
    id: uuidColumn("id").primaryKey(),
    paymentId: uuidColumn("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    bookingId: uuidColumn("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "restrict" }),
    amountPaise: int("amount_paise", { unsigned: true }).notNull(),
    status: mysqlEnum("status", refundStatuses).notNull(),
    razorpayRefundId: asciiVarchar("razorpay_refund_id", { length: 40 }).unique(),
    reason: varchar("reason", { length: 500 }),
    error: asciiVarchar("error", { length: 60 }),
    // The staff member; null = made in Razorpay's dashboard.
    createdBy: uuidColumn("created_by").references(() => profiles.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    processedAt: dt("processed_at"),
  },
  (t) => [index("refunds_payment_idx").on(t.paymentId), index("refunds_booking_idx").on(t.bookingId)],
);

export type Refund = typeof refunds.$inferSelect;
