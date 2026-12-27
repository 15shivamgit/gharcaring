import "server-only";
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, like, lt, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import {
  bookingEvents,
  bookingOtps,
  bookingPhotos,
  bookings,
  customerPlans,
  estimates,
  mechanicSkills,
  mechanicWeeklyOff,
  mechanics,
  payments,
  profiles,
  scrapOffers,
  serviceCategories,
  type AddressSnapshot,
  type BookingEvent,
  type EstimateItem,
  type LocalizedText,
  type RateCardItem,
  type ScrapLine,
} from "@/lib/db/schema";
import type { BookingSource, BookingStatus, EstimateStatus, PaymentMethod, PaymentPayee, ScrapOfferStatus, TimeSlot } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission, seesFullPhones } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import { FINAL_STATUSES } from "@/lib/bookings/state";
import { planReceiptNo } from "@/lib/plans/purchase";
import { startOfDayIST } from "@/lib/bookings/slots";
import { weekdayOf } from "@/lib/mechanics/schedule";
import { MAX_OTP_ATTEMPTS, addressForTechnician, phonesVisible, streetVisible } from "@/lib/bookings/job-rules";
import { todayIST } from "@/lib/utils/dates";
import type { AdminBookingSort } from "@/lib/admin/booking-filters";
import { blockedTechnicians } from "./chat-blocks";
import { getMechanicPublic } from "./mechanics";
import { getSetting } from "./settings";
import { invoiceNumberOf } from "./invoices";
import { carriedToOf, paymentsForAdmin, refundSummaryOf } from "./refunds";

/*
 * Booking reads (03-data-model §3a). Writes never happen here — only lib/services.
 *
 *   customer  → own bookings; the start OTP until the job starts, the technician's public card
 *               and — inside the NFR-S-05 window — the technician's number
 *   mechanic  → bookings assigned to them; NEVER the OTP (they verify through verifyStartOtp)
 *   staff     → all bookings (city scope arrives with staff roles, ADR-021); not the OTP either
 *
 * Every function selects its columns explicitly, so a new column can't leak by accident.
 * A booking the caller may not see answers NOT_FOUND, so ids can't be probed.
 */

/** Events only staff see (dispatch details, notes, failed OTP tries…). */
export const INTERNAL_EVENTS: readonly string[] = [
  "note",
  "offer_sent",
  "offer_rejected",
  "offer_expired",
  "offer_withdrawn",
  "dispatch_no_candidates",
  "otp_failed",
  "flagged",
  "dispatch_exhausted",
  "unassigned_alert",
  "dispatch_restarted",
  "slot_reminder",
  "not_started_alert",
  "reviewed",
  "sms_sent",
  "whatsapp_sent", // P9-T05
  "payment_failed",
];

/** The start OTP goes to the customer once a technician is assigned, until it is used (06 §5). */
const OTP_VISIBLE: readonly BookingStatus[] = ["assigned", "on_the_way", "arrived"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `profiles` once more, for the assigned technician (a query may already join the customer's). */
const mechanicProfile = alias(profiles, "mechanic_profile");

const listColumns = {
  id: bookings.id,
  code: bookings.code,
  status: bookings.status,
  serviceKind: bookings.serviceKind,
  scheduledDate: bookings.scheduledDate,
  timeSlot: bookings.timeSlot,
  inspectionFeePaise: bookings.inspectionFeePaise,
  totalDuePaise: bookings.totalDuePaise,
  createdAt: bookings.createdAt,
  category: {
    id: serviceCategories.id,
    slug: serviceCategories.slug,
    nameEn: serviceCategories.nameEn,
    nameHi: serviceCategories.nameHi,
    icon: serviceCategories.icon,
  },
};

/** Fields both booking parties may see (no flags, no dispatch counters, no OTP). */
const partyColumns = {
  ...listColumns,
  mechanicId: bookings.mechanicId,
  addressSnapshot: bookings.addressSnapshot,
  issueTags: bookings.issueTags,
  issueNote: bookings.issueNote,
  approvedEstimatePaise: bookings.approvedEstimatePaise,
  paymentStatus: bookings.paymentStatus,
  cancelledBy: bookings.cancelledBy,
  cancelReason: bookings.cancelReason,
  cancellationFeePaise: bookings.cancellationFeePaise,
  feeCarriedTo: bookings.feeCarriedTo,
  // P9-T01 (06 §17): the coupon's rule and the current discount (both parties see the bill).
  coupon: bookings.coupon,
  discountPaise: bookings.discountPaise,
  // P9-T09 (06 §18.3): a plan visit (no visit fee); its receipt is GCP-… of this id.
  customerPlanId: bookings.customerPlanId,
  isWarrantyRevisit: bookings.isWarrantyRevisit,
  assignedAt: bookings.assignedAt,
  journeyStartedAt: bookings.journeyStartedAt,
  arrivedAt: bookings.arrivedAt,
  startedAt: bookings.startedAt,
  completedAt: bookings.completedAt,
  cancelledAt: bookings.cancelledAt,
  updatedAt: bookings.updatedAt,
};

export type PublicBookingEvent = Pick<BookingEvent, "id" | "event" | "fromStatus" | "toStatus" | "actorType" | "createdAt"> & {
  /** Only for `rescheduled`: the new date + slot. Other payloads stay internal. */
  rescheduledTo?: { date: string; slot: TimeSlot };
};
export type BookingPhotoRef = { id: string; fileId: string; kind: "problem" | "before" | "after"; createdAt: Date };

async function eventsFor(bookingId: string, includeInternal: boolean) {
  const rows = await requireDb()
    .select()
    .from(bookingEvents)
    .where(eq(bookingEvents.bookingId, bookingId))
    .orderBy(asc(bookingEvents.id));
  if (includeInternal) return rows;
  return rows
    .filter((e) => !INTERNAL_EVENTS.includes(e.event))
    .map(({ id, event, fromStatus, toStatus, actorType, createdAt, payload }) => {
      const publicEvent: PublicBookingEvent = { id, event, fromStatus, toStatus, actorType, createdAt };
      const to = event === "rescheduled" ? (payload as { to?: { date?: unknown; slot?: unknown } } | null)?.to : undefined;
      if (to && typeof to.date === "string" && typeof to.slot === "string") {
        publicEvent.rescheduledTo = { date: to.date, slot: to.slot as TimeSlot };
      }
      return publicEvent;
    });
}

async function photosFor(bookingId: string): Promise<BookingPhotoRef[]> {
  return requireDb()
    .select({ id: bookingPhotos.id, fileId: bookingPhotos.fileId, kind: bookingPhotos.kind, createdAt: bookingPhotos.createdAt })
    .from(bookingPhotos)
    .where(eq(bookingPhotos.bookingId, bookingId))
    .orderBy(asc(bookingPhotos.createdAt));
}

// ── Estimates (P3-T09) ────────────────────────────────────────────────────────

/** An estimate line as both parties see it; `label` = the rate-card name in both languages. */
export type EstimateLine = EstimateItem & { label: LocalizedText | null };
export type EstimateView = {
  id: string;
  status: EstimateStatus;
  items: EstimateLine[];
  totalPaise: number;
  note: string | null;
  respondedAt: Date | null;
  createdAt: Date;
};

async function rateCardOf(categoryId: string): Promise<RateCardItem[]> {
  const [row] = await requireDb()
    .select({ rateCard: serviceCategories.rateCard })
    .from(serviceCategories)
    .where(eq(serviceCategories.id, categoryId))
    .limit(1);
  return row?.rateCard ?? [];
}

function withLabels(items: EstimateItem[], card: RateCardItem[]): EstimateLine[] {
  const byKey = new Map(card.map((r) => [r.key, r]));
  return items.map((item) => {
    const rate = item.key ? byKey.get(item.key) : undefined;
    return { ...item, label: rate ? { en: rate.en, hi: rate.hi } : null };
  });
}

/**
 * The estimate the booking parties see: the newest one that wasn't superseded by a revision
 * (pending, approved, or rejected by the customer — `responded_at` set). uuidv7 ids sort by time.
 */
async function visibleEstimate(bookingId: string, categoryId: string): Promise<EstimateView | null> {
  const [row] = await requireDb()
    .select()
    .from(estimates)
    .where(and(eq(estimates.bookingId, bookingId), or(ne(estimates.status, "rejected"), isNotNull(estimates.respondedAt))))
    .orderBy(desc(estimates.id))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    items: withLabels(row.items, await rateCardOf(categoryId)),
    totalPaise: row.totalPaise,
    note: row.note,
    respondedAt: row.respondedAt,
    createdAt: row.createdAt,
  };
}

/**
 * The money received for a booking (P3-T10): the latest captured payment — the receipt; still
 * shown once refunded (P7-T08). `createdAt` = when it was received (P7-T02).
 */
export type PaymentReceipt = { id: string; amountPaise: number; method: PaymentMethod; paidTo: PaymentPayee; createdAt: Date };

async function receiptFor(bookingId: string): Promise<PaymentReceipt | null> {
  const [row] = await requireDb()
    .select({
      id: payments.id,
      amountPaise: payments.amountPaise,
      method: payments.method,
      paidTo: payments.paidTo,
      capturedAt: payments.capturedAt,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(and(eq(payments.bookingId, bookingId), inArray(payments.status, ["captured", "refunded"])))
    // Money still held first: a refunded double payment isn't the receipt (P7-T08).
    .orderBy(sql`${payments.status} = 'captured' desc`, desc(payments.id))
    .limit(1);
  if (!row) return null;
  const { capturedAt, ...rest } = row;
  return { ...rest, createdAt: capturedAt ?? row.createdAt };
}

/** A scrap offer as the booking parties see it (P8-T18, 06 §16): GharCare's margin stays staff-only. */
export type ScrapLineView = Omit<ScrapLine, "margin_paise" | "margin_amount_paise">;
export type ScrapOfferView = {
  id: string;
  status: ScrapOfferStatus;
  items: ScrapLineView[];
  totalPaise: number;
  note: string | null;
  respondedAt: Date | null;
  paidMethod: PaymentMethod | null;
  paidAt: Date | null;
  createdAt: Date;
};

/** The newest scrap offer not superseded by a revision (pending, accepted, or declined by the customer). */
async function visibleScrapOffer(bookingId: string): Promise<ScrapOfferView | null> {
  const [row] = await requireDb()
    .select()
    .from(scrapOffers)
    .where(and(eq(scrapOffers.bookingId, bookingId), or(ne(scrapOffers.status, "declined"), isNotNull(scrapOffers.respondedAt))))
    .orderBy(desc(scrapOffers.id))
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    items: row.items.map(({ margin_paise: _m, margin_amount_paise: _a, ...line }) => line),
    totalPaise: row.totalPaise,
    note: row.note,
    respondedAt: row.respondedAt,
    paidMethod: row.paidMethod,
    paidAt: row.paidAt,
    createdAt: row.createdAt,
  };
}

/** Booking statuses that can have an estimate to show. */
const HAS_ESTIMATE: readonly BookingStatus[] = ["estimate_sent", "in_repair", "completed", "cancelled"];

// ── Customer ──────────────────────────────────────────────────────────────────

export const BOOKINGS_PAGE_SIZE = 20;
export type BookingTab = "active" | "past";

/**
 * The customer's bookings for one tab ("active" = not completed/cancelled), newest first.
 * Cursor pagination on the id: ids are UUID v7, so they sort by creation time. Pass the last
 * page's `nextCursor` to get the next (older) page.
 */
export async function listOwnBookings(
  actor: Actor,
  { tab = "active", cursor, limit = BOOKINGS_PAGE_SIZE }: { tab?: BookingTab; cursor?: string | null; limit?: number } = {},
) {
  const size = Math.min(Math.max(limit, 1), 100);
  const filters: SQL[] = [
    eq(bookings.customerId, actor.userId),
    tab === "past" ? inArray(bookings.status, [...FINAL_STATUSES]) : notInArray(bookings.status, [...FINAL_STATUSES]),
  ];
  if (cursor && UUID.test(cursor)) filters.push(lt(bookings.id, cursor));
  const rows = await requireDb()
    .select(listColumns)
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(and(...filters))
    .orderBy(desc(bookings.id))
    .limit(size + 1);
  const items = rows.slice(0, size);
  return { items, nextCursor: rows.length > size ? items.at(-1)!.id : null };
}

/** The customer's most recent booking that isn't completed/cancelled — the home-screen card. */
export async function getActiveBookingForCustomer(actor: Actor) {
  const [row] = await requireDb()
    .select(listColumns)
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(and(eq(bookings.customerId, actor.userId), notInArray(bookings.status, [...FINAL_STATUSES])))
    .orderBy(desc(bookings.createdAt))
    .limit(1);
  return row ?? null;
}

export type BookingListItem = Awaited<ReturnType<typeof listOwnBookings>>["items"][number];

/**
 * The customer's booking detail (P2-T07, P3-T09–T11): the booking, the technician's public card
 * and — only inside the NFR-S-05 window — their number, the start OTP (06 §5), the visible
 * estimate, the receipt, public events and photos. `home`: the booking's pin, for the live
 * tracking card (P5-T06; null for addresses saved without one).
 */
export async function getBookingForCustomer(actor: Actor, id: string, { now = new Date() }: { now?: Date } = {}) {
  const [row] = await requireDb()
    .select({ ...partyColumns, mechanicPhone: mechanicProfile.phone, lat: bookings.lat, lng: bookings.lng, planEndsOn: customerPlans.endsOn })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .leftJoin(mechanicProfile, eq(mechanicProfile.id, bookings.mechanicId))
    // P9-T09: a plan visit can't be moved past the plan's last day.
    .leftJoin(customerPlans, eq(customerPlans.id, bookings.customerPlanId))
    .where(and(eq(bookings.id, id), eq(bookings.customerId, actor.userId)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");

  const [otpRow] = OTP_VISIBLE.includes(row.status)
    ? await requireDb()
        .select({ otp: bookingOtps.otp })
        .from(bookingOtps)
        .where(and(eq(bookingOtps.bookingId, id), isNull(bookingOtps.verifiedAt)))
        .limit(1)
    : [];

  const { mechanicId, mechanicPhone, lat, lng, ...booking } = row;
  const paid = row.paymentStatus !== "unpaid";
  // One round trip for the parts (P8-T06: the page streams sooner).
  const scrap = row.serviceKind === "scrap";
  const [mechanic, estimate, scrapOffer, payment, invoiceNumber, refunds, feeCarriedTo, events, photos] = await Promise.all([
    mechanicId ? getMechanicPublic(mechanicId) : null,
    HAS_ESTIMATE.includes(row.status) && !scrap ? visibleEstimate(id, row.category.id) : null,
    HAS_ESTIMATE.includes(row.status) && scrap ? visibleScrapOffer(id) : null,
    // Paid, or partly / fully refunded since (P7-T08): the receipt stays, with the refunds.
    paid ? receiptFor(id) : null,
    paid ? invoiceNumberOf(id) : null,
    paid ? refundSummaryOf(id) : null,
    carriedToOf(row.feeCarriedTo),
    eventsFor(id, false),
    photosFor(id),
  ]);
  return {
    ...booking,
    home: lat !== null && lng !== null ? { lat, lng } : null,
    mechanic,
    mechanicPhone: mechanicId && mechanicPhone && phonesVisible(row.status, row.completedAt, now) ? mechanicPhone : null,
    startOtp: otpRow?.otp ?? null,
    estimate,
    scrapOffer,
    payment,
    invoiceNumber,
    refunds,
    /** P7-T08: the later booking this cancelled booking's late-cancel fee was added to. */
    feeCarriedTo,
    events: events as PublicBookingEvent[],
    photos,
  };
}

export type CustomerBookingDetail = Awaited<ReturnType<typeof getBookingForCustomer>>;

// ── Status polling (P2-T08) ───────────────────────────────────────────────────

export type BookingStatusSnapshot = {
  status: BookingStatus;
  /** Changes on every booking update (status, reschedule, assignment) — the client's "something changed" signal. */
  updatedAt: string;
  mechanic: { fullName: string | null } | null;
};

/**
 * The tiny payload the booking pages poll every ~10 s. Booking parties (customer, assigned
 * mechanic) and staff only; anyone else gets NOT_FOUND, same as the detail.
 */
export async function getBookingStatus(actor: Actor, id: string): Promise<BookingStatusSnapshot> {
  const [row] = await requireDb()
    .select({
      status: bookings.status,
      updatedAt: bookings.updatedAt,
      customerId: bookings.customerId,
      mechanicId: bookings.mechanicId,
      mechanicName: profiles.fullName,
      city: bookings.city,
    })
    .from(bookings)
    .leftJoin(profiles, eq(profiles.id, bookings.mechanicId))
    .where(eq(bookings.id, id))
    .limit(1);
  const allowed = row && (row.customerId === actor.userId || row.mechanicId === actor.userId || hasPermission(actor, "booking.view", row.city));
  if (!row || !allowed) throw new AppError("NOT_FOUND");
  return {
    status: row.status,
    updatedAt: row.updatedAt.toISOString(),
    mechanic: row.mechanicId ? { fullName: row.mechanicName } : null,
  };
}

// ── Mechanic ──────────────────────────────────────────────────────────────────

export async function listAssignedBookings(actor: Actor, { limit = 50 }: { limit?: number } = {}) {
  return requireDb()
    .select(listColumns)
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(eq(bookings.mechanicId, actor.userId))
    .orderBy(desc(bookings.scheduledDate), desc(bookings.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200));
}

// Partner home and My jobs (P3-T06, 08-screens §1.4).

/** Assigned and not finished yet. */
const OPEN_JOB: readonly BookingStatus[] = ["assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"];

const jobColumns = { ...listColumns, addressSnapshot: bookings.addressSnapshot, completedAt: bookings.completedAt };

/** Job lists show only the area and city (job-card), so they never carry the street line (Q19). */
function withoutStreet<T extends { addressSnapshot: AddressSnapshot }>(job: T): T {
  return { ...job, addressSnapshot: addressForTechnician(job.addressSnapshot, false) };
}

function requireMechanicRole(actor: Actor) {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
}

/** "Today" for the partner: scheduled today (any status) or still open from an earlier day. */
function todayJobs(mechanicId: string, today: string): SQL {
  return and(
    eq(bookings.mechanicId, mechanicId),
    or(eq(bookings.scheduledDate, today), and(lt(bookings.scheduledDate, today), inArray(bookings.status, OPEN_JOB))),
  )!;
}

function upcomingJobs(mechanicId: string, today: string): SQL {
  return and(eq(bookings.mechanicId, mechanicId), gt(bookings.scheduledDate, today), inArray(bookings.status, OPEN_JOB))!;
}

function completedJobs(mechanicId: string): SQL {
  return and(eq(bookings.mechanicId, mechanicId), eq(bookings.status, "completed"))!;
}

export const PARTNER_JOB_TABS = ["today", "upcoming", "completed"] as const;
export type PartnerJobTab = (typeof PARTNER_JOB_TABS)[number];
const COMPLETED_SHOWN = 50;

/**
 * My jobs: one tab's list plus the count of every tab. Today and Upcoming go by date and slot;
 * Completed is newest first (the latest 50).
 */
export async function listPartnerJobs(actor: Actor, tab: PartnerJobTab, { now = new Date() }: { now?: Date } = {}) {
  requireMechanicRole(actor);
  const today = todayIST(now);
  const where = { today: todayJobs(actor.userId, today), upcoming: upcomingJobs(actor.userId, today), completed: completedJobs(actor.userId) };
  const db = requireDb();
  const countOf = (condition: SQL) => db.select({ n: count() }).from(bookings).where(condition);
  const list = db.select(jobColumns).from(bookings).innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId)).where(where[tab]);
  const [items, [t], [u], [c]] = await Promise.all([
    tab === "completed"
      ? list.orderBy(desc(bookings.completedAt), desc(bookings.id)).limit(COMPLETED_SHOWN)
      : list.orderBy(asc(bookings.scheduledDate), asc(bookings.timeSlot), asc(bookings.id)).limit(200),
    countOf(where.today),
    countOf(where.upcoming),
    countOf(where.completed),
  ]);
  return { items: items.map(withoutStreet), today, counts: { today: Number(t?.n ?? 0), upcoming: Number(u?.n ?? 0), completed: Number(c?.n ?? 0) } };
}

export type PartnerJob = Awaited<ReturnType<typeof listPartnerJobs>>["items"][number];

/**
 * Partner home: today's numbers and the next job. Jobs today = scheduled today and not
 * cancelled. Collected today = total due of the jobs they completed today (IST) — the cash they
 * took, because `completeJob` accepts exactly the total due. The next job is one already in
 * progress, else the earliest open job by date and slot.
 */
export async function getPartnerHome(actor: Actor, { now = new Date() }: { now?: Date } = {}) {
  requireMechanicRole(actor);
  const today = todayIST(now);
  const dayStart = startOfDayIST(now);
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60_000);
  const me = eq(bookings.mechanicId, actor.userId);
  const db = requireDb();
  const [[mechanic], [scheduled], [done], [next]] = await Promise.all([
    db.select({ isOnline: mechanics.isOnline }).from(mechanics).where(eq(mechanics.id, actor.userId)).limit(1),
    db
      .select({ n: count() })
      .from(bookings)
      .where(and(me, eq(bookings.scheduledDate, today), ne(bookings.status, "cancelled"))),
    db
      .select({ n: count(), paise: sql<string>`COALESCE(SUM(${bookings.totalDuePaise}), 0)` })
      .from(bookings)
      .where(and(me, eq(bookings.status, "completed"), gte(bookings.completedAt, dayStart), lt(bookings.completedAt, dayEnd))),
    db
      .select(jobColumns)
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(and(me, inArray(bookings.status, OPEN_JOB)))
      .orderBy(sql`${bookings.status} = 'assigned'`, asc(bookings.scheduledDate), asc(bookings.timeSlot), asc(bookings.id))
      .limit(1),
  ]);
  if (!mechanic) throw new AppError("NOT_FOUND");
  return {
    isOnline: mechanic.isOnline,
    today,
    summary: { jobsToday: Number(scheduled?.n ?? 0), doneToday: Number(done?.n ?? 0), collectedTodayPaise: Number(done?.paise ?? 0) },
    nextJob: next ? withoutStreet(next) : null,
  };
}

/**
 * The assigned mechanic's view (P3-T08): address + pin, job details, the customer's name and —
 * only inside the NFR-S-05 window — their number, and how many start-code tries are left.
 * Never the OTP itself.
 */
export async function getBookingForMechanic(actor: Actor, id: string, { now = new Date() }: { now?: Date } = {}) {
  const [row] = await requireDb()
    .select({
      ...partyColumns,
      lat: bookings.lat,
      lng: bookings.lng,
      customerName: profiles.fullName,
      customerPhone: profiles.phone,
      otpAttempts: bookingOtps.attempts,
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .innerJoin(profiles, eq(profiles.id, bookings.customerId))
    .leftJoin(bookingOtps, eq(bookingOtps.bookingId, bookings.id))
    .where(and(eq(bookings.id, id), eq(bookings.mechanicId, actor.userId)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  const { mechanicId: _assigned, customerName, customerPhone, otpAttempts, ...booking } = row;
  // Q19: a week after the job ended, the street line, landmark and map pin are gone.
  const street = streetVisible(row, now);
  const scrap = row.serviceKind === "scrap";
  const [estimate, scrapOffer, events, photos] = await Promise.all([
    HAS_ESTIMATE.includes(row.status) && !scrap ? visibleEstimate(id, row.category.id) : null,
    HAS_ESTIMATE.includes(row.status) && scrap ? visibleScrapOffer(id) : null,
    eventsFor(id, false),
    photosFor(id),
  ]);
  return {
    ...booking,
    addressSnapshot: addressForTechnician(row.addressSnapshot, street),
    lat: street ? row.lat : null,
    lng: street ? row.lng : null,
    streetHidden: !street,
    customer: { fullName: customerName, phone: phonesVisible(row.status, row.completedAt, now) ? customerPhone : null },
    startCodeTriesLeft: Math.max(0, MAX_OTP_ATTEMPTS - (otpAttempts ?? 0)),
    estimate,
    scrapOffer,
    events: events as PublicBookingEvent[],
    photos,
    plan: await planVisitFor(actor.userId, row.customerPlanId, row.status === "cancelled"),
  };
}

/**
 * A plan visit as the technician sees it (P9-T09, 06 §18.3): the receipt, and what GharCare pays
 * them for it — the purchase's snapshot, for partners only (in-house technicians get no ledger
 * entries, ADR-028) and never on a cancelled visit (the ledger pays it only on a finished one). Null
 * for an ordinary job.
 */
export async function planVisitFor(mechanicId: string, customerPlanId: string | null, cancelled = false) {
  if (!customerPlanId) return null;
  const [row] = await requireDb()
    .select({ pay: customerPlans.technicianPayPaise, employmentType: mechanics.employmentType })
    .from(customerPlans)
    .leftJoin(mechanics, eq(mechanics.id, mechanicId))
    .where(eq(customerPlans.id, customerPlanId))
    .limit(1);
  return { receiptNo: planReceiptNo(customerPlanId), payPaise: !cancelled && row?.employmentType === "partner" ? row.pay : null };
}

export type PlanVisitForMechanic = NonNullable<Awaited<ReturnType<typeof planVisitFor>>>;

export type MechanicBookingDetail = Awaited<ReturnType<typeof getBookingForMechanic>>;

/**
 * What the estimate builder needs (P3-T09): the job basics, the service's rate card, and — after
 * a revision — the previous estimate's lines and note to start from. Assigned mechanic only.
 */
export async function getEstimateBuilder(actor: Actor, id: string) {
  const [row] = await requireDb()
    .select({
      id: bookings.id,
      code: bookings.code,
      status: bookings.status,
      inspectionFeePaise: bookings.inspectionFeePaise,
      isWarrantyRevisit: bookings.isWarrantyRevisit, // P8-T13: labour lines must stay ₹0
      customerPlanId: bookings.customerPlanId, // P9-T09: "No visit fee (plan)"
      category: { id: serviceCategories.id, nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi, icon: serviceCategories.icon },
      rateCard: serviceCategories.rateCard,
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(and(eq(bookings.id, id), eq(bookings.mechanicId, actor.userId)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  const [previous] = await requireDb()
    .select({ items: estimates.items, note: estimates.note })
    .from(estimates)
    .where(eq(estimates.bookingId, id))
    .orderBy(desc(estimates.id))
    .limit(1);
  return { ...row, previous: previous ?? null };
}

export type EstimateBuilderData = Awaited<ReturnType<typeof getEstimateBuilder>>;

/**
 * What the weigh screen needs (P8-T18, 06 §16): the job basics, the service's buying rates (the
 * customer's rate only) and — after a revision — the previous offer's quantities. Assigned mechanic only.
 */
export async function getScrapWeigh(actor: Actor, id: string) {
  const [row] = await requireDb()
    .select({
      id: bookings.id,
      code: bookings.code,
      status: bookings.status,
      serviceKind: bookings.serviceKind,
      category: { id: serviceCategories.id, nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi, icon: serviceCategories.icon },
      buyRates: serviceCategories.buyRates,
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(and(eq(bookings.id, id), eq(bookings.mechanicId, actor.userId)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  const [previous] = await requireDb()
    .select({ items: scrapOffers.items, note: scrapOffers.note })
    .from(scrapOffers)
    .where(eq(scrapOffers.bookingId, id))
    .orderBy(desc(scrapOffers.id))
    .limit(1);
  const { buyRates, ...rest } = row;
  return {
    ...rest,
    rates: buyRates.map(({ margin_paise: _m, ...r }) => r),
    previous: previous ? { qty: Object.fromEntries(previous.items.map((i) => [i.key, i.qty])), note: previous.note } : null,
  };
}

export type ScrapWeighData = Awaited<ReturnType<typeof getScrapWeigh>>;

// ── Staff ─────────────────────────────────────────────────────────────────────

export const ADMIN_PAGE_SIZE = 25;

export type AdminBookingFilters = {
  status?: BookingStatus;
  city?: string;
  categoryId?: string;
  /** app | phone | whatsapp | walk_in (P2-T14). */
  source?: BookingSource;
  /** Scheduled date range, YYYY-MM-DD (inclusive). */
  dateFrom?: string;
  dateTo?: string;
  /** Booking code (whole or part, e.g. "00042") or the customer's 10-digit mobile. */
  q?: string;
  /** One technician's jobs (partner detail, P3-T05). */
  mechanicId?: string;
  /** One customer's bookings (the command palette, AC-T02). */
  customerId?: string;
  sort?: AdminBookingSort;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Turns the search box into a filter: a mobile number matches the customer, anything else the code. */
function searchFilter(q: string): SQL | undefined {
  const compact = q.replace(/[\s-]/g, "");
  const phone = compact.match(/^(?:\+?91)?([6-9]\d{9})$/);
  if (phone) return eq(profiles.phone, `+91${phone[1]}`);
  const code = q.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
  return code ? like(bookings.code, `%${code}%`) : undefined;
}

/** The filters shared by the table and its export, city scope included. */
function adminBookingWhere(actor: Actor, filters: AdminBookingFilters): SQL | undefined {
  const scope = cityScope(actor);
  const { status, city, categoryId, source, dateFrom, dateTo, q, mechanicId, customerId } = filters;
  const where: SQL[] = [];
  if (status) where.push(eq(bookings.status, status));
  if (city) where.push(eq(bookings.city, city));
  if (scope) where.push(inArray(bookings.city, scope)); // staff city scope (AC-T01)
  if (categoryId && UUID.test(categoryId)) where.push(eq(bookings.categoryId, categoryId));
  if (source) where.push(eq(bookings.source, source));
  if (mechanicId && UUID.test(mechanicId)) where.push(eq(bookings.mechanicId, mechanicId));
  if (customerId && UUID.test(customerId)) where.push(eq(bookings.customerId, customerId));
  if (dateFrom && ISO_DAY.test(dateFrom)) where.push(gte(bookings.scheduledDate, dateFrom));
  if (dateTo && ISO_DAY.test(dateTo)) where.push(lte(bookings.scheduledDate, dateTo));
  const search = q?.trim() ? searchFilter(q) : undefined;
  if (search) where.push(search);
  return where.length ? and(...where) : undefined;
}

function adminBookingOrder({ sort, dir }: AdminBookingFilters): SQL[] {
  const by = dir === "asc" ? asc : desc;
  if (sort === "when") return [by(bookings.scheduledDate), by(bookings.timeSlot), by(bookings.id)];
  if (sort === "amount") return [by(bookings.totalDuePaise), by(bookings.id)];
  return [by(bookings.id)]; // uuidv7: newest first
}

function adminBookingRows(condition: SQL | undefined, filters: AdminBookingFilters) {
  return requireDb()
    .select({
      ...listColumns,
      city: bookings.city,
      source: bookings.source,
      customerId: bookings.customerId,
      customerName: profiles.fullName,
      customerPhone: profiles.phone,
      mechanicId: bookings.mechanicId,
      mechanicName: mechanicProfile.fullName,
      customerPlanId: bookings.customerPlanId, // P9-T09: the CSV's plan_receipt
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .innerJoin(profiles, eq(profiles.id, bookings.customerId))
    .leftJoin(mechanicProfile, eq(mechanicProfile.id, bookings.mechanicId))
    .where(condition)
    .orderBy(...adminBookingOrder(filters));
}

/** Staff bookings table (P2-T10, AC-T02): filters, search, sort, page-numbered with a total. */
export async function listBookingsForAdmin(actor: Actor, filters: AdminBookingFilters = {}) {
  if (!hasPermission(actor, "booking.view")) throw new AppError("FORBIDDEN");
  const pageSize = Math.min(Math.max(filters.pageSize ?? ADMIN_PAGE_SIZE, 1), 200);
  const page = Math.max(Math.floor(filters.page ?? 1), 1);
  const condition = adminBookingWhere(actor, filters);

  const [items, [totalRow]] = await Promise.all([
    adminBookingRows(condition, filters)
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    requireDb()
      .select({ n: count() })
      .from(bookings)
      .innerJoin(profiles, eq(profiles.id, bookings.customerId))
      .where(condition),
  ]);
  return { items, total: Number(totalRow?.n ?? 0), page, pageSize };
}

/** The table's rows for an export (AC-T02): same filters and order, up to `limit` rows. */
export async function listBookingsForExport(actor: Actor, filters: AdminBookingFilters, limit: number) {
  if (!hasPermission(actor, "booking.export")) throw new AppError("FORBIDDEN");
  return adminBookingRows(adminBookingWhere(actor, filters), filters).limit(limit);
}

export type AdminBookingRow = Awaited<ReturnType<typeof listBookingsForAdmin>>["items"][number];

/** Cities that have bookings, for the filter dropdown. */
export async function listBookingCitiesForAdmin(actor: Actor): Promise<string[]> {
  if (!hasPermission(actor, "booking.view")) throw new AppError("FORBIDDEN");
  const scope = cityScope(actor);
  const rows = await requireDb()
    .selectDistinct({ city: bookings.city })
    .from(bookings)
    .where(scope ? inArray(bookings.city, scope) : undefined)
    .orderBy(asc(bookings.city));
  return rows.map((r) => r.city).filter((c): c is string => Boolean(c));
}

/**
 * Approved mechanics for the assign picker, flagged with what the service will check: has the
 * booking's skill, is free in its date/slot, works that slot (P9-T03), and no block in the chat between
 * them and the customer (P9-T14). Skilled + free first, then same city, then
 * in-house technicians while `dispatch_prefer_in_house` is on (ADR-028, P3-T15), then name.
 */
export async function listAssignableMechanics(actor: Actor, bookingId: string) {
  if (!hasPermission(actor, "booking.assign")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const [booking] = await db
    .select({ customerId: bookings.customerId, categoryId: bookings.categoryId, scheduledDate: bookings.scheduledDate, timeSlot: bookings.timeSlot, city: bookings.city })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!booking || !hasPermission(actor, "booking.assign", booking.city)) throw new AppError("NOT_FOUND");

  const [rows, skilled, busy, off, apart, preferInHouse] = await Promise.all([
    db
      .select({
        id: mechanics.id,
        fullName: profiles.fullName,
        phone: profiles.phone,
        baseCity: mechanics.baseCity,
        ratingAvg: mechanics.ratingAvg,
        employmentType: mechanics.employmentType,
      })
      .from(mechanics)
      .innerJoin(profiles, eq(profiles.id, mechanics.id))
      .where(and(eq(mechanics.status, "approved"), isNull(profiles.deletedAt), scopedMechanics(actor))),
    db.select({ id: mechanicSkills.mechanicId }).from(mechanicSkills).where(eq(mechanicSkills.categoryId, booking.categoryId)),
    db
      .select({ id: bookings.mechanicId })
      .from(bookings)
      .where(
        and(
          eq(bookings.scheduledDate, booking.scheduledDate),
          eq(bookings.timeSlot, booking.timeSlot),
          notInArray(bookings.status, [...FINAL_STATUSES]),
          ne(bookings.id, bookingId),
        ),
      ),
    // Who doesn't work this weekday + slot (P9-T03, 06 §3.1).
    db
      .select({ id: mechanicWeeklyOff.mechanicId })
      .from(mechanicWeeklyOff)
      .where(and(eq(mechanicWeeklyOff.weekday, weekdayOf(booking.scheduledDate)), eq(mechanicWeeklyOff.timeSlot, booking.timeSlot))),
    blockedTechnicians([booking.customerId]),
    getSetting("dispatch_prefer_in_house"),
  ]);
  const skilledIds = new Set(skilled.map((r) => r.id));
  const busyIds = new Set(busy.map((r) => r.id).filter(Boolean));
  const offIds = new Set(off.map((r) => r.id));
  // Masked roles get masked numbers here too (09 §2, P8-T05): the list goes to the browser.
  const phoneOf = seesFullPhones(actor) ? (phone: string) => phone : maskPhone;
  const list = rows.map(({ employmentType, ...m }) => ({
    ...m,
    phone: phoneOf(m.phone),
    inHouse: employmentType === "in_house",
    hasSkill: skilledIds.has(m.id),
    busy: busyIds.has(m.id),
    offSchedule: offIds.has(m.id),
    chatBlocked: apart.get(booking.customerId)?.has(m.id) ?? false,
    sameCity: m.baseCity === booking.city,
  }));
  const score = (m: (typeof list)[number]) =>
    (m.hasSkill && !m.busy && !m.offSchedule && !m.chatBlocked ? 0 : m.hasSkill ? 1 : 2) * 4 + (m.sameCity ? 0 : 2) + (preferInHouse && !m.inHouse ? 1 : 0);
  return list.sort((a, b) => score(a) - score(b) || (a.fullName ?? "").localeCompare(b.fullName ?? ""));
}

export type AssignableMechanic = Awaited<ReturnType<typeof listAssignableMechanics>>[number];

/** Technicians in the staff member's cities (or with no city yet); undefined = no limit (AC-T01). */
function scopedMechanics(actor: Actor): SQL | undefined {
  const scope = cityScope(actor);
  return scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined;
}

/** Full booking for the admin console: everything except the start OTP. */
export async function getBookingForAdmin(actor: Actor, id: string) {
  if (!hasPermission(actor, "booking.view")) throw new AppError("FORBIDDEN");
  const [row] = await requireDb()
    .select({
      booking: bookings,
      category: listColumns.category,
      customer: { id: profiles.id, fullName: profiles.fullName, phone: profiles.phone },
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .innerJoin(profiles, eq(profiles.id, bookings.customerId))
    .where(eq(bookings.id, id))
    .limit(1);
  // Another city's booking answers like a missing one (09 §2).
  if (!row || !hasPermission(actor, "booking.view", row.booking.city)) throw new AppError("NOT_FOUND");
  const events = (await eventsFor(id, true)) as BookingEvent[];
  return {
    ...row.booking,
    category: row.category,
    customer: row.customer,
    mechanic: row.booking.mechanicId ? await getMechanicPublic(row.booking.mechanicId) : null,
    events,
    /** Display names for everyone the events mention (actors + assigned/previous mechanics). */
    names: await namesFor(events),
    photos: await photosFor(id),
    /** P7-T07: for `payment.view` in the city once the booking is paid; `number` null = issued on the first download. */
    invoice:
      row.booking.paymentStatus !== "unpaid" && hasPermission(actor, "payment.view", row.booking.city) ? { number: await invoiceNumberOf(id) } : null,
    /** P7-T08: payments with their refunds, for `payment.view` in the city (else null). */
    payments: await paymentsForAdmin(actor, row.booking),
    feeCarriedTo: await carriedToOf(row.booking.feeCarriedTo),
    /** P8-T18: every weighing of a scrap pickup, newest first, with GharCare's margin. */
    scrapOffers:
      row.booking.serviceKind === "scrap" ? await requireDb().select().from(scrapOffers).where(eq(scrapOffers.bookingId, id)).orderBy(desc(scrapOffers.id)) : [],
    /** P9-T09: the plan this visit uses — its receipt, name and the technician's pay per visit. */
    plan: row.booking.customerPlanId ? await planOfVisit(row.booking.customerPlanId) : null,
  };
}

async function planOfVisit(customerPlanId: string) {
  const [cp] = await requireDb()
    .select({ nameEn: customerPlans.nameEn, nameHi: customerPlans.nameHi, technicianPayPaise: customerPlans.technicianPayPaise })
    .from(customerPlans)
    .where(eq(customerPlans.id, customerPlanId))
    .limit(1);
  return { receiptNo: planReceiptNo(customerPlanId), nameEn: cp?.nameEn ?? "", nameHi: cp?.nameHi ?? "", technicianPayPaise: cp?.technicianPayPaise ?? 0 };
}

async function namesFor(events: BookingEvent[]): Promise<Record<string, string | null>> {
  const ids = new Set<string>();
  for (const e of events) {
    if (e.actorId) ids.add(e.actorId);
    const p = (e.payload ?? {}) as { mechanicId?: unknown; previousMechanicId?: unknown };
    for (const v of [p.mechanicId, p.previousMechanicId]) if (typeof v === "string") ids.add(v);
  }
  if (ids.size === 0) return {};
  const rows = await requireDb().select({ id: profiles.id, fullName: profiles.fullName }).from(profiles).where(inArray(profiles.id, [...ids]));
  return Object.fromEntries(rows.map((r) => [r.id, r.fullName]));
}
