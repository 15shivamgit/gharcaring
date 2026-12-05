import "server-only";
import { and, asc, count, desc, eq, lt } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingEvents, bookings, mechanics, profiles, serviceCategories } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import { isAdmin, type Actor } from "@/lib/auth/actor";
import { todayIST } from "@/lib/utils/dates";

/*
 * Admin dashboard v1 (P2-T09, 09-module-admin-console §4). Staff only.
 *
 *   KPIs        — bookings scheduled for today (IST): total, pending, in progress, completed,
 *                 cancelled. Revenue arrives with payments (Phase 7).
 *   Attention   — pending bookings (any date) created more than 10 minutes ago: the total, and
 *                 the 20 oldest; and partner applications waiting for review (P3-T05).
 *   Activity    — the latest booking events across all bookings (internal ones included).
 */

export const STALE_PENDING_MINUTES = 10;
const LIST_LIMIT = 20;

const IN_PROGRESS: readonly BookingStatus[] = ["assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"];

export type DashboardKpis = { total: number; pending: number; inProgress: number; completed: number; cancelled: number };

export async function getAdminDashboard(actor: Actor, { now = new Date() }: { now?: Date } = {}) {
  if (!isAdmin(actor)) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const today = todayIST(now);
  const staleBefore = new Date(now.getTime() - STALE_PENDING_MINUTES * 60_000);

  const stale = and(eq(bookings.status, "pending"), lt(bookings.createdAt, staleBefore));
  const [byStatus, [staleCount], stalePending, recentEvents, [applications]] = await Promise.all([
    db
      .select({ status: bookings.status, n: count() })
      .from(bookings)
      .where(eq(bookings.scheduledDate, today))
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
      .orderBy(desc(bookingEvents.id))
      .limit(LIST_LIMIT),
    db.select({ n: count() }).from(mechanics).where(eq(mechanics.status, "pending_review")),
  ]);

  const n = (statuses: readonly BookingStatus[]) =>
    byStatus.filter((r) => statuses.includes(r.status)).reduce((sum, r) => sum + Number(r.n), 0);
  const kpis: DashboardKpis = {
    total: byStatus.reduce((sum, r) => sum + Number(r.n), 0),
    pending: n(["pending"]),
    inProgress: n(IN_PROGRESS),
    completed: n(["completed"]),
    cancelled: n(["cancelled"]),
  };

  return {
    today,
    kpis,
    stalePending,
    stalePendingCount: Number(staleCount?.n ?? 0),
    recentEvents,
    partnerApplications: Number(applications?.n ?? 0),
  };
}

export type AdminDashboard = Awaited<ReturnType<typeof getAdminDashboard>>;
