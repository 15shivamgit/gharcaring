import "server-only";
import { and, desc, eq, exists, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { addresses, bookings, broadcasts, mechanicSkills, mechanics, profiles, type BroadcastAudience, type Broadcast } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { normalAudience } from "@/lib/comms/broadcasts";
import { audienceInput } from "@/lib/validation/comms";

/*
 * Broadcasts (AC-T08, 09 §6.6): who an audience reaches, the estimate on the form, and the list
 * (`comms.broadcast`; a city-scoped staff member sees the broadcasts to their own cities only).
 */

/**
 * The audience's user ids. Customers: not blocked; with cities, a saved address or a booking in one
 * of them. Partners: approved technicians (partners and in-house); cities = base city, skills = any.
 */
function audienceQuery(db: Tx | ReturnType<typeof requireDb>, a: BroadcastAudience) {
  if (a.to === "customers") {
    const where: SQL[] = [eq(profiles.role, "customer"), eq(profiles.isBlocked, false), isNull(profiles.deletedAt)];
    if (a.cities.length) {
      where.push(
        sql`(${exists(
          db
            .select({ one: sql`1` })
            .from(addresses)
            .where(and(eq(addresses.userId, profiles.id), isNull(addresses.deletedAt), inArray(addresses.city, a.cities))),
        )} OR ${exists(
          db
            .select({ one: sql`1` })
            .from(bookings)
            .where(and(eq(bookings.customerId, profiles.id), inArray(bookings.city, a.cities))),
        )})`,
      );
    }
    return db.select({ id: profiles.id }).from(profiles).where(and(...where));
  }
  const where: SQL[] = [eq(mechanics.status, "approved"), isNull(profiles.deletedAt)];
  if (a.cities.length) where.push(inArray(mechanics.baseCity, a.cities));
  if (a.skills.length) {
    where.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(mechanicSkills)
          .where(and(eq(mechanicSkills.mechanicId, mechanics.id), inArray(mechanicSkills.categoryId, a.skills))),
      ),
    );
  }
  return db.select({ id: mechanics.id }).from(mechanics).innerJoin(profiles, eq(profiles.id, mechanics.id)).where(and(...where));
}

export async function audienceUserIds(tx: Tx, a: BroadcastAudience): Promise<string[]> {
  return (await audienceQuery(tx, a)).map((r) => r.id);
}

/**
 * The cities this staff member may send to: unscoped staff anything (none = everyone); scoped
 * staff must pick cities, all inside their scope (none → CITY_REQUIRED, outside → FORBIDDEN).
 */
export function checkAudienceScope(actor: Actor, a: BroadcastAudience): void {
  if (!hasPermission(actor, "comms.broadcast")) throw new AppError("FORBIDDEN");
  const scope = cityScope(actor);
  if (!scope) return;
  if (a.cities.length === 0) throw new AppError("CITY_REQUIRED");
  if (!a.cities.every((c) => hasPermission(actor, "comms.broadcast", c))) throw new AppError("FORBIDDEN");
}

/** "About N people" on the form; same rules as the send. Null when the audience isn't valid yet. */
export async function estimateRecipients(actor: Actor, input: unknown): Promise<number | null> {
  if (!hasPermission(actor, "comms.broadcast")) throw new AppError("FORBIDDEN");
  const r = audienceInput.safeParse(input);
  if (!r.success) return null;
  const a = normalAudience(r.data);
  try {
    checkAudienceScope(actor, a);
  } catch {
    return null;
  }
  const db = requireDb();
  const [row] = await db.select({ n: sql<number>`COUNT(*)` }).from(audienceQuery(db, a).as("a"));
  return Number(row?.n ?? 0);
}

export type BroadcastRow = Pick<
  Broadcast,
  "id" | "audience" | "titleEn" | "titleHi" | "bodyEn" | "bodyHi" | "link" | "scheduledAt" | "status" | "sentAt" | "recipientsCount" | "createdAt"
> & { by: string | null };

/** The newest 100 broadcasts the staff member may see. */
export async function listBroadcasts(actor: Actor): Promise<BroadcastRow[]> {
  if (!hasPermission(actor, "comms.broadcast")) throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select({
      id: broadcasts.id,
      audience: broadcasts.audience,
      titleEn: broadcasts.titleEn,
      titleHi: broadcasts.titleHi,
      bodyEn: broadcasts.bodyEn,
      bodyHi: broadcasts.bodyHi,
      link: broadcasts.link,
      scheduledAt: broadcasts.scheduledAt,
      status: broadcasts.status,
      sentAt: broadcasts.sentAt,
      recipientsCount: broadcasts.recipientsCount,
      createdAt: broadcasts.createdAt,
      by: profiles.fullName,
    })
    .from(broadcasts)
    .leftJoin(profiles, eq(profiles.id, broadcasts.createdBy))
    .orderBy(desc(broadcasts.scheduledAt))
    .limit(100);
  return rows.filter((r) => mayManage(actor, r.audience));
}

/** A scoped staff member manages broadcasts whose cities are all theirs (never "all cities"). */
export function mayManage(actor: Actor, a: BroadcastAudience): boolean {
  if (!hasPermission(actor, "comms.broadcast")) return false;
  if (!cityScope(actor)) return true;
  return a.cities.length > 0 && a.cities.every((c) => hasPermission(actor, "comms.broadcast", c));
}
