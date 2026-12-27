import "server-only";
import { and, asc, count, eq, exists, gt, inArray, isNotNull, isNull, lt, notExists, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import { bookingEvents, bookingOffers, bookings, mechanicLocations, mechanicSkills, mechanicWeeklyOff, mechanics, profiles, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { FINAL_STATUSES } from "@/lib/bookings/state";
import { attentionReason, hasOpenOffer, needsStaff, notAwaitingReview, STALE_PENDING_MINUTES } from "@/lib/bookings/attention";
import { lateSlotsToday, minutesLate, nearestMechanics, slotKey, type QueueMechanic } from "@/lib/bookings/dispatch-queue";
import { STALE_ONLINE_MS } from "@/lib/services/locations";
import { blockedTechnicians } from "./chat-blocks";
import { getSetting } from "./settings";
import { isPaused } from "@/lib/partners/performance";
import { offKey } from "@/lib/mechanics/schedule";

/*
 * The dispatch queue (AC-T04, 09 §6.1), for `booking.assign` in the staff member's cities:
 *
 *   Unassigned         pending, no live offer (none open, or the open one's time is up)
 *   Offers in progress pending with a live offer
 *   At risk            assigned (journey not started), 30 min or more past the slot's start
 *
 * `countDispatchQueue` is shared by the page, the sidebar badge and the dashboard, so the numbers
 * always agree; its `needsAttention` is the dashboard's "needs staff" query.
 */

export const QUEUE_COLUMN_LIMIT = 50;

const mechanicProfile = alias(profiles, "dispatch_mechanic_profile");

const liveOffer = (now: Date) =>
  requireDb()
    .select({ one: sql`1` })
    .from(bookingOffers)
    .where(and(eq(bookingOffers.openBookingId, bookings.id), gt(bookingOffers.expiresAt, now)));

function inCities(actor: Actor): SQL | undefined {
  const scope = cityScope(actor);
  return scope ? inArray(bookings.city, scope) : undefined;
}

// Waiting re-visits (P8-T13) are left out: staff approve them in Warranty re-visits first.
const unassignedWhere = (actor: Actor, now: Date) => and(eq(bookings.status, "pending"), notAwaitingReview(), notExists(liveOffer(now)), inCities(actor));
const offeringWhere = (actor: Actor, now: Date) => and(eq(bookings.status, "pending"), exists(liveOffer(now)), inCities(actor));

function atRiskWhere(actor: Actor, now: Date): SQL {
  const { today, slots } = lateSlotsToday(now);
  const late = slots.length ? and(eq(bookings.scheduledDate, today), inArray(bookings.timeSlot, slots)) : undefined;
  return and(eq(bookings.status, "assigned"), late ? or(lt(bookings.scheduledDate, today), late) : lt(bookings.scheduledDate, today), inCities(actor))!;
}

export type DispatchCounts = { unassigned: number; offering: number; atRisk: number; needsAttention: number };

const ZERO: DispatchCounts = { unassigned: 0, offering: 0, atRisk: 0, needsAttention: 0 };

/** The column counts and the dashboard's "needs staff" count; all zero without `booking.assign`. */
export async function countDispatchQueue(actor: Actor, now = new Date()): Promise<DispatchCounts> {
  if (!hasPermission(actor, "booking.assign")) return ZERO;
  const db = requireDb();
  const maxAttempts = await getSetting("max_dispatch_attempts");
  const n = (where: SQL | undefined) =>
    db
      .select({ n: count() })
      .from(bookings)
      .where(where)
      .then(([row]) => Number(row?.n ?? 0));
  const [unassigned, offering, atRisk, needsAttention] = await Promise.all([
    n(unassignedWhere(actor, now)),
    n(offeringWhere(actor, now)),
    n(atRiskWhere(actor, now)),
    n(and(needsStaff(now, maxAttempts), inCities(actor))),
  ]);
  return { unassigned, offering, atRisk, needsAttention };
}

const area = sql<string | null>`JSON_UNQUOTE(JSON_EXTRACT(${bookings.addressSnapshot}, '$.area'))`;
const category = { nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi };

/** The three columns (up to 50 cards each), with "Offer to…" picks for the unassigned ones. */
export async function getDispatchQueue(actor: Actor, { now = new Date() }: { now?: Date } = {}) {
  if (!hasPermission(actor, "booking.assign")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const [maxAttempts, autoDispatch] = await Promise.all([getSetting("max_dispatch_attempts"), getSetting("auto_dispatch_enabled")]);

  const [counts, unassignedRows, offeringRows, atRiskRows] = await Promise.all([
    countDispatchQueue(actor, now),
    db
      .select({
        id: bookings.id,
        code: bookings.code,
        customerId: bookings.customerId,
        city: bookings.city,
        area,
        categoryId: bookings.categoryId,
        scheduledDate: bookings.scheduledDate,
        timeSlot: bookings.timeSlot,
        createdAt: bookings.createdAt,
        lat: bookings.lat,
        lng: bookings.lng,
        dispatchAttempts: bookings.dispatchAttempts,
        hasOpenOffer: hasOpenOffer(),
        customerName: profiles.fullName,
        category,
      })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .innerJoin(profiles, eq(profiles.id, bookings.customerId))
      .where(unassignedWhere(actor, now))
      .orderBy(asc(bookings.scheduledDate), asc(bookings.timeSlot), asc(bookings.createdAt))
      .limit(QUEUE_COLUMN_LIMIT),
    db
      .select({
        id: bookings.id,
        code: bookings.code,
        city: bookings.city,
        area,
        scheduledDate: bookings.scheduledDate,
        timeSlot: bookings.timeSlot,
        dispatchAttempts: bookings.dispatchAttempts,
        offerId: bookingOffers.id,
        offeredAt: bookingOffers.offeredAt,
        expiresAt: bookingOffers.expiresAt,
        distanceM: sql<number>`${bookingOffers.distanceM}`, // set while the offer is open
        mechanicName: mechanicProfile.fullName,
        category,
      })
      .from(bookings)
      .innerJoin(bookingOffers, and(eq(bookingOffers.openBookingId, bookings.id), gt(bookingOffers.expiresAt, now)))
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .leftJoin(mechanicProfile, eq(mechanicProfile.id, bookingOffers.mechanicId))
      .where(offeringWhere(actor, now))
      .orderBy(asc(bookingOffers.expiresAt))
      .limit(QUEUE_COLUMN_LIMIT),
    db
      .select({
        id: bookings.id,
        code: bookings.code,
        city: bookings.city,
        area,
        scheduledDate: bookings.scheduledDate,
        timeSlot: bookings.timeSlot,
        mechanicName: mechanicProfile.fullName,
        category,
      })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .leftJoin(mechanicProfile, eq(mechanicProfile.id, bookings.mechanicId))
      .where(atRiskWhere(actor, now))
      .orderBy(asc(bookings.scheduledDate), asc(bookings.timeSlot), asc(bookings.id))
      .limit(QUEUE_COLUMN_LIMIT),
  ]);

  // Who sent each live offer: staff (from the queue) or auto-dispatch.
  const offerIds = offeringRows.map((r) => r.offerId);
  const staffSent = offerIds.length
    ? await db
        .select({ offerId: sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${bookingEvents.payload}, '$.offerId'))` })
        .from(bookingEvents)
        .where(
          and(
            inArray(
              bookingEvents.bookingId,
              offeringRows.map((r) => r.id),
            ),
            eq(bookingEvents.event, "offer_sent"),
            eq(bookingEvents.actorType, "admin"),
          ),
        )
    : [];
  const byStaff = new Set(staffSent.map((r) => r.offerId));

  const [pool, blocked] = await Promise.all([queueMechanics(actor, unassignedRows, now), blockedTechnicians(unassignedRows.map((b) => b.customerId))]);
  const staleBefore = now.getTime() - STALE_PENDING_MINUTES * 60_000;

  return {
    now,
    maxAttempts,
    autoDispatch,
    counts,
    unassigned: unassignedRows.map(({ lat, lng, hasOpenOffer: open, categoryId, customerId, ...b }) => ({
      ...b,
      hasPin: lat !== null,
      waitedMs: now.getTime() - b.createdAt.getTime(),
      // A live offer would put it in the next column, so an open one here has run out.
      reason: attentionReason({ lat, dispatchAttempts: b.dispatchAttempts, hasOpenOffer: false }, maxAttempts, autoDispatch),
      // The dashboard's rule (lib/bookings/attention.ts `needsStaff`).
      needsAttention: b.createdAt.getTime() < staleBefore || (b.dispatchAttempts >= maxAttempts && !open),
      picks: nearestMechanics({ categoryId, scheduledDate: b.scheduledDate, timeSlot: b.timeSlot, city: b.city, lat, lng, apart: blocked.get(customerId) }, pool),
    })),
    offering: offeringRows.map(({ offeredAt, expiresAt, offerId, ...b }) => ({
      ...b,
      offerId,
      remainingMs: expiresAt.getTime() - now.getTime(),
      totalMs: expiresAt.getTime() - offeredAt.getTime(),
      byStaff: byStaff.has(offerId),
    })),
    atRisk: atRiskRows.map((b) => ({ ...b, minutesLate: minutesLate(b.scheduledDate, b.timeSlot, now) })),
  };
}

export type DispatchQueue = Awaited<ReturnType<typeof getDispatchQueue>>;

/** Approved technicians in the staff member's cities, with skills, busy and off slots, location and live offers. */
async function queueMechanics(
  actor: Actor,
  queue: readonly { categoryId: string; scheduledDate: string }[],
  now: Date,
): Promise<QueueMechanic[]> {
  if (!queue.length) return [];
  const db = requireDb();
  const scope = cityScope(actor);
  const categoryIds = [...new Set(queue.map((b) => b.categoryId))];
  const dates = [...new Set(queue.map((b) => b.scheduledDate))];
  const [rows, skills, busy, offers, weeklyOff] = await Promise.all([
    db
      .select({
        id: mechanics.id,
        name: profiles.fullName,
        baseCity: mechanics.baseCity,
        employmentType: mechanics.employmentType,
        isOnline: mechanics.isOnline,
        lat: mechanicLocations.lat,
        lng: mechanicLocations.lng,
        locatedAt: mechanicLocations.updatedAt,
        pausedUntil: mechanics.dispatchPausedUntil,
      })
      .from(mechanics)
      .innerJoin(profiles, eq(profiles.id, mechanics.id))
      .leftJoin(mechanicLocations, eq(mechanicLocations.mechanicId, mechanics.id))
      .where(and(eq(mechanics.status, "approved"), isNull(profiles.deletedAt), scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined)),
    db
      .select({ mechanicId: mechanicSkills.mechanicId, categoryId: mechanicSkills.categoryId })
      .from(mechanicSkills)
      .where(inArray(mechanicSkills.categoryId, categoryIds)),
    db
      .select({ mechanicId: bookings.mechanicId, scheduledDate: bookings.scheduledDate, timeSlot: bookings.timeSlot })
      .from(bookings)
      .where(and(isNotNull(bookings.mechanicId), inArray(bookings.scheduledDate, dates), notInArray(bookings.status, [...FINAL_STATUSES]))),
    db
      .selectDistinct({ mechanicId: bookingOffers.mechanicId })
      .from(bookingOffers)
      .where(and(eq(bookingOffers.status, "offered"), gt(bookingOffers.expiresAt, now))),
    db.select({ mechanicId: mechanicWeeklyOff.mechanicId, weekday: mechanicWeeklyOff.weekday, slot: mechanicWeeklyOff.timeSlot }).from(mechanicWeeklyOff),
  ]);

  const group = (pairs: { id: string | null; value: string }[]) => {
    const map = new Map<string, Set<string>>();
    for (const { id, value } of pairs) if (id) map.set(id, (map.get(id) ?? new Set()).add(value));
    return map;
  };
  const skillsOf = group(skills.map((s) => ({ id: s.mechanicId, value: s.categoryId })));
  const busyOf = group(busy.map((b) => ({ id: b.mechanicId, value: slotKey(b.scheduledDate, b.timeSlot) })));
  const offOf = group(weeklyOff.map((o) => ({ id: o.mechanicId, value: offKey(o.weekday, o.slot) })));
  const offered = new Set(offers.map((o) => o.mechanicId));
  const freshSince = now.getTime() - STALE_ONLINE_MS;
  const none = new Set<string>();

  return rows.map((m) => ({
    id: m.id,
    name: m.name,
    baseCity: m.baseCity,
    inHouse: m.employmentType === "in_house",
    online: m.isOnline,
    location: m.lat !== null && m.lng !== null ? { lat: m.lat, lng: m.lng } : null,
    locationFresh: m.locatedAt !== null && m.locatedAt.getTime() >= freshSince,
    hasLiveOffer: offered.has(m.id),
    pausedUntil: isPaused(m.pausedUntil, now) ? m.pausedUntil : null,
    skills: skillsOf.get(m.id) ?? none,
    busy: busyOf.get(m.id) ?? none,
    off: offOf.get(m.id) ?? none,
  }));
}

