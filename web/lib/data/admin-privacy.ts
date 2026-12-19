import "server-only";
import { and, asc, count, desc, eq, lte, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import { privacyRequests, profiles } from "@/lib/db/schema";
import { privacyRequestStatuses, privacyRequestTypes, type PrivacyRequestStatus, type PrivacyRequestType } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { privacyDueSoonBefore } from "@/lib/admin/privacy";

/*
 * DPDP privacy requests (AC-T16, 09 §6.8), `privacy.requests` (super admin, every city).
 */

export const PRIVACY_LIST_MAX = 200;

export type PrivacyFilters = { status: PrivacyRequestStatus | "all"; type: PrivacyRequestType | null };

const one = (v: unknown) => (Array.isArray(v) ? v[0] : v);
export function parsePrivacyFilters(query: Record<string, unknown>): PrivacyFilters {
  const status = one(query.status);
  const type = one(query.type);
  return {
    status: status === "all" || (privacyRequestStatuses as readonly unknown[]).includes(status) ? (status as PrivacyFilters["status"]) : "open",
    type: (privacyRequestTypes as readonly unknown[]).includes(type) ? (type as PrivacyRequestType) : null,
  };
}

function allow(actor: Actor) {
  if (!hasPermission(actor, "privacy.requests")) throw new AppError("FORBIDDEN");
}

const person = alias(profiles, "person");
const creator = alias(profiles, "creator");
const handler = alias(profiles, "handler");

const ROW = {
  id: privacyRequests.id,
  type: privacyRequests.type,
  channel: privacyRequests.channel,
  status: privacyRequests.status,
  details: privacyRequests.details,
  dueAt: privacyRequests.dueAt,
  createdAt: privacyRequests.createdAt,
  completedAt: privacyRequests.completedAt,
  resolution: privacyRequests.resolution,
  userId: privacyRequests.userId,
  personName: person.fullName,
  personRole: person.role,
  personPhone: person.phone,
  personDeletedAt: person.deletedAt,
  personAnonymisedAt: person.anonymisedAt,
};


export async function listPrivacyRequests(actor: Actor, f: PrivacyFilters) {
  allow(actor);
  const filter: SQL | undefined = and(f.status === "all" ? undefined : eq(privacyRequests.status, f.status), f.type ? eq(privacyRequests.type, f.type) : undefined);
  return requireDb()
    .select(ROW)
    .from(privacyRequests)
    .innerJoin(person, eq(person.id, privacyRequests.userId))
    .where(filter)
    // Open ones first, the soonest due first; closed ones newest first.
    .orderBy(sql`${privacyRequests.status} = 'open' DESC`, asc(sql`IF(${privacyRequests.status} = 'open', ${privacyRequests.dueAt}, NULL)`), desc(privacyRequests.createdAt))
    .limit(PRIVACY_LIST_MAX);
}

export async function getPrivacyRequest(actor: Actor, id: string) {
  allow(actor);
  const [row] = await requireDb()
    .select({ ...ROW, createdByName: creator.fullName, handledByName: handler.fullName })
    .from(privacyRequests)
    .innerJoin(person, eq(person.id, privacyRequests.userId))
    .innerJoin(creator, eq(creator.id, privacyRequests.createdBy))
    .leftJoin(handler, eq(handler.id, privacyRequests.handledBy))
    .where(eq(privacyRequests.id, id));
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}

/** Open requests of one person (the customer / partner page). */
export async function openPrivacyRequestsOf(actor: Actor, userId: string) {
  if (!hasPermission(actor, "privacy.requests")) return [];
  return requireDb()
    .select({ id: privacyRequests.id, type: privacyRequests.type, dueAt: privacyRequests.dueAt })
    .from(privacyRequests)
    .where(and(eq(privacyRequests.userId, userId), eq(privacyRequests.status, "open")))
    .orderBy(asc(privacyRequests.dueAt));
}

/** The dashboard's count: open requests due within 7 days, or overdue (0 without the permission). */
export async function countPrivacyDueSoon(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<number> {
  if (!hasPermission(actor, "privacy.requests")) return 0;
  const [row] = await requireDb()
    .select({ n: count() })
    .from(privacyRequests)
    .where(and(eq(privacyRequests.status, "open"), lte(privacyRequests.dueAt, privacyDueSoonBefore(now))));
  return row?.n ?? 0;
}
