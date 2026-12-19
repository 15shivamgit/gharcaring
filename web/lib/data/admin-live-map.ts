import "server-only";
import { and, asc, count, eq, exists, gte, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import { bookings, mechanicLocations, mechanics, profiles, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { STALE_ONLINE_MS } from "@/lib/services/locations";
import { LIVE_MAP_MAX_BOOKINGS, LIVE_MAP_STATUSES, statusesOf, type LiveMapData, type LiveMapFilterStatus } from "@/lib/admin/live-map";
import { dashboardScope } from "./admin-dashboard";

/*
 * The admin live map (P5-T07, 07 §8): unfinished bookings with a pin, and the technicians who are
 * online or on a job with a fresh location — in the staff member's cities (`booking.assign`).
 */

/** On a job: from setting off until the repair is done (the dashboard's rule). */
const ON_JOB = ["on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"] as const;

export async function getLiveMap(
  actor: Actor,
  { now = new Date(), city = null, status = "all" }: { now?: Date; city?: string | null; status?: LiveMapFilterStatus } = {},
): Promise<LiveMapData> {
  if (!hasPermission(actor, "booking.assign")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const scope = dashboardScope(actor, city);
  const technician = alias(profiles, "technician");
  const inFilter = and(inArray(bookings.status, statusesOf(status)), scope ? inArray(bookings.city, scope) : undefined);
  // Waiting first, then by day and slot.
  const statusOrder = sql`FIELD(${bookings.status}, ${sql.join(
    LIVE_MAP_STATUSES.map((s) => sql`${s}`),
    sql`, `,
  )})`;
  const onJob = exists(
    db
      .select({ one: sql`1` })
      .from(bookings)
      .where(and(eq(bookings.mechanicId, mechanics.id), inArray(bookings.status, ON_JOB))),
  );

  const [pinned, [unpinned], techs] = await Promise.all([
    db
      .select({
        id: bookings.id,
        code: bookings.code,
        status: bookings.status,
        lat: bookings.lat,
        lng: bookings.lng,
        city: bookings.city,
        serviceEn: serviceCategories.nameEn,
        serviceHi: serviceCategories.nameHi,
        scheduledDate: bookings.scheduledDate,
        timeSlot: bookings.timeSlot,
        technician: technician.fullName,
      })
      .from(bookings)
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .leftJoin(technician, eq(technician.id, bookings.mechanicId))
      .where(and(inFilter, isNotNull(bookings.lat), isNotNull(bookings.lng)))
      .orderBy(statusOrder, asc(bookings.scheduledDate), asc(bookings.timeSlot), asc(bookings.code))
      .limit(LIVE_MAP_MAX_BOOKINGS),
    db
      .select({ n: count() })
      .from(bookings)
      .where(and(inFilter, or(isNull(bookings.lat), isNull(bookings.lng)))),
    db
      .select({
        id: mechanics.id,
        name: profiles.fullName,
        isOnline: mechanics.isOnline,
        onJob: sql<number>`${onJob}`.mapWith(Number),
        lat: mechanicLocations.lat,
        lng: mechanicLocations.lng,
        locatedAt: mechanicLocations.updatedAt,
      })
      .from(mechanics)
      .innerJoin(profiles, eq(profiles.id, mechanics.id))
      .innerJoin(mechanicLocations, eq(mechanicLocations.mechanicId, mechanics.id))
      .where(
        and(
          eq(mechanics.status, "approved"),
          gte(mechanicLocations.updatedAt, new Date(now.getTime() - STALE_ONLINE_MS)),
          scope ? or(isNull(mechanics.baseCity), inArray(mechanics.baseCity, scope)) : undefined,
        ),
      )
      .orderBy(asc(profiles.fullName)),
  ]);

  return {
    bookings: pinned.map((b) => ({ ...b, lat: b.lat!, lng: b.lng! })),
    technicians: techs.flatMap((m) => {
      const kind = m.onJob ? "job" : m.isOnline ? "online" : null;
      return kind ? [{ id: m.id, name: m.name ?? "—", kind, lat: m.lat, lng: m.lng, locatedAt: m.locatedAt.toISOString() }] : [];
    }),
    unpinned: Number(unpinned?.n ?? 0),
    serverTime: now.toISOString(),
  };
}
