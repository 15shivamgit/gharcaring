import "server-only";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, min, sql, type SQLWrapper } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { analyticsEvents, bookingEvents, bookings, funnelDaily, reportRollups, serviceCategories, smsMessages } from "@/lib/db/schema";
import type { ActorType, BookingSource, BookingStatus, SmsStatus, TimeSlot } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { slotEnd } from "@/lib/bookings/slots";
import { daysIn, daysOf, reportCities, reportRange, weekStart, type ReportFilters } from "@/lib/reports/filters";
import { emptyCounts, funnelGroups, type FunnelCounts, type FunnelGroup } from "@/lib/reports/funnel";
import { mapsWeeks, type MapsWeek } from "@/lib/reports/maps";
import { FUNNEL_REPORT } from "@/lib/services/reports";

/*
 * Insights (P8-T14, 09 §6.7). Funnel: `reports.view`, read from the `funnel_daily` summary.
 * Operations: `reports.view` + `booking.view`, read live from the booking tables. Both keep to the
 * staff member's cities (an unknown city is nobody's scope but the unscoped staff's).
 */

export type FunnelReport = {
  totals: FunnelCounts;
  byService: FunnelGroup[];
  bySource: FunnelGroup[];
  byLocale: FunnelGroup[];
  /** The oldest refresh among the days shown; null when none is built. */
  updatedAt: Date | null;
  /** Days in the range not built yet. */
  missingDays: number;
};

const sumOf = (column: SQLWrapper) => sql<number>`COALESCE(SUM(${column}), 0)`.mapWith(Number);

export function canViewOps(actor: Actor): boolean {
  return hasPermission(actor, "reports.view") && hasPermission(actor, "booking.view");
}

export async function getFunnelReport(actor: Actor, f: ReportFilters): Promise<FunnelReport> {
  if (!hasPermission(actor, "reports.view")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const cities = reportCities(cityScope(actor), f.city);
  const where = and(
    gte(funnelDaily.day, f.from),
    sql`${funnelDaily.day} <= ${f.to}`,
    cities ? inArray(funnelDaily.city, cities) : undefined,
    f.service ? eq(funnelDaily.service, f.service) : undefined,
    f.source ? eq(funnelDaily.source, f.source) : undefined,
    f.locale ? eq(funnelDaily.locale, f.locale) : undefined,
  );
  const by = (column: typeof funnelDaily.service | typeof funnelDaily.source | typeof funnelDaily.locale) =>
    db
      .select({ key: column, viewed: sumOf(funnelDaily.viewed), confirmed: sumOf(funnelDaily.confirmed) })
      .from(funnelDaily)
      .where(where)
      .groupBy(column);
  const [[totals], byService, bySource, byLocale, [built]] = await Promise.all([
    db
      .select({
        viewed: sumOf(funnelDaily.viewed),
        step1: sumOf(funnelDaily.step1),
        step2: sumOf(funnelDaily.step2),
        step3: sumOf(funnelDaily.step3),
        confirmed: sumOf(funnelDaily.confirmed),
      })
      .from(funnelDaily)
      .where(where),
    by(funnelDaily.service),
    by(funnelDaily.source),
    by(funnelDaily.locale),
    db
      .select({ oldest: min(reportRollups.refreshedAt), days: count() })
      .from(reportRollups)
      .where(and(eq(reportRollups.report, FUNNEL_REPORT), gte(reportRollups.day, f.from), sql`${reportRollups.day} <= ${f.to}`)),
  ]);
  return {
    totals: totals ?? emptyCounts(),
    byService: funnelGroups(byService),
    bySource: funnelGroups(bySource),
    byLocale: funnelGroups(byLocale),
    updatedAt: built?.oldest ? new Date(built.oldest) : null,
    missingDays: daysIn(f.from, f.to) - Number(built?.days ?? 0),
  };
}

/** The entry sources seen in the funnel summary (the filter's choices). */
export async function listFunnelSources(actor: Actor): Promise<string[]> {
  if (!hasPermission(actor, "reports.view")) throw new AppError("FORBIDDEN");
  const rows = await requireDb().selectDistinct({ source: funnelDaily.source }).from(funnelDaily).orderBy(asc(funnelDaily.source)).limit(50);
  return rows.map((r) => r.source).filter((s) => s !== "");
}

export type Tally<K extends string = string> = { key: K; n: number };
export type CancelReason = { by: ActorType | null; reason: string | null; n: number };

export type OpsReport = {
  total: number;
  perDay: { day: string; n: number }[];
  byStatus: Tally<BookingStatus>[];
  bySource: Tally<BookingSource>[];
  byCity: Tally[];
  byService: { slug: string; nameEn: string; nameHi: string; n: number }[];
  assign: { avgMinutes: number | null; n: number };
  onTime: { percent: number | null; n: number };
  cancellations: { total: number; reasons: CancelReason[]; otherN: number };
  sms: { total: number; byStatus: Tally<SmsStatus>[]; byTemplate: Tally[] };
  maps: MapsWeek[];
};

const CANCEL_TOP = 10;
const SMS_TEMPLATES_TOP = 8;
const istDay = (column: SQLWrapper) => sql<string>`DATE_FORMAT(DATE_ADD(${column}, INTERVAL 330 MINUTE), '%Y-%m-%d')`;

function tally<K extends string>(rows: readonly { key: K; n: number }[]): Tally<K>[] {
  const out = new Map<K, number>();
  for (const r of rows) out.set(r.key, (out.get(r.key) ?? 0) + r.n);
  return [...out].map(([key, n]) => ({ key, n })).sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
}

export async function getOpsReport(actor: Actor, f: ReportFilters): Promise<OpsReport> {
  if (!canViewOps(actor)) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const { start, end } = reportRange(f.from, f.to);
  const cities = reportCities(cityScope(actor), f.city);
  // The booking filters (not the dates): city, service and who created it.
  const scoped = and(
    cities ? inArray(bookings.city, cities) : undefined,
    f.service ? eq(serviceCategories.slug, f.service) : undefined,
    f.bookingSource ? eq(bookings.source, f.bookingSource) : undefined,
  );
  const createdIn = and(gte(bookings.createdAt, start), lt(bookings.createdAt, end));
  const firstAt = min(bookingEvents.createdAt);
  const firstEvents = (status: BookingStatus) =>
    db
      .select({ createdAt: bookings.createdAt, scheduledDate: bookings.scheduledDate, timeSlot: bookings.timeSlot, at: firstAt })
      .from(bookingEvents)
      .innerJoin(bookings, eq(bookings.id, bookingEvents.bookingId))
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(and(eq(bookingEvents.toStatus, status), scoped))
      .groupBy(bookings.id, bookings.createdAt, bookings.scheduledDate, bookings.timeSlot)
      .having(and(gte(firstAt, start), lt(firstAt, end)));
  const reasonText = sql<string | null>`LEFT(${bookings.cancelReason}, 120)`;
  const smsCities = cities ? inArray(bookings.city, cities) : undefined;
  const pinCity = sql<string>`COALESCE(JSON_UNQUOTE(JSON_EXTRACT(${analyticsEvents.props}, '$.city')), '')`;
  const outcome = sql<string>`COALESCE(JSON_UNQUOTE(JSON_EXTRACT(${analyticsEvents.props}, '$.outcome')), '')`;
  const eventDay = istDay(analyticsEvents.createdAt);

  const [grid, assigned, arrived, cancelled, sms, mapRows] = await Promise.all([
    db
      .select({
        status: bookings.status,
        source: bookings.source,
        city: bookings.city,
        slug: serviceCategories.slug,
        nameEn: serviceCategories.nameEn,
        nameHi: serviceCategories.nameHi,
        day: istDay(bookings.createdAt),
        n: count(),
      })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(and(createdIn, scoped))
      .groupBy(bookings.status, bookings.source, bookings.city, serviceCategories.slug, serviceCategories.nameEn, serviceCategories.nameHi, istDay(bookings.createdAt)),
    firstEvents("assigned"),
    firstEvents("arrived"),
    db
      .select({ by: bookings.cancelledBy, reason: reasonText, n: count() })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(and(eq(bookings.status, "cancelled"), gte(bookings.cancelledAt, start), lt(bookings.cancelledAt, end), scoped))
      .groupBy(bookings.cancelledBy, reasonText)
      .orderBy(desc(count())),
    db
      .select({ status: smsMessages.status, template: smsMessages.template, n: count() })
      .from(smsMessages)
      .leftJoin(bookings, eq(bookings.id, smsMessages.bookingId))
      .where(and(eq(smsMessages.channel, "sms"), gte(smsMessages.createdAt, start), lt(smsMessages.createdAt, end), smsCities ? and(isNotNull(smsMessages.bookingId), smsCities) : undefined))
      .groupBy(smsMessages.status, smsMessages.template),
    db
      .select({ event: analyticsEvents.event, city: pinCity, outcome, day: eventDay, n: count() })
      .from(analyticsEvents)
      .where(
        and(
          inArray(analyticsEvents.event, ["address_pin_set", "maps_lookup_failed"]),
          gte(analyticsEvents.createdAt, start),
          lt(analyticsEvents.createdAt, end),
          cities ? inArray(pinCity, cities) : undefined,
        ),
      )
      .groupBy(analyticsEvents.event, pinCity, outcome, eventDay),
  ]);

  const rows = grid.map((r) => ({ ...r, n: Number(r.n), day: String(r.day) }));
  const perDayMap = new Map<string, number>();
  for (const r of rows) perDayMap.set(r.day, (perDayMap.get(r.day) ?? 0) + r.n);
  const services = new Map<string, { slug: string; nameEn: string; nameHi: string; n: number }>();
  for (const r of rows) {
    const s = services.get(r.slug) ?? { slug: r.slug, nameEn: r.nameEn, nameHi: r.nameHi, n: 0 };
    s.n += r.n;
    services.set(r.slug, s);
  }

  const waits = assigned.map((r) => (new Date(r.at!).getTime() - r.createdAt.getTime()) / 60_000);
  const onTime = arrived.filter((r) => new Date(r.at!).getTime() <= slotEnd(r.scheduledDate, r.timeSlot as TimeSlot).getTime()).length;

  const reasons = cancelled.map((r) => ({ by: r.by, reason: r.reason, n: Number(r.n) }));
  const smsRows = sms.map((r) => ({ ...r, n: Number(r.n) }));

  const weeks = new Map<string, { city: string; week: string; found: number; notFound: number; noResults: number; errors: number }>();
  for (const r of mapRows) {
    const week = weekStart(String(r.day));
    const key = `${r.city}|${week}`;
    const w = weeks.get(key) ?? { city: r.city, week, found: 0, notFound: 0, noResults: 0, errors: 0 };
    const n = Number(r.n);
    if (r.event === "address_pin_set" && r.outcome === "found") w.found += n;
    else if (r.event === "address_pin_set" && r.outcome === "not_found") w.notFound += n;
    else if (r.event === "maps_lookup_failed" && r.outcome === "error") w.errors += n;
    else if (r.event === "maps_lookup_failed") w.noResults += n;
    weeks.set(key, w);
  }

  return {
    total: rows.reduce((s, r) => s + r.n, 0),
    perDay: daysOf(f.from, f.to).map((day) => ({ day, n: perDayMap.get(day) ?? 0 })),
    byStatus: tally(rows.map((r) => ({ key: r.status, n: r.n }))),
    bySource: tally(rows.map((r) => ({ key: r.source, n: r.n }))),
    byCity: tally(rows.map((r) => ({ key: r.city ?? "—", n: r.n }))),
    byService: [...services.values()].sort((a, b) => b.n - a.n || a.nameEn.localeCompare(b.nameEn)),
    assign: { avgMinutes: waits.length > 0 ? Math.round(waits.reduce((s, m) => s + m, 0) / waits.length) : null, n: waits.length },
    onTime: { percent: arrived.length > 0 ? Math.round((onTime / arrived.length) * 100) : null, n: arrived.length },
    cancellations: {
      total: reasons.reduce((s, r) => s + r.n, 0),
      reasons: reasons.slice(0, CANCEL_TOP),
      otherN: reasons.slice(CANCEL_TOP).reduce((s, r) => s + r.n, 0),
    },
    sms: {
      total: smsRows.reduce((s, r) => s + r.n, 0),
      byStatus: tally(smsRows.map((r) => ({ key: r.status, n: r.n }))),
      byTemplate: tally(smsRows.map((r) => ({ key: r.template, n: r.n }))).slice(0, SMS_TEMPLATES_TOP),
    },
    maps: mapsWeeks([...weeks.values()]),
  };
}

/** Every service, hidden ones too (the filters' choices). */
export async function listReportServices(actor: Actor): Promise<{ slug: string; nameEn: string; nameHi: string }[]> {
  if (!hasPermission(actor, "reports.view")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select({ slug: serviceCategories.slug, nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi })
    .from(serviceCategories)
    .orderBy(asc(serviceCategories.nameEn));
}
