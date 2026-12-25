import "server-only";
import { randomInt } from "node:crypto";
import type { z } from "zod";
import { and, count, eq, gt, gte, inArray, isNull, sql } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import {
  addresses,
  bookingLiveLocation,
  bookingRoutes,
  bookingEvents,
  bookingOtps,
  bookings,
  customerPlans,
  profiles,
  referrals,
  serviceCategories,
  type AddressSnapshot,
} from "@/lib/db/schema";
import type { ActorType, BookingSource, BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission, isStaff } from "@/lib/auth/permissions";
import { getAllSettings, getSetting } from "@/lib/data/settings";
import { isAddressServed } from "@/lib/data/areas";
import { writeAudit } from "./audit";
import { slotProblem, startOfDayIST } from "@/lib/bookings/slots";
import { roomIn } from "@/lib/bookings/capacity";
import { loadCapacityPool } from "@/lib/data/slot-capacity";
import { canCancel, canReschedule, cancellationFeeFor, isFinal } from "@/lib/bookings/state";
import { awaitingReview } from "@/lib/bookings/warranty";
import {
  cancelBookingInput,
  createBookingInput,
  rescheduleBookingInput,
  type CreateBookingInput,
  type RescheduleBookingInput,
} from "@/lib/validation/booking";
import { nextBookingCode } from "./booking-code";
import { dispatchAfterCommit, withdrawOpenOffer } from "./dispatch";
import { notifyBookingEvent } from "./notify";
import { couponForBooking } from "./coupons";
import { discountFor } from "@/lib/coupons/rules";
import { planReceiptNo, planUseProblem, planVisitReturns } from "@/lib/plans/purchase";
import { todayIST } from "@/lib/utils/dates";

/*
 * Booking writes (06-module-booking §2, §3, §7; 03-data-model §4). Each function is one
 * transaction: lock → check → write → `booking_events` row + its notifications (06 §13). Network
 * calls (dispatch, push, later SMS) happen after commit.
 *
 * Errors (06 §10): VALIDATION, NOT_FOUND (not yours / doesn't exist), FORBIDDEN (wrong role),
 * SLOT_UNAVAILABLE, SLOT_FULL (P9-T04), AREA_NOT_SERVICEABLE, DAILY_LIMIT_REACHED, DUPLICATE_REQUEST,
 * INVALID_TRANSITION (booking already final), NOT_ALLOWED (policy says no in this status).
 */

/** NFR-S-06: bookings a customer may create themselves per India calendar day. */
export const MAX_BOOKINGS_PER_DAY = 5;
/** A repeated client_request_id inside this window returns the original booking (06 §9). */
export const IDEMPOTENCY_WINDOW_MS = 10 * 60 * 1000;

type Clock = { now?: Date };

export type CreatedBooking = { id: string; code: string; duplicate: boolean };

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  return parsed.data;
}

export function newOtp(): string {
  return String(randomInt(0, 10_000)).padStart(4, "0");
}

/** Serializes one customer's booking writes, so the daily limit and idempotency hold under races. */
export async function lockCustomer(tx: Tx, userId: string) {
  const [row] = await tx.select({ id: profiles.id, isBlocked: profiles.isBlocked }).from(profiles).where(eq(profiles.id, userId)).for("update");
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** Locks the customer a booking is for; staff may have blocked them (AC-T05, 09 §6.2). */
export async function lockBookingCustomer(tx: Tx, userId: string) {
  if ((await lockCustomer(tx, userId)).isBlocked) throw new AppError("CUSTOMER_BLOCKED");
}

async function lockBooking(tx: Tx, id: string) {
  const [row] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
  return row ?? null;
}

// ── createBooking ─────────────────────────────────────────────────────────────

export async function createBooking(actor: Actor, input: CreateBookingInput, { now = new Date() }: Clock = {}): Promise<CreatedBooking> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const data = parse(createBookingInput, input);
  const settings = await getAllSettings();
  // Maintenance (AC-T07, 09 §6.8): customers can't book; staff phone bookings still work.
  if (settings.maintenance_mode) throw new AppError("BOOKINGS_PAUSED");
  const enabled = settings.slots_enabled;
  const pausedCities = settings.customer_signups_paused_cities.map((c) => c.toLowerCase());

  const created = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockBookingCustomer(tx, actor.userId);

      // Same request again (double tap, retry after a timeout): hand back the first booking.
      if (data.clientRequestId) {
        const [existing] = await tx
          .select({ id: bookings.id, code: bookings.code, createdAt: bookings.createdAt })
          .from(bookings)
          .where(and(eq(bookings.customerId, actor.userId), eq(bookings.clientRequestId, data.clientRequestId)))
          .limit(1);
        if (existing) {
          if (now.getTime() - existing.createdAt.getTime() > IDEMPOTENCY_WINDOW_MS) throw new AppError("DUPLICATE_REQUEST");
          return { id: existing.id, code: existing.code, duplicate: true };
        }
      }

      const [address] = await tx
        .select()
        .from(addresses)
        .where(and(eq(addresses.id, data.addressId), eq(addresses.userId, actor.userId), isNull(addresses.deletedAt)))
        .limit(1);

      return insertBookingTx(tx, {
        data,
        address: address ?? null,
        customerId: actor.userId,
        createdBy: actor.userId,
        source: "app",
        actor: { type: "customer", id: actor.userId },
        checkCapacity: true,
        now,
        enabled,
        requirePin: true,
        couponCode: data.couponCode,
          customerPlanId: data.customerPlanId,
        beforeInsert: async () => {
          const [today] = await tx
            .select({ n: count() })
            .from(bookings)
            .where(
              and(
                eq(bookings.customerId, actor.userId),
                eq(bookings.createdBy, actor.userId), // assisted bookings don't count (06 §11)
                gte(bookings.createdAt, startOfDayIST(now)),
              ),
            );
          if ((today?.n ?? 0) >= MAX_BOOKINGS_PER_DAY) throw new AppError("DAILY_LIMIT_REACHED");
          // A city paused for new customers (AC-T07): only people who have booked before.
          if (address && pausedCities.includes(address.city.toLowerCase())) {
            const [before] = await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.customerId, actor.userId)).limit(1);
            if (!before) throw new AppError("NEW_CUSTOMERS_PAUSED");
          }
        },
      });
    }),
  );
  if (!created.duplicate) await dispatchAfterCommit(created.id, now); // auto-dispatch (P4-T07)
  return created;
}

type BookingData = Pick<
  z.output<typeof createBookingInput>,
  "categoryId" | "scheduledDate" | "timeSlot" | "issueTags" | "issueNote" | "clientRequestId"
>;

/**
 * The part of booking creation shared by the app (createBooking) and staff (adminCreateBooking,
 * lib/services/admin-bookings.ts): slot rules, active service, live city, then the booking, its
 * start OTP and the `created` event — inside the caller's transaction, after the caller has locked
 * the customer. `beforeInsert` runs the caller's own limit check once the common checks pass.
 */
export async function insertBookingTx(
  tx: Tx,
  args: {
    data: BookingData;
    address: typeof addresses.$inferSelect | null;
    customerId: string;
    createdBy: string;
    source: BookingSource;
    actor: { type: ActorType; id: string };
    now: Date;
    enabled: readonly TimeSlot[];
    /** The customer's own booking needs a pin or a `location_unconfirmed` address (P4-T04); staff's doesn't. */
    requirePin: boolean;
    /** P9-T01 (06 §17): the customer's coupon or referral code; checked again here with the coupon locked. */
    couponCode?: string | null;
    /** P9-T04 (06 §3.2): the customer's own booking needs room in the slot; staff decide for themselves. */
    checkCapacity?: boolean;
    /** P9-T09 (06 §18.3): the customer's plan pays for this visit (no visit fee, no coupon); row locked last. */
    customerPlanId?: string | null;
    beforeInsert?: () => Promise<void>;
  },
): Promise<CreatedBooking> {
  const { data, address, now } = args;
  const problem = slotProblem(data.scheduledDate, data.timeSlot, { now, enabled: args.enabled });
  if (problem) throw new AppError("SLOT_UNAVAILABLE", problem);
  if (!address || address.userId !== args.customerId || address.deletedAt) throw new AppError("NOT_FOUND", "address");
  // P4-T04 (06 §2): an old address without a pin gets one first; one saved without a pin on
  // purpose (no map, 05 §4 mitigation 8) is booked with the flag, and staff confirm by phone.
  const pinned = address.lat !== null && address.lng !== null;
  if (!pinned && args.requirePin && !address.locationUnconfirmed) throw new AppError("LOCATION_REQUIRED");

  const [category] = await tx
    .select({ id: serviceCategories.id, fee: serviceCategories.inspectionFeePaise, kind: serviceCategories.kind })
    .from(serviceCategories)
    .where(and(eq(serviceCategories.id, data.categoryId), eq(serviceCategories.isActive, true)))
    .limit(1);
  if (!category) throw new AppError("NOT_FOUND", "category");

  // P4-T05 (06 §2): a pinned address by its pin (inside an active circle), one without a pin by its city.
  if (!(await isAddressServed(address, tx))) throw new AppError("AREA_NOT_SERVICEABLE");
  if (args.checkCapacity) await assertSlotHasRoom(tx, { city: address.city, categoryId: category.id, date: data.scheduledDate, slot: data.timeSlot });

  await args.beforeInsert?.();

  // P7-T08 (06 §7): with the setting on, the customer's unpaid late-cancel fees ride on this booking —
  // never on a scrap pickup, which has no bill (P8-T18, 06 §16); they wait for the next repair.
  const scrap = category.kind === "scrap";
  const owed = !scrap && (await getSetting("late_cancel_fee_next_booking")) ? await owedLateFees(tx, args.customerId, { lock: true }) : [];
  // P9-T09 (06 §18.3): a plan visit — the plan row locked after the customer and their bookings.
  const plan = args.customerPlanId ? await lockUsablePlan(tx, { ...args, customerPlanId: args.customerPlanId, addressId: address.id, categoryId: category.id, scrap, day: data.scheduledDate }) : null;
  const fee = scrap || plan ? 0 : category.fee;
  const carriedPaise = owed.reduce((sum, b) => sum + b.feePaise, 0);
  // The discount is on the visit's own bill, never on a carried fee (06 §17.1); recomputed at the estimate.
  const applied = args.couponCode
    ? await couponForBooking(tx, { customerId: args.customerId, code: args.couponCode, category: { id: category.id, kind: category.kind, fee }, now })
    : null;
  const discountPaise = discountFor(applied?.snapshot ?? null, fee);

  const snapshot: AddressSnapshot = {
    label: address.label,
    line1: address.line1,
    area: address.area,
    landmark: address.landmark,
    city: address.city,
    pincode: address.pincode,
  };
  const id = uuidv7();
  const code = await nextBookingCode(tx, now);
  await tx.insert(bookings).values({
    id,
    code,
    customerId: args.customerId,
    categoryId: category.id,
    serviceKind: category.kind,
    status: "pending",
    addressSnapshot: snapshot,
    lat: address.lat,
    lng: address.lng,
    // Auto-dispatch starts right after commit; a booking without a pin stays manual (06 §4).
    dispatchRetryAt: address.lat !== null && address.lng !== null ? now : null,
    scheduledDate: data.scheduledDate,
    timeSlot: data.timeSlot,
    issueTags: data.issueTags,
    issueNote: data.issueNote,
    inspectionFeePaise: fee,
    cancellationFeePaise: carriedPaise,
    couponId: applied?.couponId ?? null,
    coupon: applied?.snapshot ?? null,
    discountPaise,
    customerPlanId: plan?.id ?? null,
    totalDuePaise: fee + carriedPaise - discountPaise,
    clientRequestId: data.clientRequestId,
    source: args.source,
    createdBy: args.createdBy,
    flags: pinned ? [] : ["location_unconfirmed"],
    createdAt: now, // same clock as the daily-limit and idempotency checks
  });
  await tx.insert(bookingOtps).values({ bookingId: id, otp: newOtp() });
  // A friend's code (P9-T02, 06 §17.2): the referral waits for this booking to be paid.
  if (applied?.referrerId) await tx.insert(referrals).values({ id: uuidv7(), referrerId: applied.referrerId, refereeId: args.customerId, bookingId: id });
  await tx.insert(bookingEvents).values({
    bookingId: id,
    actorType: args.actor.type,
    actorId: args.actor.id,
    toStatus: "pending",
    event: "created",
    payload: {
      code,
      ...(args.source === "app" ? {} : { source: args.source }),
      ...(carriedPaise > 0 ? { carriedFeePaise: carriedPaise } : {}),
      ...(applied ? { coupon: applied.snapshot.code, discountPaise } : {}),
      ...(plan ? { customerPlanId: plan.id, plan: planReceiptNo(plan.id) } : {}),
    },
  });
  if (owed.length > 0) {
    await tx
      .update(bookings)
      .set({ feeCarriedTo: id })
      .where(inArray(bookings.id, owed.map((b) => b.id)));
    await tx.insert(bookingEvents).values(
      owed.map((b) => ({
        bookingId: b.id,
        actorType: args.actor.type,
        actorId: args.actor.id,
        event: "fee_carried",
        payload: { toBookingId: id, toCode: code, amountPaise: b.feePaise },
      })),
    );
  }
  await notifyBookingEvent(tx, { bookingId: id, event: "created", actor: args.actor.type, now });
  return { id, code, duplicate: false };
}

/**
 * The plan that pays for a visit (P9-T09, 06 §18.3), locked: this customer's, for this address and
 * service, usable on the visit's day (`planUseProblem`); a coupon or friend's code can't come with
 * it. Uses one visit (`visits_used` + 1); `cancelBooking` gives it back.
 */
async function lockUsablePlan(
  tx: Tx,
  q: { customerPlanId: string; customerId: string; addressId: string; categoryId: string; scrap: boolean; day: string; couponCode?: string | null; now: Date },
): Promise<{ id: string }> {
  if (q.couponCode) throw new AppError("PLAN_WITH_COUPON");
  const [cp] = await tx.select().from(customerPlans).where(eq(customerPlans.id, q.customerPlanId)).for("update");
  if (!cp || q.scrap || cp.customerId !== q.customerId || cp.addressId !== q.addressId || cp.categoryId !== q.categoryId) throw new AppError("PLAN_NOT_USABLE");
  const problem = planUseProblem(cp, { today: todayIST(q.now), day: q.day });
  if (problem) throw new AppError(problem);
  await tx.update(customerPlans).set({ visitsUsed: sql`${customerPlans.visitsUsed} + 1` }).where(eq(customerPlans.id, cp.id));
  return { id: cp.id };
}

/**
 * Late-cancel fees the customer still owes (06 §7, P7-T08): cancelled, unpaid, fee > 0, not yet
 * carried to another booking. `lock` (inside the booking transaction, customer already locked)
 * locks those rows so the fee is carried once.
 */
export async function owedLateFees(tx: Tx, customerId: string, { lock = false } = {}): Promise<{ id: string; code: string; feePaise: number }[]> {
  const query = tx
    .select({ id: bookings.id, code: bookings.code, feePaise: bookings.cancellationFeePaise })
    .from(bookings)
    .where(
      and(
        eq(bookings.customerId, customerId),
        eq(bookings.status, "cancelled"),
        eq(bookings.paymentStatus, "unpaid"),
        isNull(bookings.feeCarriedTo),
        gt(bookings.cancellationFeePaise, 0),
      ),
    )
    .orderBy(bookings.id);
  return lock ? query.for("update") : query;
}

// ── cancelBooking ─────────────────────────────────────────────────────────────

export type CancelledBooking = { id: string; status: "cancelled"; cancellationFeePaise: number; totalDuePaise: number };

export async function cancelBooking(actor: Actor, id: string, reason?: string | null): Promise<CancelledBooking> {
  const by: ActorType | null = isStaff(actor) ? "admin" : actor.role === "customer" ? "customer" : null;
  if (!by || (by === "admin" && !hasPermission(actor, "booking.cancel"))) throw new AppError("FORBIDDEN");
  const { reason: why } = parse(cancelBookingInput, { reason });
  if (by === "admin" && !why) throw new AppError("VALIDATION", "reason required");
  const lateFee = await getSetting("late_cancel_fee_paise");

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const booking = await lockBooking(tx, id);
      if (!booking || (by === "customer" && booking.customerId !== actor.userId)) throw new AppError("NOT_FOUND");
      if (by === "admin" && !hasPermission(actor, "booking.cancel", booking.city)) throw new AppError("NOT_FOUND"); // another city's (09 §2)
      if (isFinal(booking.status)) throw new AppError("INVALID_TRANSITION");
      if (!canCancel(booking.status, by)) throw new AppError("NOT_ALLOWED");

      const fee = cancellationFeeFor(booking.status, by, lateFee, booking.serviceKind);
      await withdrawOpenOffer(tx, id, "cancelled", { type: by, id: actor.userId });
      // Location sharing ends with the trip (07 §7): no live point outlives the cancellation.
      await tx.delete(bookingLiveLocation).where(eq(bookingLiveLocation.bookingId, id));
      await tx.delete(bookingRoutes).where(eq(bookingRoutes.bookingId, id));
      // 06 §8: nothing was delivered on a cancelled booking, so only the cancellation fee is due —
      // its own late fee plus any carried over from an earlier booking (P7-T08), which stays owed.
      const carried = booking.cancellationFeePaise;
      const totalDue = carried + fee;
      await tx
        .update(bookings)
        .set({
          status: "cancelled",
          cancelledBy: by,
          cancelReason: why,
          cancellationFeePaise: totalDue,
          totalDuePaise: totalDue,
          discountPaise: 0, // the coupon is free again (06 §17.1)
          cancelledAt: new Date(),
        })
        .where(eq(bookings.id, id));
      // …and so is a friend's code: the customer may use one again (06 §17.2).
      await tx.delete(referrals).where(and(eq(referrals.bookingId, id), eq(referrals.status, "pending")));
      // A plan visit not started yet goes back to the plan (P9-T09, 06 §18.3; lock order booking → plan).
      const planBack = planVisitReturns(booking);
      if (planBack) {
        await tx
          .update(customerPlans)
          .set({ visitsUsed: sql`${customerPlans.visitsUsed} - 1` })
          .where(and(eq(customerPlans.id, booking.customerPlanId!), gt(customerPlans.visitsUsed, 0)));
      }
      await tx.insert(bookingEvents).values({
        bookingId: id,
        actorType: by,
        actorId: actor.userId,
        fromStatus: booking.status,
        toStatus: "cancelled",
        event: "cancelled",
        payload: { reason: why, feePaise: fee, ...(carried > 0 ? { carriedFeePaise: carried } : {}), ...(planBack ? { planVisitReturned: true } : {}) },
      });
      await notifyBookingEvent(tx, { bookingId: id, event: "cancelled", actor: by });
      if (by === "admin") {
        await writeAudit(tx, actor, {
          action: "booking.cancel",
          targetTable: "bookings",
          targetId: id,
          payload: { fromStatus: booking.status, reason: why },
        });
      }
      return { id, status: "cancelled" as const, cancellationFeePaise: totalDue, totalDuePaise: totalDue };
    }),
  );
}

/** SLOT_FULL while `slot_capacity_enabled` and no technician is free for this service, city and slot (P9-T04, 06 §3.2). */
async function assertSlotHasRoom(tx: Tx, q: { city: string; categoryId: string; date: string; slot: TimeSlot; ignoreBookingId?: string }) {
  if (!(await getSetting("slot_capacity_enabled"))) return;
  const pool = await loadCapacityPool(tx, { city: q.city, categoryId: q.categoryId, dates: [q.date], ignoreBookingId: q.ignoreBookingId });
  if (roomIn(pool, q.date, q.slot) <= 0) throw new AppError("SLOT_FULL");
}

// ── rescheduleBooking ─────────────────────────────────────────────────────────

export type RescheduledBooking = { id: string; scheduledDate: string; timeSlot: TimeSlot; status: BookingStatus };

/**
 * Owner moves the visit to another date/slot while nobody is on the way yet. An assigned
 * mechanic stays assigned (told by `job_rescheduled`, 06 §13; they can drop if it doesn't suit).
 */
export async function rescheduleBooking(
  actor: Actor,
  id: string,
  input: RescheduleBookingInput,
  { now = new Date() }: Clock = {},
): Promise<RescheduledBooking> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const data = parse(rescheduleBookingInput, input);
  const enabled = await getSetting("slots_enabled");

  const rescheduled = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const booking = await lockBooking(tx, id);
      if (!booking || booking.customerId !== actor.userId) throw new AppError("NOT_FOUND");
      if (!canReschedule(booking.status)) throw new AppError("NOT_ALLOWED");

      const result = { id, scheduledDate: data.scheduledDate, timeSlot: data.timeSlot, status: booking.status };
      if (booking.scheduledDate === data.scheduledDate && booking.timeSlot === data.timeSlot) return result;

      const problem = slotProblem(data.scheduledDate, data.timeSlot, { now, enabled });
      if (problem) throw new AppError("SLOT_UNAVAILABLE", problem);
      // P9-T09 (06 §18.3): a plan visit stays within the plan's last day.
      if (booking.customerPlanId) {
        const [cp] = await tx.select({ endsOn: customerPlans.endsOn }).from(customerPlans).where(eq(customerPlans.id, booking.customerPlanId)).limit(1);
        if (!cp?.endsOn || data.scheduledDate > cp.endsOn) throw new AppError("PLAN_AFTER_END");
      }
      // P9-T04 (06 §3.2): room in the new slot, leaving this booking itself out of the count.
      if (booking.city) await assertSlotHasRoom(tx, { city: booking.city, categoryId: booking.categoryId, date: data.scheduledDate, slot: data.timeSlot, ignoreBookingId: id });

      // Still looking for a technician: the open offer was for the old slot — start again (06 §4).
      // A re-visit waiting for staff (P8-T13) isn't dispatched yet, so nothing starts.
      const pending = booking.status === "pending" && !awaitingReview(booking);
      if (pending) await withdrawOpenOffer(tx, id, "rescheduled", { type: "customer", id: actor.userId });
      await tx
        .update(bookings)
        .set({ scheduledDate: data.scheduledDate, timeSlot: data.timeSlot, ...(pending && booking.lat !== null ? { dispatchRetryAt: now } : {}) })
        .where(eq(bookings.id, id));
      await tx.insert(bookingEvents).values({
        bookingId: id,
        actorType: "customer",
        actorId: actor.userId,
        event: "rescheduled",
        payload: {
          from: { date: booking.scheduledDate, slot: booking.timeSlot },
          to: { date: data.scheduledDate, slot: data.timeSlot },
        },
      });
      await notifyBookingEvent(tx, { bookingId: id, event: "rescheduled", actor: "customer", now });
      return result;
    }),
  );
  if (rescheduled.status === "pending") await dispatchAfterCommit(id, now); // a waiting re-visit has no retry set: a no-op
  return rescheduled;
}
