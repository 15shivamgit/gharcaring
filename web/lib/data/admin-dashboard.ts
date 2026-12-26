import "server-only";
import { and, asc, count, desc, eq, gte, inArray, isNull, min, notInArray, or, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingEvents, bookingMessages, bookingOtps, bookings, mechanics, profiles, serviceCategories } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { todayIST } from "@/lib/utils/dates";
import { addDays } from "@/lib/bookings/slots";
import { MAX_OTP_ATTEMPTS } from "@/lib/bookings/job-rules";
import { attentionReason, hasOpenOffer, needsStaff } from "@/lib/bookings/attention";
import { openReport } from "./chat";
import { getSetting } from "./settings";

/*
 * Admin dashboard v1 (P2-T09, 09-module-admin-console §4). Staff only.
 *
 *   KPIs        — bookings scheduled for today (IST): total, pending, in progress, completed,
 *                 cancelled. Revenue arrives with payments (Phase 7).
 *   Attention   — bookings that need staff (lib/bookings/attention.ts: pending for more than
 *                 10 minutes, or dispatch gave up): the total, and the 20 oldest with the reason
 *                 (P4-T10); and partner applications waiting for review (P3-T05).
 *   Activity    — the latest booking events across all bookings (internal ones included), but
 *                 not the reminder marker: one per booking a day (P6-T05).
 *
 * v2 (AC-T03): an optional city (the dashboard's filter, inside the staff member's scope), the
 * same tiles for the same weekday last week, and two more attention lists: start codes locked
 * after 5 wrong tries, and estimates above the rate card. P9-T13: reported chat messages.
 */

export { STALE_PENDING_MINUTES } from "@/lib/bookings/attention";
const LIST_LIMIT = 20;

const IN_PROGRESS: readonly BookingStatus[] = ["assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"];

export type DashboardKpis = { total: number; pending: number; inProgress: number; completed: number; cancelled: number };

/** The cities a dashboard widget covers: the picked city when it's in the staff member's scope, else their scope (null = all). */
export function dashboardScope(actor: Actor, city?: string | null): string[] | null {
  const scope = cityScope(actor);
  if (city && (!scope || scope.includes(city))) return [city];
  return scope;
}

const UNFINISHED: readonly BookingStatus[] = ["pending", ...IN_PROGRESS];

/** The booking tiles, Needs attention and recent activity (`booking.view`, only the staff member's cities — AC-T01). */
export async function getAdminDashboard(actor: Actor, { now = new Date(), city = null }: { now?: Date; city?: string | null } = {}) {
  if (!hasPermission(actor, "booking.view")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const today = todayIST(now);
  const lastWeekDay = addDays(today, -7);
  const [maxAttempts, autoDispatch] = await Promise.all([getSetting("max_dispatch_attempts"), getSetting("auto_dispatch_enabled")]);
  const scope = dashboardScope(actor, city);
  const inCities = scope ? inArray(bookings.city, scope) : undefined;
  const partnersInCities = scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined;
  const stale = and(needsStaff(now, maxAttempts), inCities);
  const listed = {
    id: bookings.id,
    code: bookings.code,
    city: bookings.city,
    scheduledDate: bookings.scheduledDate,
    timeSlot: bookings.timeSlot,
    customerName: profiles.fullName,
    category: { nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi },
  };
  const moderates = hasPermission(actor, "chat.moderate");
  const [byStatus, lastWeekByStatus, [staleCount], stalePending, recentEvents, [applications], otpLocked, outOfRange, reportedChats, [reports]] = await Promise.all([
    db
      .select({ status: bookings.status, n: count() })
      .from(bookings)
      .where(and(eq(bookings.scheduledDate, today), inCities))
      .groupBy(bookings.status),
    db
      .select({ status: bookings.status, n: count() })
      .from(bookings)
      .where(and(eq(bookings.scheduledDate, lastWeekDay), inCities))
      .groupBy(bookings.status),
    db.select({ n: count() }).from(bookings).where(stale),
    db
      .select({
        id: bookings.id,
        code: bookings.code,
        city: bookings.city,
        scheduledDate: bookings.scheduledDate,
        timeSlot: bookings.timeSlot,
        createdAt: bookings.createdAt,
        lat: bookings.lat,
        dispatchAttempts: bookings.dispatchAttempts,
        hasOpenOffer: hasOpenOffer(),
        customerName: profiles.fullName,
        category: { nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi },
      })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .innerJoin(profiles, eq(profiles.id, bookings.customerId))
      .where(stale)
      .orderBy(asc(bookings.createdAt))
      .limit(LIST_LIMIT),
    db
      .select({
        id: bookingEvents.id,
        event: bookingEvents.event,
        toStatus: bookingEvents.toStatus,
        actorType: bookingEvents.actorType,
        createdAt: bookingEvents.createdAt,
        bookingId: bookings.id,
        code: bookings.code,
      })
      .from(bookingEvents)
      .innerJoin(bookings, eq(bookings.id, bookingEvents.bookingId))
      .where(and(notInArray(bookingEvents.event, ["slot_reminder", "sms_sent", "whatsapp_sent"]), inCities))
      .orderBy(desc(bookingEvents.id))
      .limit(LIST_LIMIT),
    hasPermission(actor, "partner.view")
      ? db.select({ n: count() }).from(mechanics).where(and(eq(mechanics.status, "pending_review"), partnersInCities))
      : Promise.resolve([{ n: 0 }]),
    // Start code locked (AC-T03): the technician is at the door and can't start.
    db
      .select(listed)
      .from(bookings)
      .innerJoin(bookingOtps, eq(bookingOtps.bookingId, bookings.id))
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .innerJoin(profiles, eq(profiles.id, bookings.customerId))
      .where(and(eq(bookings.status, "arrived"), gte(bookingOtps.attempts, MAX_OTP_ATTEMPTS), isNull(bookingOtps.verifiedAt), inCities))
      .orderBy(asc(bookings.updatedAt))
      .limit(LIST_LIMIT),
    // An estimate above the rate card (P3-T07 flag), on a booking that isn't finished.
    db
      .select(listed)
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .innerJoin(profiles, eq(profiles.id, bookings.customerId))
      .where(and(inArray(bookings.status, UNFINISHED), sql`JSON_CONTAINS(${bookings.flags}, '"estimate_out_of_range"')`, inCities))
      .orderBy(asc(bookings.updatedAt))
      .limit(LIST_LIMIT),
    // Reported chat messages (P9-T13, 06 §19.5): their bookings, oldest report first, and how many reports in all.
    moderates
      ? db
          .select(listed)
          .from(bookingMessages)
          .innerJoin(bookings, eq(bookings.id, bookingMessages.bookingId))
          .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
          .innerJoin(profiles, eq(profiles.id, bookings.customerId))
          .where(and(openReport(), inCities))
          .groupBy(bookings.id, profiles.fullName, serviceCategories.nameEn, serviceCategories.nameHi)
          .orderBy(asc(min(bookingMessages.reportedAt)))
          .limit(LIST_LIMIT)
      : Promise.resolve([]),
    moderates
      ? db.select({ n: count() }).from(bookingMessages).innerJoin(bookings, eq(bookings.id, bookingMessages.bookingId)).where(and(openReport(), inCities))
      : Promise.resolve([{ n: 0 }]),
  ]);

  const tiles = (rows: { status: BookingStatus; n: number }[]): DashboardKpis => {
    const n = (statuses: readonly BookingStatus[]) => rows.filter((r) => statuses.includes(r.status)).reduce((sum, r) => sum + Number(r.n), 0);
    return {
      total: rows.reduce((sum, r) => sum + Number(r.n), 0),
      pending: n(["pending"]),
      inProgress: n(IN_PROGRESS),
      completed: n(["completed"]),
      cancelled: n(["cancelled"]),
    };
  };

  return {
    today,
    kpis: tiles(byStatus),
    /** The same tiles for the same weekday last week (AC-T03). */
    lastWeek: tiles(lastWeekByStatus),
    lastWeekDay,
    otpLocked,
    outOfRange,
    reportedChats,
    reportedChatMessages: Number(reports?.n ?? 0),
    stalePending: stalePending.map(({ lat, hasOpenOffer: open, ...b }) => ({ ...b, reason: attentionReason({ lat, dispatchAttempts: b.dispatchAttempts, hasOpenOffer: open }, maxAttempts, autoDispatch) })),
    maxAttempts,
    stalePendingCount: Number(staleCount?.n ?? 0),
    recentEvents,
    partnerApplications: Number(applications?.n ?? 0),
  };
}

export type AdminDashboard = Awaited<ReturnType<typeof getAdminDashboard>>;
