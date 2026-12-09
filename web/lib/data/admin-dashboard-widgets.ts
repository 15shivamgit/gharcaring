import "server-only";
import { and, count, eq, exists, gte, inArray, isNull, lt, min, or, sql, sum } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingEvents, bookings, mechanicDocuments, mechanicLocations, mechanics, payments, profiles, reviews, serviceCategories } from "@/lib/db/schema";
import type { BookingStatus, PaymentMethod, TimeSlot } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { todayIST } from "@/lib/utils/dates";
import { addDays, istInstant, slotEnd } from "@/lib/bookings/slots";
import { STALE_ONLINE_MS } from "@/lib/services/locations";
import { weekStart } from "@/lib/admin/dashboard-widgets";
import { dashboardScope } from "./admin-dashboard";

/*
 * Dashboard v2 widgets (AC-T03, 09 §4 "Dashboard v2"). Each checks its permission and works in the
 * staff member's cities, narrowed to the dashboard's city filter when one is picked.
 */

const ON_JOB: readonly BookingStatus[] = ["on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"];
const WEEK_DAYS = 7;

const bookingCities = (scope: string[] | null) => (scope ? inArray(bookings.city, scope) : undefined);
/** The last `days` IST dates, oldest first, ending today. */
const lastDays = (today: string, days: number) => Array.from({ length: days }, (_, i) => addDays(today, i - days + 1));
/** IST calendar date of a UTC datetime column, as YYYY-MM-DD. */
const istDate = (column: typeof payments.createdAt) => sql<string>`DATE_FORMAT(CONVERT_TZ(${column}, '+00:00', '+05:30'), '%Y-%m-%d')`;

/** Revenue (`payment.view`): captured payments today, the same weekday last week, and the last 7 days (paise). */
export async function getRevenue(actor: Actor, { now = new Date(), city = null }: { now?: Date; city?: string | null } = {}) {
  if (!hasPermission(actor, "payment.view")) throw new AppError("FORBIDDEN");
  const today = todayIST(now);
  const from = addDays(today, -WEEK_DAYS);
  const day = istDate(payments.createdAt);
  const rows = await requireDb()
    .select({ day, paise: sum(payments.amountPaise).mapWith(Number) })
    .from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .where(and(eq(payments.status, "captured"), gte(payments.createdAt, istInstant(from, 0)), lt(payments.createdAt, istInstant(addDays(today, 1), 0)), bookingCities(dashboardScope(actor, city))))
    .groupBy(day);
  const of = (d: string) => rows.find((r) => r.day === d)?.paise ?? 0;
  return { today: of(today), lastWeek: of(from), days: lastDays(today, WEEK_DAYS).map(of) };
}

/** Finance (`payment.view`): today's captured payments by method. */
export async function getCollectionsToday(actor: Actor, { now = new Date(), city = null }: { now?: Date; city?: string | null } = {}) {
  if (!hasPermission(actor, "payment.view")) throw new AppError("FORBIDDEN");
  const today = todayIST(now);
  const rows = await requireDb()
    .select({ method: payments.method, n: count(), paise: sum(payments.amountPaise).mapWith(Number) })
    .from(payments)
    .innerJoin(bookings, eq(bookings.id, payments.bookingId))
    .where(and(eq(payments.status, "captured"), gte(payments.createdAt, istInstant(today, 0)), lt(payments.createdAt, istInstant(addDays(today, 1), 0)), bookingCities(dashboardScope(actor, city))))
    .groupBy(payments.method);
  return rows.map((r) => ({ method: r.method as PaymentMethod, n: Number(r.n), paise: r.paise })).sort((a, b) => b.paise - a.paise);
}

export type PartnerDot = { lat: number; lng: number; kind: "online" | "job" };

/** Partners now (`booking.assign`): approved technicians online / on a job / offline, and where the active ones are. */
export async function getPartnersNow(actor: Actor, { now = new Date(), city = null }: { now?: Date; city?: string | null } = {}) {
  if (!hasPermission(actor, "booking.assign")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const scope = dashboardScope(actor, city);
  const onJob = exists(
    db
      .select({ one: sql`1` })
      .from(bookings)
      .where(and(eq(bookings.mechanicId, mechanics.id), inArray(bookings.status, ON_JOB))),
  );
  const rows = await db
    .select({
      isOnline: mechanics.isOnline,
      onJob: sql<number>`${onJob}`.mapWith(Number),
      lat: mechanicLocations.lat,
      lng: mechanicLocations.lng,
      locatedAt: mechanicLocations.updatedAt,
    })
    .from(mechanics)
    .leftJoin(mechanicLocations, eq(mechanicLocations.mechanicId, mechanics.id))
    .where(and(eq(mechanics.status, "approved"), scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined));

  const freshSince = now.getTime() - STALE_ONLINE_MS;
  let online = 0;
  let job = 0;
  const dots: PartnerDot[] = [];
  for (const r of rows) {
    const kind = r.onJob ? "job" : r.isOnline ? "online" : null;
    if (kind === "job") job += 1;
    else if (kind === "online") online += 1;
    if (kind && r.lat !== null && r.lng !== null && r.locatedAt !== null && r.locatedAt.getTime() >= freshSince) dots.push({ lat: r.lat, lng: r.lng, kind });
  }
  return { online, onJob: job, offline: rows.length - online - job, dots };
}

/** Today by service / city (`booking.view`): today's bookings counted both ways. */
export async function getTodayBreakdown(actor: Actor, { now = new Date(), city = null }: { now?: Date; city?: string | null } = {}) {
  if (!hasPermission(actor, "booking.view")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const where = and(eq(bookings.scheduledDate, todayIST(now)), bookingCities(dashboardScope(actor, city)));
  const [byService, byCity] = await Promise.all([
    db
      .select({ id: serviceCategories.id, nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi, n: count() })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(where)
      .groupBy(serviceCategories.id, serviceCategories.nameEn, serviceCategories.nameHi),
    db.select({ city: bookings.city, n: count() }).from(bookings).where(where).groupBy(bookings.city),
  ]);
  return {
    byService: byService.map((r) => ({ ...r, n: Number(r.n) })),
    byCity: byCity.map((r) => ({ city: r.city ?? "—", n: Number(r.n) })),
  };
}

/** This week (`booking.view`), the 7 days ending today: bookings per day, rating, on time, time to assign. */
export async function getWeeklyTrends(actor: Actor, { now = new Date(), city = null }: { now?: Date; city?: string | null } = {}) {
  if (!hasPermission(actor, "booking.view")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const today = todayIST(now);
  const days = lastDays(today, WEEK_DAYS);
  const since = istInstant(days[0]!, 0);
  const inCities = bookingCities(dashboardScope(actor, city));
  const firstAt = min(bookingEvents.createdAt);
  const firstEvents = (status: BookingStatus) =>
    db
      .select({ bookingId: bookings.id, createdAt: bookings.createdAt, scheduledDate: bookings.scheduledDate, timeSlot: bookings.timeSlot, at: firstAt })
      .from(bookingEvents)
      .innerJoin(bookings, eq(bookings.id, bookingEvents.bookingId))
      .where(and(eq(bookingEvents.toStatus, status), inCities))
      .groupBy(bookings.id, bookings.createdAt, bookings.scheduledDate, bookings.timeSlot)
      .having(gte(firstAt, since));

  const [perDay, [rating], arrived, assigned] = await Promise.all([
    db
      .select({ day: bookings.scheduledDate, n: count() })
      .from(bookings)
      .where(and(inArray(bookings.scheduledDate, days), inCities))
      .groupBy(bookings.scheduledDate),
    db
      .select({ avg: sql<number | null>`AVG(${reviews.rating})`.mapWith((v) => (v === null ? null : Number(v))), n: count() })
      .from(reviews)
      .innerJoin(bookings, eq(bookings.id, reviews.bookingId))
      .where(and(eq(reviews.isHidden, false), gte(reviews.createdAt, since), inCities)),
    firstEvents("arrived"),
    firstEvents("assigned"),
  ]);

  const counts = days.map((d) => Number(perDay.find((r) => r.day === d)?.n ?? 0));
  const onTime = arrived.filter((r) => r.at !== null && new Date(r.at).getTime() <= slotEnd(r.scheduledDate, r.timeSlot as TimeSlot).getTime()).length;
  const waits = assigned.map((r) => (new Date(r.at!).getTime() - r.createdAt.getTime()) / 60_000);
  return {
    days,
    counts,
    total: counts.reduce((s, n) => s + n, 0),
    rating: rating?.avg ?? null,
    ratingCount: Number(rating?.n ?? 0),
    onTimePercent: arrived.length > 0 ? Math.round((onTime / arrived.length) * 100) : null,
    arrivals: arrived.length,
    avgAssignMinutes: waits.length > 0 ? Math.round(waits.reduce((s, m) => s + m, 0) / waits.length) : null,
  };
}

const MY_ONBOARDINGS_LIMIT = 20;

/** Field agent (`partner.onboard_assisted`): technicians I onboarded this week, and applications with documents to review. */
export async function getFieldAgentBoard(actor: Actor, { now = new Date() }: { now?: Date } = {}) {
  if (!hasPermission(actor, "partner.onboard_assisted")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const scope = cityScope(actor);
  const since = istInstant(weekStart(todayIST(now)), 0);
  const mine = and(eq(mechanics.onboardedBy, actor.userId), gte(mechanics.createdAt, since));
  const [[total], list, [docs]] = await Promise.all([
    db.select({ n: count() }).from(mechanics).where(mine),
    db
      .select({ id: mechanics.id, name: profiles.fullName, status: mechanics.status, createdAt: mechanics.createdAt })
      .from(mechanics)
      .innerJoin(profiles, eq(profiles.id, mechanics.id))
      .where(mine)
      .orderBy(sql`${mechanics.createdAt} DESC`)
      .limit(MY_ONBOARDINGS_LIMIT),
    db
      .select({ n: count() })
      .from(mechanics)
      .where(
        and(
          eq(mechanics.status, "pending_review"),
          scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined,
          exists(
            db
              .select({ one: sql`1` })
              .from(mechanicDocuments)
              .where(and(eq(mechanicDocuments.mechanicId, mechanics.id), eq(mechanicDocuments.status, "pending"))),
          ),
        ),
      ),
  ]);
  return { weekStart: weekStart(todayIST(now)), onboardedCount: Number(total?.n ?? 0), onboarded: list, pendingDocuments: Number(docs?.n ?? 0) };
}
