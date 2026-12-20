import "server-only";
import { and, count, desc, eq, gte, inArray, isNull, lte, ne, or, sql, sum, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import { bookingEvents, bookingOffers, bookings, complaints, mechanicActions, mechanics, profiles, reviews } from "@/lib/db/schema";
import type { MechanicActionType, TimeSlot } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { getAllSettings } from "@/lib/data/settings";
import { slotEnd } from "@/lib/bookings/slots";
import {
  addCounts,
  belowThresholds,
  cityTotals,
  EMPTY_COUNTS,
  metricsOf,
  PERFORMANCE_WINDOW_MS,
  type FlagKey,
  type Metrics,
  type RawCounts,
  type Thresholds,
} from "@/lib/partners/performance";

/*
 * Partner performance and quality actions (AC-T06, 09 §6.3). Not a stored SQL view: a few grouped
 * reads over the 30 days before `now` (the caller's clock, so tests can fix it), turned into
 * metrics by lib/partners/performance.ts. Staff need `partner.view`, and see their cities only.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function qualityThresholds(): Promise<Thresholds> {
  const s = await getAllSettings();
  return {
    minRating: s.quality_min_rating,
    maxDropPercent: s.quality_max_drop_percent,
    minAcceptancePercent: s.quality_min_acceptance_percent,
    minOnTimePercent: s.quality_min_on_time_percent,
    maxOutOfRange: s.quality_max_out_of_range,
    minSample: s.quality_min_sample,
  };
}

/** The raw 30-day counts of these technicians (none → an empty map). */
async function rawCounts(ids: readonly string[], now: Date): Promise<Map<string, RawCounts>> {
  const result = new Map<string, RawCounts>();
  if (ids.length === 0) return result;
  const db = requireDb();
  const since = new Date(now.getTime() - PERFORMANCE_WINDOW_MS);
  const idList = [...ids];
  const wanted = new Set(idList);
  const bump = (id: string | null, patch: Partial<RawCounts>) => {
    if (!id || !wanted.has(id)) return;
    const c = { ...(result.get(id) ?? EMPTY_COUNTS) };
    for (const [key, value] of Object.entries(patch) as [keyof RawCounts, number][]) c[key] += value;
    result.set(id, c);
  };

  const movedTo = sql<string | null>`JSON_UNQUOTE(JSON_EXTRACT(${bookingEvents.payload}, '$.mechanicId'))`;
  const movedFrom = sql<string | null>`JSON_UNQUOTE(JSON_EXTRACT(${bookingEvents.payload}, '$.previousMechanicId'))`;
  const parent = alias(bookings, "parent");

  const [offers, moves, arrivals, ratings, completed, revisits, outOfRange, raised] = await Promise.all([
    db
      .select({ mechanicId: bookingOffers.mechanicId, status: bookingOffers.status, offeredAt: bookingOffers.offeredAt, respondedAt: bookingOffers.respondedAt, expiresAt: bookingOffers.expiresAt })
      .from(bookingOffers)
      .where(and(inArray(bookingOffers.mechanicId, idList), gte(bookingOffers.offeredAt, since), lte(bookingOffers.offeredAt, now), ne(bookingOffers.status, "withdrawn"))),
    db
      .select({ event: bookingEvents.event, to: movedTo, from: movedFrom })
      .from(bookingEvents)
      .where(
        and(
          inArray(bookingEvents.event, ["assigned", "reassigned", "unassigned"]),
          gte(bookingEvents.createdAt, since),
          lte(bookingEvents.createdAt, now),
          or(inArray(movedTo, idList), inArray(movedFrom, idList)),
        ),
      ),
    db
      .select({ mechanicId: bookings.mechanicId, arrivedAt: bookings.arrivedAt, scheduledDate: bookings.scheduledDate, timeSlot: bookings.timeSlot })
      .from(bookings)
      .where(and(inArray(bookings.mechanicId, idList), gte(bookings.arrivedAt, since), lte(bookings.arrivedAt, now))),
    db
      .select({ mechanicId: reviews.mechanicId, n: count(), total: sum(reviews.rating).mapWith(Number) })
      .from(reviews)
      .where(and(inArray(reviews.mechanicId, idList), eq(reviews.isHidden, false), gte(reviews.createdAt, since), lte(reviews.createdAt, now)))
      .groupBy(reviews.mechanicId),
    db
      .select({ mechanicId: bookings.mechanicId, n: count() })
      .from(bookings)
      .where(and(inArray(bookings.mechanicId, idList), eq(bookings.status, "completed"), gte(bookings.completedAt, since), lte(bookings.completedAt, now)))
      .groupBy(bookings.mechanicId),
    db
      .select({ mechanicId: parent.mechanicId, n: count() })
      .from(bookings)
      .innerJoin(parent, eq(parent.id, bookings.parentBookingId))
      // Rejected or withdrawn re-visits (cancelled) don't count against the technician (P8-T13).
      .where(
        and(
          eq(bookings.isWarrantyRevisit, true),
          ne(bookings.status, "cancelled"),
          inArray(parent.mechanicId, idList),
          gte(bookings.createdAt, since),
          lte(bookings.createdAt, now),
        ),
      )
      .groupBy(parent.mechanicId),
    db
      .select({ mechanicId: bookings.mechanicId, n: count() })
      .from(bookings)
      .where(
        and(
          inArray(bookings.mechanicId, idList),
          sql`JSON_CONTAINS(${bookings.flags}, '"estimate_out_of_range"')`,
          gte(bookings.createdAt, since),
          lte(bookings.createdAt, now),
        ),
      )
      .groupBy(bookings.mechanicId),
    db
      .select({ mechanicId: complaints.mechanicId, n: count() })
      .from(complaints)
      .where(and(inArray(complaints.mechanicId, idList), gte(complaints.createdAt, since), lte(complaints.createdAt, now)))
      .groupBy(complaints.mechanicId),
  ]);

  for (const o of offers) {
    // An `offered` row past its expiry counts as expired; one still open doesn't count yet.
    if (o.status === "offered") {
      if (o.expiresAt.getTime() <= now.getTime()) bump(o.mechanicId, { offers: 1 });
      continue;
    }
    const answered = o.status === "accepted" || o.status === "rejected";
    const seconds = answered && o.respondedAt ? Math.max(0, (o.respondedAt.getTime() - o.offeredAt.getTime()) / 1000) : 0;
    bump(o.mechanicId, {
      offers: 1,
      accepted: o.status === "accepted" ? 1 : 0,
      responded: answered && o.respondedAt ? 1 : 0,
      responseSeconds: seconds,
    });
  }
  for (const m of moves) {
    if (m.event !== "unassigned") bump(m.to, { assigned: 1 });
    if (m.event !== "assigned") bump(m.from, { dropped: 1 });
  }
  for (const a of arrivals) {
    const onTime = a.arrivedAt !== null && a.arrivedAt.getTime() <= slotEnd(a.scheduledDate, a.timeSlot as TimeSlot).getTime();
    bump(a.mechanicId, { arrivals: 1, onTime: onTime ? 1 : 0 });
  }
  for (const r of ratings) bump(r.mechanicId, { ratings: r.n, ratingTotal: r.total });
  for (const c of completed) bump(c.mechanicId, { completed: c.n });
  for (const r of revisits) bump(r.mechanicId, { revisits: r.n });
  for (const o of outOfRange) bump(o.mechanicId, { outOfRange: o.n });
  for (const c of raised) bump(c.mechanicId, { complaints: c.n });
  return result;
}

/** Approved technicians in the staff member's cities (and the chosen city). */
function approvedWhere(actor: Actor, city: string | null): SQL | undefined {
  const scope = cityScope(actor);
  return and(
    eq(mechanics.status, "approved"),
    scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined,
    city ? eq(mechanics.baseCity, city) : undefined,
  );
}

export type QualityRow = {
  id: string;
  name: string | null;
  phone: string;
  city: string | null;
  inHouse: boolean;
  pausedUntil: Date | null;
  counts: RawCounts;
  metrics: Metrics;
  flags: FlagKey[];
};

export type QualityList = {
  rows: QualityRow[];
  /** City → metrics of the whole city ("" = technicians with no city yet). */
  cityAverages: Map<string, Metrics>;
  thresholds: Thresholds;
};

/**
 * The Quality list (`/admin/quality`): every approved technician in scope with their metrics and
 * flags, and each city's average. A city outside the staff member's scope gives an empty list.
 */
export async function listPartnerQuality(actor: Actor, { now = new Date(), city = null }: { now?: Date; city?: string | null } = {}): Promise<QualityList> {
  if (!hasPermission(actor, "partner.view")) throw new AppError("FORBIDDEN");
  const thresholds = await qualityThresholds();
  if (city && !hasPermission(actor, "partner.view", city)) return { rows: [], cityAverages: new Map(), thresholds };
  const list = await requireDb()
    .select({
      id: mechanics.id,
      name: profiles.fullName,
      phone: profiles.phone,
      city: mechanics.baseCity,
      employmentType: mechanics.employmentType,
      pausedUntil: mechanics.dispatchPausedUntil,
    })
    .from(mechanics)
    .innerJoin(profiles, eq(profiles.id, mechanics.id))
    .where(approvedWhere(actor, city));
  const counts = await rawCounts(
    list.map((m) => m.id),
    now,
  );
  const rows = list.map((m) => {
    const c = counts.get(m.id) ?? { ...EMPTY_COUNTS };
    return {
      id: m.id,
      name: m.name,
      phone: m.phone,
      city: m.city,
      inHouse: m.employmentType === "in_house",
      pausedUntil: m.pausedUntil,
      counts: c,
      metrics: metricsOf(c),
      flags: belowThresholds(c, thresholds),
    };
  });
  const cityAverages = new Map([...cityTotals(rows)].map(([key, total]) => [key, metricsOf(total)]));
  return { rows, cityAverages, thresholds };
}

/** How many technicians are past a threshold (dashboard "Needs attention"). */
export async function countPartnersBelowThresholds(actor: Actor, opts: { now?: Date; city?: string | null } = {}): Promise<number> {
  if (!hasPermission(actor, "partner.view")) return 0;
  const { rows } = await listPartnerQuality(actor, opts);
  return rows.filter((r) => r.flags.length > 0).length;
}

export type PartnerPerformance = {
  counts: RawCounts;
  metrics: Metrics;
  flags: FlagKey[];
  /** Approved technicians of the same city (them included, if approved); null when they have no city. */
  cityAverage: Metrics | null;
  city: string | null;
  thresholds: Thresholds;
};

/** One technician's Performance section (any status), next to their city's average. */
export async function getPartnerPerformance(actor: Actor, mechanicId: string, { now = new Date() }: { now?: Date } = {}): Promise<PartnerPerformance> {
  if (!hasPermission(actor, "partner.view")) throw new AppError("FORBIDDEN");
  if (!UUID.test(mechanicId)) throw new AppError("NOT_FOUND");
  const db = requireDb();
  const [mechanic] = await db.select({ city: mechanics.baseCity }).from(mechanics).where(eq(mechanics.id, mechanicId)).limit(1);
  if (!mechanic || !hasPermission(actor, "partner.view", mechanic.city)) throw new AppError("NOT_FOUND");
  const peers = mechanic.city
    ? (await db.select({ id: mechanics.id }).from(mechanics).where(and(eq(mechanics.status, "approved"), eq(mechanics.baseCity, mechanic.city)))).map((r) => r.id)
    : [];
  const [counts, thresholds] = await Promise.all([rawCounts([...new Set([mechanicId, ...peers])], now), qualityThresholds()]);
  const own = counts.get(mechanicId) ?? { ...EMPTY_COUNTS };
  const cityTotal = peers.reduce((total, id) => addCounts(total, counts.get(id) ?? EMPTY_COUNTS), { ...EMPTY_COUNTS });
  return {
    counts: own,
    metrics: metricsOf(own),
    flags: belowThresholds(own, thresholds),
    cityAverage: mechanic.city ? metricsOf(cityTotal) : null,
    city: mechanic.city,
    thresholds,
  };
}

export type MechanicActionView = {
  id: string;
  type: MechanicActionType;
  reason: string | null;
  until: Date | null;
  seenAt: Date | null;
  createdAt: Date;
  byName: string | null;
};

const HISTORY_LIMIT = 50;

/** The quality actions history on the partner page, newest first. */
export async function listMechanicActions(actor: Actor, mechanicId: string): Promise<MechanicActionView[]> {
  if (!hasPermission(actor, "partner.view")) throw new AppError("FORBIDDEN");
  if (!UUID.test(mechanicId)) throw new AppError("NOT_FOUND");
  const db = requireDb();
  const [mechanic] = await db.select({ city: mechanics.baseCity }).from(mechanics).where(eq(mechanics.id, mechanicId)).limit(1);
  if (!mechanic || !hasPermission(actor, "partner.view", mechanic.city)) throw new AppError("NOT_FOUND");
  const rows = await db
    .select({
      id: mechanicActions.id,
      type: mechanicActions.type,
      reason: mechanicActions.reason,
      until: mechanicActions.until,
      seenAt: mechanicActions.seenAt,
      createdAt: mechanicActions.createdAt,
      byName: profiles.fullName,
      byPhone: profiles.phone,
    })
    .from(mechanicActions)
    .leftJoin(profiles, eq(profiles.id, mechanicActions.createdBy))
    .where(eq(mechanicActions.mechanicId, mechanicId))
    .orderBy(desc(mechanicActions.createdAt), desc(mechanicActions.id))
    .limit(HISTORY_LIMIT);
  return rows.map(({ byPhone, byName, ...r }) => ({ ...r, byName: byName ?? byPhone }));
}

export type OwnQualityNotice = {
  /** The latest warning they haven't acknowledged. */
  warning: { id: string; reason: string | null; createdAt: Date } | null;
  /** Paused from new offers until then; null when not paused. */
  pausedUntil: Date | null;
};

/** The partner home's quality notices (the technician's own). */
export async function getOwnQualityNotice(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<OwnQualityNotice> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const db = requireDb();
  const [[warning], [mechanic]] = await Promise.all([
    db
      .select({ id: mechanicActions.id, reason: mechanicActions.reason, createdAt: mechanicActions.createdAt })
      .from(mechanicActions)
      .where(and(eq(mechanicActions.mechanicId, actor.userId), eq(mechanicActions.type, "warning"), isNull(mechanicActions.seenAt)))
      .orderBy(desc(mechanicActions.createdAt), desc(mechanicActions.id))
      .limit(1),
    db.select({ pausedUntil: mechanics.dispatchPausedUntil }).from(mechanics).where(eq(mechanics.id, actor.userId)).limit(1),
  ]);
  const until = mechanic?.pausedUntil ?? null;
  return { warning: warning ?? null, pausedUntil: until && until.getTime() > now.getTime() ? until : null };
}
