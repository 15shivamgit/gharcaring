import "server-only";
import { and, between, count, eq, exists, gt, gte, inArray, isNotNull, isNull, lt, lte, ne, notExists, notInArray, or, sql } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { notifyBookingEvent } from "./notify";
import { bookingEvents, bookingOffers, bookings, chatBlocks, mechanicLocations, mechanicSkills, mechanicWeeklyOff, mechanics, profiles, type Booking } from "@/lib/db/schema";
import type { ActorType } from "@/lib/db/schema/enums";
import { FINAL_STATUSES } from "@/lib/bookings/state";
import { awaitingReview, preferOriginal } from "@/lib/bookings/warranty";
import { rankCandidates, type ScoreWeights } from "@/lib/bookings/dispatch-score";
import { blockBetween, blockedSides } from "@/lib/data/chat-blocks";
import { getAllSettings } from "@/lib/data/settings";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { todayIST } from "@/lib/utils/dates";
import { hasPermission } from "@/lib/auth/permissions";
import { distanceKm } from "@/lib/utils/geo";
import { STALE_ONLINE_MS } from "./locations";
import { writeAudit } from "./audit";
import { isPaused } from "@/lib/partners/performance";
import { weekdayOf } from "@/lib/mechanics/schedule";

/*
 * Auto-dispatch (P4-T07, 06-module-booking §4 "Implementation rules"). A booking is offered to
 * one mechanic at a time. Each *round* (one transaction, booking locked) first expires an overdue
 * offer, then makes the next offer — or records that nobody was found and retries in 2 min.
 * Every round counts as an attempt; at `max_dispatch_attempts` staff take over (`dispatch_exhausted`).
 *
 * Rounds run: right after a booking is created (`dispatchAfterCommit`), after a reject (same
 * transaction), from the booking status poll (`advanceDispatchIfDue`), the partner offer poll
 * (`advanceOwnOverdueOffers`, P4-T08) and from the cron sweep (`runDispatchSweep`). Once a day
 * `restartFutureDispatch` gives bookings that ran out of attempts a new cycle (P4-T10). Bookings without a pin are never auto-dispatched.
 */

/** A round that found nobody tries again after this. */
export const DISPATCH_RETRY_MS = 2 * 60_000;
/** A last-known location older than this doesn't count (same as the stale-online job). */
const FRESH_LOCATION_MS = STALE_ONLINE_MS;
const ACCEPTANCE_WINDOW_MS = 30 * 24 * 60 * 60_000;
const KM_PER_DEGREE = 111.045;
const SWEEP_LIMIT = 100;
const SWEEP_BUDGET_MS = 60_000;

type DispatchConfig = { enabled: boolean; timeoutSeconds: number; radiusKm: number; maxAttempts: number; preferInHouse: boolean; weights: ScoreWeights };

async function dispatchConfig(): Promise<DispatchConfig> {
  const s = await getAllSettings();
  return {
    enabled: s.auto_dispatch_enabled,
    timeoutSeconds: s.offer_timeout_seconds,
    radiusKm: s.dispatch_radius_km,
    maxAttempts: s.max_dispatch_attempts,
    preferInHouse: s.dispatch_prefer_in_house,
    weights: s.dispatch_score_weights,
  };
}

export type RoundOutcome =
  | { outcome: "offered"; offerId: string; mechanicId: string }
  | { outcome: "no_candidates" | "exhausted" | "waiting" | "skipped" };

type By = { type: ActorType; id: string | null };
const SYSTEM: By = { type: "system", id: null };

async function event(tx: Tx, bookingId: string, name: string, payload: Record<string, unknown>, by: By = SYSTEM, status?: { from: Booking["status"]; to: Booking["status"] }) {
  await tx.insert(bookingEvents).values({
    bookingId,
    actorType: by.type,
    actorId: by.id,
    fromStatus: status?.from ?? null,
    toStatus: status?.to ?? null,
    event: name,
    payload,
  });
}

async function lockBooking(tx: Tx, id: string): Promise<Booking | null> {
  const [row] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
  return row ?? null;
}

/** A warranty re-visit's original technician (P8-T13); null for any other booking. */
async function originalMechanic(tx: Tx, booking: Booking): Promise<string | null> {
  if (!booking.isWarrantyRevisit || !booking.parentBookingId) return null;
  const [parent] = await tx.select({ mechanicId: bookings.mechanicId }).from(bookings).where(eq(bookings.id, booking.parentBookingId)).limit(1);
  return parent?.mechanicId ?? null;
}

/** An unfinished booking already assigned to them in the same date + slot. */
const busyIn = (booking: Pick<Booking, "id" | "scheduledDate" | "timeSlot">) =>
  and(
    eq(bookings.scheduledDate, booking.scheduledDate),
    eq(bookings.timeSlot, booking.timeSlot),
    notInArray(bookings.status, [...FINAL_STATUSES]),
    ne(bookings.id, booking.id),
  );

/** A `mechanic_weekly_off` row for the booking's weekday + slot: the technician doesn't work then (P9-T03, 06 §3.1). */
const offIn = (mechanicId: string | typeof mechanics.id, booking: Pick<Booking, "scheduledDate" | "timeSlot">) =>
  and(
    eq(mechanicWeeklyOff.mechanicId, mechanicId),
    eq(mechanicWeeklyOff.weekday, weekdayOf(booking.scheduledDate)),
    eq(mechanicWeeklyOff.timeSlot, booking.timeSlot),
  );

/** Is this technician off in the booking's slot? (staff Offer / Assign, P9-T03) */
export async function isOffSchedule(tx: Tx, mechanicId: string, booking: Pick<Booking, "scheduledDate" | "timeSlot">): Promise<boolean> {
  const [row] = await tx.select({ one: sql`1` }).from(mechanicWeeklyOff).where(offIn(mechanicId, booking)).limit(1);
  return Boolean(row);
}

/**
 * Who may get this booking's next offer, best first (06 §4): approved, online, not paused (AC-T06), skilled, fresh
 * location inside `LEAST(dispatch radius, own service radius)`, free in the slot, never offered
 * this booking, no other open offer on their screen, and no block in the chat between them and the
 * customer (P9-T14, 06 §19.6).
 */
export async function findNearbyMechanics(tx: Tx, booking: Booking, cfg: DispatchConfig, now: Date) {
  if (booking.lat === null || booking.lng === null) return [];
  const { lat, lng } = booking;
  const db = requireDb();
  const dLat = cfg.radiusKm / KM_PER_DEGREE;
  const dLng = cfg.radiusKm / (KM_PER_DEGREE * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  const distanceKm = sql<number>`(12742 * ASIN(SQRT(POW(SIN(RADIANS(${mechanicLocations.lat} - ${lat}) / 2), 2) + COS(RADIANS(${lat})) * COS(RADIANS(${mechanicLocations.lat})) * POW(SIN(RADIANS(${mechanicLocations.lng} - ${lng}) / 2), 2))))`;
  const since = new Date(now.getTime() - ACCEPTANCE_WINDOW_MS);
  const answered = (statuses: ("accepted" | "rejected" | "expired")[]) =>
    sql<number>`(${db
      .select({ n: count() })
      .from(bookingOffers)
      .where(and(eq(bookingOffers.mechanicId, mechanics.id), inArray(bookingOffers.status, statuses), gte(bookingOffers.offeredAt, since)))})`.mapWith(Number);

  const rows = await tx
    .select({
      mechanicId: mechanics.id,
      ratingAvg: mechanics.ratingAvg,
      ratingCount: mechanics.ratingCount,
      employmentType: mechanics.employmentType,
      distanceKm: distanceKm.mapWith(Number),
      offers30d: answered(["accepted", "rejected", "expired"]),
      accepted30d: answered(["accepted"]),
    })
    .from(mechanics)
    .innerJoin(mechanicLocations, eq(mechanicLocations.mechanicId, mechanics.id))
    .where(
      and(
        eq(mechanics.status, "approved"),
        eq(mechanics.isOnline, true),
        // A quality pause (AC-T06): no offers until it ends.
        or(isNull(mechanics.dispatchPausedUntil), lte(mechanics.dispatchPausedUntil, now)),
        // A deleted account is never offered a job (P8-T02), even if it was left online (P8-T05).
        notExists(db.select({ one: sql`1` }).from(profiles).where(and(eq(profiles.id, mechanics.id), isNotNull(profiles.deletedAt)))),
        gte(mechanicLocations.updatedAt, new Date(now.getTime() - FRESH_LOCATION_MS)),
        between(mechanicLocations.lat, lat - dLat, lat + dLat),
        between(mechanicLocations.lng, lng - dLng, lng + dLng),
        sql`${distanceKm} <= LEAST(${cfg.radiusKm}, ${mechanics.serviceRadiusKm})`,
        exists(
          db
            .select({ one: sql`1` })
            .from(mechanicSkills)
            .where(and(eq(mechanicSkills.mechanicId, mechanics.id), eq(mechanicSkills.categoryId, booking.categoryId))),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(bookingOffers)
            .where(
              and(
                eq(bookingOffers.mechanicId, mechanics.id),
                eq(bookingOffers.bookingId, booking.id),
                // Only this cycle's offers count (P4-T10): the daily restart may ask earlier mechanics again.
                booking.dispatchCycleAt ? gte(bookingOffers.offeredAt, booking.dispatchCycleAt) : undefined,
              ),
            ),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(bookingOffers)
            .where(and(eq(bookingOffers.mechanicId, mechanics.id), eq(bookingOffers.status, "offered"), gt(bookingOffers.expiresAt, now))),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(bookings)
            .where(and(eq(bookings.mechanicId, mechanics.id), busyIn(booking))),
        ),
        notExists(db.select({ one: sql`1` }).from(mechanicWeeklyOff).where(offIn(mechanics.id, booking))),
        notExists(db.select({ one: sql`1` }).from(chatBlocks).where(blockBetween(booking.customerId, mechanics.id))),
      ),
    );

  return rankCandidates(
    rows.map((r) => ({ ...r, inHouse: r.employmentType === "in_house" })),
    { radiusKm: cfg.radiusKm, weights: cfg.weights, preferInHouse: cfg.preferInHouse },
  );
}

/** The booking's open offer, locked (an overdue one too). */
async function lockOpenOffer(tx: Tx, bookingId: string) {
  const [offer] = await tx.select().from(bookingOffers).where(eq(bookingOffers.openBookingId, bookingId)).for("update");
  return offer ?? null;
}

/**
 * Withdraws the booking's open offer, if any, inside the caller's transaction (booking already
 * locked): staff assignment, cancellation, rescheduling, or the mechanic no longer free.
 */
export async function withdrawOpenOffer(tx: Tx, bookingId: string, reason: string, by: By = SYSTEM, now = new Date()): Promise<boolean> {
  const offer = await lockOpenOffer(tx, bookingId);
  if (!offer) return false;
  await tx.update(bookingOffers).set({ status: "withdrawn", respondedAt: now }).where(eq(bookingOffers.id, offer.id));
  await event(tx, bookingId, "offer_withdrawn", { offerId: offer.id, mechanicId: offer.mechanicId, reason }, by);
  return true;
}

/**
 * One round on a locked, pending booking with no open offer. `ended`: an offer just ended
 * (rejected, expired, withdrawn) — only then is reaching the limit announced again.
 */
async function round(tx: Tx, booking: Booking, cfg: DispatchConfig, now: Date, ended: boolean): Promise<RoundOutcome> {
  // Auto-dispatch switched off (AC-T07): staff assign from the queue; nothing is counted.
  if (!cfg.enabled) return { outcome: "skipped" };
  if (booking.status !== "pending" || booking.lat === null || booking.lng === null) return { outcome: "skipped" };
  // A warranty re-visit waits for staff (P8-T13); approving it schedules the first round.
  if (awaitingReview(booking)) return { outcome: "skipped" };
  if (booking.dispatchAttempts >= cfg.maxAttempts) {
    if (ended) {
      await tx.update(bookings).set({ dispatchRetryAt: null }).where(eq(bookings.id, booking.id));
      await event(tx, booking.id, "dispatch_exhausted", { attempts: booking.dispatchAttempts });
    }
    return { outcome: "exhausted" };
  }

  const attempt = booking.dispatchAttempts + 1;
  // A warranty re-visit goes to the technician of the original job first, when eligible (06 §12).
  const best = preferOriginal(await findNearbyMechanics(tx, booking, cfg, now), await originalMechanic(tx, booking));
  if (!best) {
    const last = attempt >= cfg.maxAttempts;
    await tx
      .update(bookings)
      .set({ dispatchAttempts: attempt, dispatchRetryAt: last ? null : new Date(now.getTime() + DISPATCH_RETRY_MS) })
      .where(eq(bookings.id, booking.id));
    await event(tx, booking.id, "dispatch_no_candidates", { attempt });
    if (last) await event(tx, booking.id, "dispatch_exhausted", { attempts: attempt });
    return { outcome: last ? "exhausted" : "no_candidates" };
  }

  const offerId = uuidv7();
  const distanceM = Math.round(best.distanceKm * 1000);
  await tx.insert(bookingOffers).values({
    id: offerId,
    bookingId: booking.id,
    mechanicId: best.mechanicId,
    status: "offered",
    distanceM,
    offeredAt: now,
    expiresAt: new Date(now.getTime() + cfg.timeoutSeconds * 1000),
  });
  await tx.update(bookings).set({ dispatchAttempts: attempt, dispatchRetryAt: null }).where(eq(bookings.id, booking.id));
  await event(tx, booking.id, "offer_sent", { offerId, mechanicId: best.mechanicId, distanceM, score: Math.round(best.score * 1000) / 1000, attempt });
  // The push wakes the phone (06 §13); the partner app also polls for offers while open (P4-T08).
  await notifyBookingEvent(tx, {
    bookingId: booking.id,
    event: "offer_sent",
    actor: "system",
    payload: { mechanicId: best.mechanicId, distanceM },
    extra: { seconds: cfg.timeoutSeconds },
    now,
  });
  return { outcome: "offered", offerId, mechanicId: best.mechanicId };
}

/** Expires the booking's open offer if its time is up (inside the caller's transaction). */
async function expireIfDue(tx: Tx, bookingId: string, now: Date): Promise<boolean> {
  const offer = await lockOpenOffer(tx, bookingId);
  if (!offer || offer.expiresAt > now) return false;
  await tx.update(bookingOffers).set({ status: "expired" }).where(eq(bookingOffers.id, offer.id));
  await event(tx, bookingId, "offer_expired", { offerId: offer.id, mechanicId: offer.mechanicId });
  return true;
}

async function advance(bookingId: string, cfg: DispatchConfig, now: Date): Promise<RoundOutcome> {
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const booking = await lockBooking(tx, bookingId);
      if (!booking) return { outcome: "skipped" as const };
      const expired = await expireIfDue(tx, bookingId, now);
      if (booking.status !== "pending") {
        await withdrawOpenOffer(tx, bookingId, "not_pending", SYSTEM, now); // defensive: should not happen
        return { outcome: "skipped" as const };
      }
      if (await lockOpenOffer(tx, bookingId)) return { outcome: "waiting" as const };
      if (!expired && booking.dispatchRetryAt && booking.dispatchRetryAt > now) return { outcome: "waiting" as const };
      if (!expired && !booking.dispatchRetryAt) return { outcome: "waiting" as const }; // nothing scheduled
      return round(tx, booking, cfg, now, expired);
    }),
  );
}

/** One dispatch round for this booking, if one is due (system caller). */
export async function advanceDispatch(bookingId: string, { now = new Date() }: { now?: Date } = {}): Promise<RoundOutcome> {
  return advance(bookingId, await dispatchConfig(), now);
}

/**
 * For polls: a cheap read first; a round only when the open offer is overdue or a retry is due.
 */
export async function advanceDispatchIfDue(bookingId: string, { now = new Date() }: { now?: Date } = {}): Promise<RoundOutcome | null> {
  const [row] = await requireDb()
    .select({
      status: bookings.status,
      lat: bookings.lat,
      retryAt: bookings.dispatchRetryAt,
      offerId: bookingOffers.id,
      expiresAt: bookingOffers.expiresAt,
    })
    .from(bookings)
    .leftJoin(bookingOffers, eq(bookingOffers.openBookingId, bookings.id))
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!row || row.status !== "pending") return null;
  const due = row.offerId ? row.expiresAt! <= now : row.lat !== null && row.retryAt !== null && row.retryAt <= now;
  return due ? advanceDispatch(bookingId, { now }) : null;
}

/** After a booking commit (create, unassign, reschedule): dispatch, but never fail the caller. */
export async function dispatchAfterCommit(bookingId: string, now = new Date()): Promise<void> {
  try {
    await advanceDispatchIfDue(bookingId, { now });
  } catch (error) {
    console.error("[dispatch] round after commit failed", bookingId, error instanceof Error ? error.message : error);
  }
}

export type OfferResponse = { bookingId: string; status: "assigned" | "rejected" };

/**
 * The mechanic's answer (06 §4). First valid accept wins; an expired, withdrawn or answered
 * offer, or a booking no longer pending → `OFFER_NO_LONGER_AVAILABLE` (after the next round,
 * which still commits). Reject → the next round in the same transaction.
 */
export async function respondOffer(actor: Actor, offerId: unknown, accept: unknown, { now = new Date() }: { now?: Date } = {}): Promise<OfferResponse> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  if (typeof offerId !== "string" || !isUuid(offerId)) throw new AppError("NOT_FOUND");
  if (typeof accept !== "boolean") throw new AppError("VALIDATION", "accept must be a boolean");
  const cfg = await dispatchConfig();
  const me: By = { type: "mechanic", id: actor.userId };

  const result = await withTxRetry(() =>
    requireDb().transaction(async (tx): Promise<OfferResponse | { gone: true }> => {
      const [mine] = await tx
        .select({ bookingId: bookingOffers.bookingId })
        .from(bookingOffers)
        .where(and(eq(bookingOffers.id, offerId), eq(bookingOffers.mechanicId, actor.userId)))
        .limit(1);
      if (!mine) throw new AppError("NOT_FOUND");
      const booking = (await lockBooking(tx, mine.bookingId))!;
      const [offer] = await tx.select().from(bookingOffers).where(eq(bookingOffers.id, offerId)).for("update");
      if (!offer || offer.status !== "offered") return { gone: true };

      if (offer.expiresAt <= now) {
        await expireIfDue(tx, booking.id, now);
        await round(tx, booking, cfg, now, true);
        return { gone: true };
      }
      if (booking.status !== "pending") {
        await withdrawOpenOffer(tx, booking.id, "not_pending", SYSTEM, now);
        return { gone: true };
      }

      if (!accept) {
        await tx.update(bookingOffers).set({ status: "rejected", respondedAt: now }).where(eq(bookingOffers.id, offerId));
        await event(tx, booking.id, "offer_rejected", { offerId, mechanicId: actor.userId }, me);
        await round(tx, booking, cfg, now, true);
        return { bookingId: booking.id, status: "rejected" };
      }

      // Still approved, not paused and free in that slot? (Staff may have assigned or paused them meanwhile.)
      const [mechanic] = await tx
        .select({ status: mechanics.status, pausedUntil: mechanics.dispatchPausedUntil })
        .from(mechanics)
        .where(eq(mechanics.id, actor.userId))
        .for("update");
      const [clash] = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.mechanicId, actor.userId), busyIn(booking)))
        .limit(1);
      // Neither blocked the other in the chat since the offer was made (P9-T14, 06 §19.6).
      const apart = (await blockedSides(tx, { customerId: booking.customerId, mechanicId: actor.userId })).size > 0;
      if (mechanic?.status !== "approved" || isPaused(mechanic.pausedUntil, now) || clash || apart) {
        await withdrawOpenOffer(tx, booking.id, apart ? "chat_blocked" : "not_free", SYSTEM, now);
        await round(tx, booking, cfg, now, true);
        return { gone: true };
      }

      await tx.update(bookingOffers).set({ status: "accepted", respondedAt: now }).where(eq(bookingOffers.id, offerId));
      await tx
        .update(bookings)
        .set({ status: "assigned", mechanicId: actor.userId, assignedAt: now, dispatchRetryAt: null })
        .where(eq(bookings.id, booking.id));
      await event(tx, booking.id, "assigned", { mechanicId: actor.userId, offerId }, me, { from: "pending", to: "assigned" });
      await notifyBookingEvent(tx, { bookingId: booking.id, event: "assigned", actor: "mechanic", now });
      return { bookingId: booking.id, status: "assigned" };
    }),
  );
  if ("gone" in result) throw new AppError("OFFER_NO_LONGER_AVAILABLE");
  return result;
}

export type StaffOfferResult = { offerId: string; mechanicId: string; distanceM: number; expiresAt: Date };

/**
 * A staff offer from the dispatch queue (AC-T04, 06 §4 "Staff offers"): the picked technician gets
 * a normal job offer for this pending booking. Not a dispatch attempt; when it ends, rounds go on.
 */
export async function adminOffer(actor: Actor, bookingId: unknown, mechanicId: unknown, { now = new Date() }: { now?: Date } = {}): Promise<StaffOfferResult> {
  if (!hasPermission(actor, "booking.assign")) throw new AppError("FORBIDDEN");
  if (typeof bookingId !== "string" || !isUuid(bookingId) || typeof mechanicId !== "string" || !isUuid(mechanicId)) throw new AppError("NOT_FOUND");
  const cfg = await dispatchConfig();
  const staff: By = { type: "admin", id: actor.userId };

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const booking = await lockBooking(tx, bookingId);
      if (!booking || !hasPermission(actor, "booking.assign", booking.city)) throw new AppError("NOT_FOUND");
      if (FINAL_STATUSES.includes(booking.status)) throw new AppError("INVALID_TRANSITION");
      if (booking.status !== "pending" || booking.lat === null || booking.lng === null) throw new AppError("NOT_ALLOWED");
      if (awaitingReview(booking)) throw new AppError("REVISIT_NOT_APPROVED"); // P8-T13, 06 §12

      const [mechanic] = await tx
        .select({ status: mechanics.status, baseCity: mechanics.baseCity, isOnline: mechanics.isOnline, pausedUntil: mechanics.dispatchPausedUntil, deletedAt: profiles.deletedAt })
        .from(mechanics)
        .innerJoin(profiles, eq(profiles.id, mechanics.id))
        .where(eq(mechanics.id, mechanicId))
        .for("update");
      if (!mechanic || !hasPermission(actor, "booking.assign", mechanic.baseCity)) throw new AppError("NOT_FOUND");
      // A partner who deleted their account (P8-T02) is out like one who isn't approved.
      if (mechanic.status !== "approved" || mechanic.deletedAt) throw new AppError("MECHANIC_NOT_APPROVED");
      // Paused from dispatch (AC-T06): staff may still Assign them directly.
      if (isPaused(mechanic.pausedUntil, now)) throw new AppError("MECHANIC_PAUSED");
      const [skill] = await tx
        .select({ one: sql`1` })
        .from(mechanicSkills)
        .where(and(eq(mechanicSkills.mechanicId, mechanicId), eq(mechanicSkills.categoryId, booking.categoryId)))
        .limit(1);
      if (!skill) throw new AppError("MECHANIC_NO_SKILL");
      const [clash] = await tx
        .select({ id: bookings.id })
        .from(bookings)
        .where(and(eq(bookings.mechanicId, mechanicId), busyIn(booking)))
        .limit(1);
      if (clash) throw new AppError("MECHANIC_BUSY");
      if (await isOffSchedule(tx, mechanicId, booking)) throw new AppError("MECHANIC_OFF_SCHEDULE");
      // Kept apart by a block in the chat (P9-T14, 06 §19.6): staff may still Assign them, with a reason.
      if ((await blockedSides(tx, { customerId: booking.customerId, mechanicId })).size > 0) throw new AppError("PAIR_BLOCKED");

      const [location] = await tx.select().from(mechanicLocations).where(eq(mechanicLocations.mechanicId, mechanicId)).limit(1);
      const [otherOffer] = await tx
        .select({ id: bookingOffers.id })
        .from(bookingOffers)
        .where(and(eq(bookingOffers.mechanicId, mechanicId), eq(bookingOffers.status, "offered"), gt(bookingOffers.expiresAt, now)))
        .limit(1);
      const fresh = location && location.updatedAt.getTime() >= now.getTime() - FRESH_LOCATION_MS;
      if (!mechanic.isOnline || !fresh || otherOffer) throw new AppError("MECHANIC_UNAVAILABLE");

      await withdrawOpenOffer(tx, bookingId, "staff_offer", staff, now);
      const offerId = uuidv7();
      const distanceM = Math.round(distanceKm({ lat: booking.lat, lng: booking.lng }, location) * 1000);
      const expiresAt = new Date(now.getTime() + cfg.timeoutSeconds * 1000);
      await tx.insert(bookingOffers).values({ id: offerId, bookingId, mechanicId, status: "offered", distanceM, offeredAt: now, expiresAt });
      await tx.update(bookings).set({ dispatchRetryAt: null }).where(eq(bookings.id, bookingId));
      await event(tx, bookingId, "offer_sent", { offerId, mechanicId, distanceM, by: "staff" }, staff);
      await notifyBookingEvent(tx, {
        bookingId,
        event: "offer_sent",
        actor: "admin",
        payload: { mechanicId, distanceM },
        extra: { seconds: cfg.timeoutSeconds },
        now,
      });
      await writeAudit(tx, actor, { action: "booking.offer", targetTable: "bookings", targetId: bookingId, payload: { mechanicId, offerId } });
      return { offerId, mechanicId, distanceM, expiresAt };
    }),
  );
}

/**
 * A technician was just paused (AC-T06): each offer on their screen is withdrawn and its booking
 * goes to the next technician. One transaction per booking, after the pause has committed.
 */
export async function withdrawMechanicOffers(mechanicId: string, by: By, { now = new Date() }: { now?: Date } = {}): Promise<number> {
  const open = await requireDb()
    .select({ bookingId: bookingOffers.bookingId })
    .from(bookingOffers)
    .where(and(eq(bookingOffers.mechanicId, mechanicId), eq(bookingOffers.status, "offered")));
  if (!open.length) return 0;
  const cfg = await dispatchConfig();
  let withdrawn = 0;
  for (const { bookingId } of open) {
    const done = await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const booking = await lockBooking(tx, bookingId);
        const offer = booking ? await lockOpenOffer(tx, bookingId) : null;
        if (!booking || offer?.mechanicId !== mechanicId) return false;
        await withdrawOpenOffer(tx, bookingId, "paused", by, now);
        if (booking.status === "pending") await round(tx, booking, cfg, now, true);
        return true;
      }),
    );
    if (done) withdrawn++;
  }
  return withdrawn;
}

/**
 * Cron `/api/cron/dispatch` (every minute): bookings with an overdue offer, and pending bookings
 * whose retry is due. One transaction per booking; up to 100 of each kind, and stops after 60 s.
 */
export async function runDispatchSweep({ now = new Date() }: { now?: Date } = {}): Promise<{ advanced: number }> {
  const db = requireDb();
  const cfg = await dispatchConfig();
  const overdue = await db
    .selectDistinct({ id: bookingOffers.bookingId })
    .from(bookingOffers)
    .where(and(eq(bookingOffers.status, "offered"), lte(bookingOffers.expiresAt, now)))
    .limit(SWEEP_LIMIT);
  // Auto-dispatch off (AC-T07): overdue offers still expire (staff offers too), but no new rounds.
  const due = !cfg.enabled
    ? []
    : await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(
          and(
            eq(bookings.status, "pending"),
            isNotNull(bookings.lat),
            lt(bookings.dispatchAttempts, cfg.maxAttempts),
            lte(bookings.dispatchRetryAt, now),
            notExists(db.select({ one: sql`1` }).from(bookingOffers).where(eq(bookingOffers.openBookingId, bookings.id))),
          ),
        )
        .orderBy(bookings.dispatchRetryAt)
        .limit(SWEEP_LIMIT);

  const started = Date.now();
  let advanced = 0;
  for (const id of new Set([...overdue, ...due].map((r) => r.id))) {
    if (Date.now() - started > SWEEP_BUDGET_MS) break;
    try {
      const result = await advance(id, cfg, now);
      if (result.outcome !== "waiting" && result.outcome !== "skipped") advanced++;
    } catch (error) {
      console.error("[dispatch] sweep round failed", id, error instanceof Error ? error.message : error);
    }
  }
  return { advanced };
}

/**
 * The partner app's offer poll (P4-T08): this mechanic's own offers that have run out are expired
 * and their bookings move on to the next mechanic, so nobody waits for the cron. Mechanics only.
 */
export async function advanceOwnOverdueOffers(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<number> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const overdue = await requireDb()
    .select({ bookingId: bookingOffers.bookingId })
    .from(bookingOffers)
    .where(and(eq(bookingOffers.mechanicId, actor.userId), eq(bookingOffers.status, "offered"), lte(bookingOffers.expiresAt, now)))
    .limit(5);
  if (!overdue.length) return 0;
  const cfg = await dispatchConfig();
  let advanced = 0;
  for (const { bookingId } of overdue) {
    const result = await advance(bookingId, cfg, now);
    if (result.outcome !== "waiting" && result.outcome !== "skipped") advanced++;
  }
  return advanced;
}

/**
 * Cron `/api/cron/dispatch-future` (daily, 8 AM IST; 06 §4 "Daily restart", P4-T10): pending
 * bookings with a pin, scheduled today or later, that dispatch gave up on start a new cycle —
 * attempts back to 0, `dispatch_cycle_at` = now (so mechanics asked before may be asked again),
 * event `dispatch_restarted` — and get a round at once. Safe to run twice: a restarted booking
 * is below the limit again. Up to 100 bookings or 60 s a run.
 */
export async function restartFutureDispatch({ now = new Date() }: { now?: Date } = {}): Promise<{ restarted: number }> {
  const db = requireDb();
  const cfg = await dispatchConfig();
  if (!cfg.enabled) return { restarted: 0 }; // auto-dispatch off (AC-T07)
  const today = todayIST(now);
  const stalled = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.status, "pending"),
        isNotNull(bookings.lat),
        gte(bookings.scheduledDate, today),
        gte(bookings.dispatchAttempts, cfg.maxAttempts),
        notExists(db.select({ one: sql`1` }).from(bookingOffers).where(eq(bookingOffers.openBookingId, bookings.id))),
      ),
    )
    .orderBy(bookings.scheduledDate, bookings.createdAt)
    .limit(SWEEP_LIMIT);

  const started = Date.now();
  let restarted = 0;
  for (const { id } of stalled) {
    if (Date.now() - started > SWEEP_BUDGET_MS) break;
    try {
      const done = await withTxRetry(() =>
        db.transaction(async (tx) => {
          const booking = await lockBooking(tx, id);
          if (!booking || booking.status !== "pending" || booking.lat === null || booking.scheduledDate < today) return false;
          if (booking.dispatchAttempts < cfg.maxAttempts || (await lockOpenOffer(tx, id))) return false;
          const fresh = { ...booking, dispatchAttempts: 0, dispatchCycleAt: now, dispatchRetryAt: now };
          await tx.update(bookings).set({ dispatchAttempts: 0, dispatchCycleAt: now, dispatchRetryAt: now }).where(eq(bookings.id, id));
          await event(tx, id, "dispatch_restarted", { reason: "daily" });
          await round(tx, fresh, cfg, now, false);
          return true;
        }),
      );
      if (done) restarted++;
    } catch (error) {
      console.error("[dispatch] daily restart failed", id, error instanceof Error ? error.message : error);
    }
  }
  return { restarted };
}
