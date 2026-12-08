import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, like, lte, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import { bookings, leadNotes, leads, marketingSubscribers, profiles, rolePermissions, serviceCategories, staffMembers } from "@/lib/db/schema";
import type { LeadStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission, type Permission } from "@/lib/auth/permissions";
import { OPEN_LEAD_STATUSES, type AdminLeadFilters, type AdminSubscriberFilters } from "@/lib/admin/lead-filters";

/*
 * Staff reads of leads and marketing subscribers (AC-T23, 09 §6.7b). A lead's city scopes it like
 * a booking: outside the staff member's cities it answers NOT_FOUND; a lead without a city is in
 * every scope.
 */

export const LEAD_PAGE_SIZE = 25;
export const SUBSCRIBER_PAGE_SIZE = 25;

const assignee = alias(profiles, "lead_assignee");
const author = alias(profiles, "lead_note_author");
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Leads in the staff member's cities, and those without a city. */
function inStaffCities(actor: Actor): SQL | undefined {
  const scope = cityScope(actor);
  return scope ? or(isNull(leads.city), inArray(leads.city, scope)) : undefined;
}

/** "Needs attention": new, or open with its follow-up time passed. */
export function needsAttention(now: Date): SQL {
  return or(eq(leads.status, "new"), and(inArray(leads.status, [...OPEN_LEAD_STATUSES]), lte(leads.followUpAt, now)))!;
}

function leadSearch(q: string): SQL | undefined {
  const compact = q.replace(/[\s-]/g, "");
  const full = compact.match(/^(?:\+?91)?([6-9]\d{9})$/);
  if (full) return eq(leads.phone, `+91${full[1]}`);
  if (/^\d{4,}$/.test(compact)) return like(leads.phone, `%${compact}`);
  return q.trim().length >= 2 ? like(leads.name, `%${escapeLike(q.trim())}%`) : undefined;
}

function leadOrder({ sort, dir }: AdminLeadFilters): SQL[] {
  const by = dir === "asc" ? asc : desc;
  // Follow-up: soonest first by default, leads without one last.
  if (sort === "follow_up") return [sql`${leads.followUpAt} IS NULL`, dir === "desc" ? desc(leads.followUpAt) : asc(leads.followUpAt), desc(leads.id)];
  return [by(leads.createdAt), by(leads.id)];
}

/** Staff leads table: search, type, status, assignee and "needs attention"; page-numbered with a total. */
export async function listLeadsForAdmin(actor: Actor, filters: AdminLeadFilters = {}, now = new Date()) {
  if (!hasPermission(actor, "lead.view")) throw new AppError("FORBIDDEN");
  const pageSize = Math.min(Math.max(filters.pageSize ?? LEAD_PAGE_SIZE, 1), 100);
  const page = Math.max(Math.floor(filters.page ?? 1), 1);
  const where: (SQL | undefined)[] = [inStaffCities(actor)];
  if (filters.q?.trim()) where.push(leadSearch(filters.q) ?? sql`FALSE`);
  if (filters.type) where.push(eq(leads.type, filters.type));
  if (filters.status === "open") where.push(inArray(leads.status, [...OPEN_LEAD_STATUSES]));
  else if (filters.status) where.push(eq(leads.status, filters.status));
  if (filters.assignee === "me") where.push(eq(leads.assigneeId, actor.userId));
  else if (filters.assignee === "none") where.push(isNull(leads.assigneeId));
  else if (filters.assignee) where.push(eq(leads.assigneeId, filters.assignee));
  if (filters.due) where.push(needsAttention(now));
  const condition = and(...where);

  const db = requireDb();
  const [items, [totalRow]] = await Promise.all([
    db
      .select({
        id: leads.id,
        type: leads.type,
        name: leads.name,
        phone: leads.phone,
        city: leads.city,
        status: leads.status,
        followUpAt: leads.followUpAt,
        createdAt: leads.createdAt,
        assigneeName: assignee.fullName,
        serviceEn: serviceCategories.nameEn,
        serviceHi: serviceCategories.nameHi,
      })
      .from(leads)
      .leftJoin(assignee, eq(assignee.id, leads.assigneeId))
      .leftJoin(serviceCategories, eq(serviceCategories.id, leads.serviceId))
      .where(condition)
      .orderBy(...leadOrder(filters))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(leads).where(condition),
  ]);
  return { items, total: Number(totalRow?.n ?? 0), page, pageSize };
}

export type AdminLeadRow = Awaited<ReturnType<typeof listLeadsForAdmin>>["items"][number];

/** The lead's city and status, after checking `permission` there; NOT_FOUND when missing or out of scope. */
export async function requireLeadInScope(actor: Actor, leadId: string, permission: Permission = "lead.view") {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
  const [row] = await requireDb().select({ id: leads.id, city: leads.city, status: leads.status }).from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!row || !hasPermission(actor, permission, row.city)) throw new AppError("NOT_FOUND");
  return row;
}

/** One lead with its notes (newest first), assignee, service and converted booking. */
export async function getLeadForAdmin(actor: Actor, leadId: string) {
  await requireLeadInScope(actor, leadId);
  const db = requireDb();
  const [[lead], notes] = await Promise.all([
    db
      .select({
        lead: leads,
        assigneeName: assignee.fullName,
        service: { id: serviceCategories.id, slug: serviceCategories.slug, nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi },
        bookingCode: bookings.code,
      })
      .from(leads)
      .leftJoin(assignee, eq(assignee.id, leads.assigneeId))
      .leftJoin(serviceCategories, eq(serviceCategories.id, leads.serviceId))
      .leftJoin(bookings, eq(bookings.id, leads.convertedBookingId))
      .where(eq(leads.id, leadId))
      .limit(1),
    db
      .select({ id: leadNotes.id, body: leadNotes.body, createdAt: leadNotes.createdAt, authorName: author.fullName })
      .from(leadNotes)
      .leftJoin(author, eq(author.id, leadNotes.authorId))
      .where(eq(leadNotes.leadId, leadId))
      .orderBy(desc(leadNotes.createdAt), desc(leadNotes.id)),
  ]);
  const { lead: row, ...rest } = lead!;
  return { ...row, ...rest, service: rest.service?.id ? rest.service : null, notes };
}

export type AdminLead = Awaited<ReturnType<typeof getLeadForAdmin>>;

/**
 * Active staff who may take a lead in `city`: their role has `lead.view` and their cities include
 * it (or are all cities). A lead without a city can go to any of them.
 */
export async function listLeadAssignees(actor: Actor, city: string | null): Promise<{ id: string; name: string | null }[]> {
  if (!hasPermission(actor, "lead.manage")) throw new AppError("FORBIDDEN");
  const where: (SQL | undefined)[] = [eq(staffMembers.isActive, true), eq(rolePermissions.permission, "lead.view")];
  if (city !== null) where.push(sql`(JSON_LENGTH(${staffMembers.cities}) = 0 OR JSON_CONTAINS(${staffMembers.cities}, JSON_QUOTE(${city})))`);
  return requireDb()
    .select({ id: profiles.id, name: profiles.fullName })
    .from(staffMembers)
    .innerJoin(rolePermissions, eq(rolePermissions.staffRole, staffMembers.staffRole))
    .innerJoin(profiles, eq(profiles.id, staffMembers.userId))
    .where(and(...where))
    .orderBy(asc(profiles.fullName));
}

/** Is `assigneeId` someone listLeadAssignees would offer for this city? */
export async function isLeadAssignee(assigneeId: string, city: string | null): Promise<boolean> {
  const where: (SQL | undefined)[] = [eq(staffMembers.userId, assigneeId), eq(staffMembers.isActive, true), eq(rolePermissions.permission, "lead.view")];
  if (city !== null) where.push(sql`(JSON_LENGTH(${staffMembers.cities}) = 0 OR JSON_CONTAINS(${staffMembers.cities}, JSON_QUOTE(${city})))`);
  const [row] = await requireDb()
    .select({ id: staffMembers.userId })
    .from(staffMembers)
    .innerJoin(rolePermissions, eq(rolePermissions.staffRole, staffMembers.staffRole))
    .where(and(...where))
    .limit(1);
  return Boolean(row);
}

/** The sidebar badge and dashboard tile: leads needing attention in the staff member's cities (0 without `lead.view`). */
export async function countLeadsNeedingAttention(actor: Actor, now = new Date()): Promise<number> {
  if (!hasPermission(actor, "lead.view")) return 0;
  const [row] = await requireDb()
    .select({ n: count() })
    .from(leads)
    .where(and(inStaffCities(actor), needsAttention(now)));
  return Number(row?.n ?? 0);
}

export type LeadPrefill = { leadId: string; phone: string; name: string; serviceId: string | null; message: string | null; city: string | null };

const CONVERTIBLE: readonly LeadStatus[] = OPEN_LEAD_STATUSES;

/**
 * What "Create phone booking" / "Start partner onboarding" fill in from a lead (09 §6.7b), or
 * undefined when the lead is missing, out of scope, already converted or closed.
 */
export async function leadPrefill(actor: Actor, leadId: string): Promise<LeadPrefill | undefined> {
  if (!hasPermission(actor, "lead.manage")) return undefined;
  const [row] = await requireDb()
    .select({ id: leads.id, phone: leads.phone, name: leads.name, serviceId: leads.serviceId, message: leads.message, city: leads.city, status: leads.status })
    .from(leads)
    .where(eq(leads.id, leadId))
    .limit(1);
  if (!row || !hasPermission(actor, "lead.manage", row.city) || !CONVERTIBLE.includes(row.status)) return undefined;
  return { leadId: row.id, phone: row.phone.replace(/^\+91/, ""), name: row.name, serviceId: row.serviceId, message: row.message, city: row.city };
}

// ── Marketing subscribers ───────────────────────────────────────────────────────

function subscriberWhere(filters: AdminSubscriberFilters): SQL | undefined {
  const where: (SQL | undefined)[] = [];
  const q = filters.q?.trim();
  if (q) {
    const digits = q.replace(/[\s-]/g, "");
    if (/^\+?\d{4,}$/.test(digits)) where.push(like(marketingSubscribers.phone, `%${digits.replace(/^\+/, "").slice(-10)}`));
    else if (q.length >= 2) where.push(like(marketingSubscribers.email, `%${escapeLike(q)}%`));
    else where.push(sql`FALSE`);
  }
  if (filters.channel) where.push(sql`JSON_CONTAINS(${marketingSubscribers.channels}, JSON_QUOTE(${filters.channel}))`);
  if (filters.status === "subscribed") where.push(isNull(marketingSubscribers.unsubscribedAt));
  if (filters.status === "unsubscribed") where.push(sql`${marketingSubscribers.unsubscribedAt} IS NOT NULL`);
  return and(...where);
}

const subscriberFields = {
  id: marketingSubscribers.id,
  phone: marketingSubscribers.phone,
  email: marketingSubscribers.email,
  channels: marketingSubscribers.channels,
  source: marketingSubscribers.source,
  consentAt: marketingSubscribers.consentAt,
  unsubscribedAt: marketingSubscribers.unsubscribedAt,
};

/** The Subscribers screen (`subscriber.manage`): newest opt-ins first. Not city-scoped (no city on a subscriber). */
export async function listSubscribersForAdmin(actor: Actor, filters: AdminSubscriberFilters = {}) {
  if (!hasPermission(actor, "subscriber.manage")) throw new AppError("FORBIDDEN");
  const pageSize = Math.min(Math.max(filters.pageSize ?? SUBSCRIBER_PAGE_SIZE, 1), 100);
  const page = Math.max(Math.floor(filters.page ?? 1), 1);
  const condition = subscriberWhere(filters);
  const db = requireDb();
  const [items, [totalRow]] = await Promise.all([
    db
      .select(subscriberFields)
      .from(marketingSubscribers)
      .where(condition)
      .orderBy(desc(marketingSubscribers.consentAt), desc(marketingSubscribers.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(marketingSubscribers).where(condition),
  ]);
  return { items, total: Number(totalRow?.n ?? 0), page, pageSize };
}

export type AdminSubscriberRow = Awaited<ReturnType<typeof listSubscribersForAdmin>>["items"][number];

/** The same rows for the CSV (`subscriber.export`), at most `limit`. */
export async function listSubscribersForExport(actor: Actor, filters: AdminSubscriberFilters, limit: number): Promise<AdminSubscriberRow[]> {
  if (!hasPermission(actor, "subscriber.export")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select(subscriberFields)
    .from(marketingSubscribers)
    .where(subscriberWhere(filters))
    .orderBy(desc(marketingSubscribers.consentAt), desc(marketingSubscribers.id))
    .limit(limit);
}
