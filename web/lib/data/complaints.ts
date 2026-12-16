import "server-only";
import { and, asc, count, desc, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import { bookings, complaintEvents, complaints, profiles, serviceCategories } from "@/lib/db/schema";
import type { ComplaintCategory, ComplaintStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { ACTIVE_COMPLAINT_STATUSES, CUSTOMER_EVENTS } from "@/lib/complaints/rules";

/*
 * Reads of complaints (P8-T03, 06 §15). The customer sees their own on the booking; staff need
 * `complaint.manage`, and a complaint outside their cities answers NOT_FOUND (lists leave it out).
 */

export const COMPLAINT_PAGE_SIZE = 25;

const customer = alias(profiles, "complaint_customer");
const technician = alias(profiles, "complaint_technician");
const assignee = alias(profiles, "complaint_assignee");
const resolver = alias(profiles, "complaint_resolver");
const author = alias(profiles, "complaint_event_author");

/** The customer's complaint on their own booking, with the steps they see; null when none. */
export async function getOwnComplaint(actor: Actor, bookingId: string) {
  const db = requireDb();
  const [row] = await db
    .select({
      id: complaints.id,
      category: complaints.category,
      description: complaints.description,
      photoFileIds: complaints.photoFileIds,
      status: complaints.status,
      resolutionNote: complaints.resolutionNote,
      createdAt: complaints.createdAt,
    })
    .from(complaints)
    .where(and(eq(complaints.bookingId, bookingId), eq(complaints.raisedBy, actor.userId)))
    .limit(1);
  if (!row) return null;
  const steps = await db
    .select({ event: complaintEvents.event, createdAt: complaintEvents.createdAt })
    .from(complaintEvents)
    .where(and(eq(complaintEvents.complaintId, row.id), inArray(complaintEvents.event, [...CUSTOMER_EVENTS])))
    .orderBy(asc(complaintEvents.id));
  return { ...row, steps };
}

export type OwnComplaint = NonNullable<Awaited<ReturnType<typeof getOwnComplaint>>>;

/** Whether the booking already has a complaint (the report screen's check). */
export async function bookingHasComplaint(bookingId: string): Promise<boolean> {
  const [row] = await requireDb().select({ id: complaints.id }).from(complaints).where(eq(complaints.bookingId, bookingId)).limit(1);
  return Boolean(row);
}

export type AdminComplaintFilters = {
  /** One status, or "active" (open + in progress). */
  status?: ComplaintStatus | "active";
  category?: ComplaintCategory;
  /** Only the ones assigned to this staff member. */
  mine?: boolean;
  customerId?: string;
  mechanicId?: string;
  page?: number;
  pageSize?: number;
};

function inStaffCities(actor: Actor): SQL | undefined {
  const scope = cityScope(actor);
  return scope ? or(isNull(complaints.city), inArray(complaints.city, scope)) : undefined;
}

function requireManage(actor: Actor) {
  if (!hasPermission(actor, "complaint.manage")) throw new AppError("FORBIDDEN");
}

/** The staff queue: newest first, page-numbered with a total. */
export async function listComplaintsForAdmin(actor: Actor, filters: AdminComplaintFilters = {}) {
  requireManage(actor);
  const pageSize = Math.min(Math.max(filters.pageSize ?? COMPLAINT_PAGE_SIZE, 1), 100);
  const page = Math.max(Math.floor(filters.page ?? 1), 1);
  const where: (SQL | undefined)[] = [inStaffCities(actor)];
  if (filters.status === "active") where.push(inArray(complaints.status, [...ACTIVE_COMPLAINT_STATUSES]));
  else if (filters.status) where.push(eq(complaints.status, filters.status));
  if (filters.category) where.push(eq(complaints.category, filters.category));
  if (filters.mine) where.push(eq(complaints.assigneeId, actor.userId));
  if (filters.customerId) where.push(eq(complaints.raisedBy, filters.customerId));
  if (filters.mechanicId) where.push(eq(complaints.mechanicId, filters.mechanicId));
  const condition = and(...where);
  const db = requireDb();
  const [items, [total]] = await Promise.all([
    db
      .select({
        id: complaints.id,
        createdAt: complaints.createdAt,
        category: complaints.category,
        status: complaints.status,
        city: complaints.city,
        bookingCode: bookings.code,
        customerName: customer.fullName,
        technicianName: technician.fullName,
        assigneeName: assignee.fullName,
      })
      .from(complaints)
      .innerJoin(bookings, eq(bookings.id, complaints.bookingId))
      .leftJoin(customer, eq(customer.id, complaints.raisedBy))
      .leftJoin(technician, eq(technician.id, complaints.mechanicId))
      .leftJoin(assignee, eq(assignee.id, complaints.assigneeId))
      .where(condition)
      .orderBy(desc(complaints.createdAt), desc(complaints.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(complaints).where(condition),
  ]);
  return { items, total: Number(total?.n ?? 0), page, pageSize };
}

export type AdminComplaintRow = Awaited<ReturnType<typeof listComplaintsForAdmin>>["items"][number];

/** One complaint for staff: what was written, the people, and the whole timeline (oldest first). */
export async function getComplaintForAdmin(actor: Actor, complaintId: string) {
  requireManage(actor);
  const db = requireDb();
  const [row] = await db
    .select({
      complaint: complaints,
      bookingCode: bookings.code,
      service: { nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi },
      customerName: customer.fullName,
      technicianName: technician.fullName,
      assigneeName: assignee.fullName,
      resolverName: resolver.fullName,
    })
    .from(complaints)
    .innerJoin(bookings, eq(bookings.id, complaints.bookingId))
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .leftJoin(customer, eq(customer.id, complaints.raisedBy))
    .leftJoin(technician, eq(technician.id, complaints.mechanicId))
    .leftJoin(assignee, eq(assignee.id, complaints.assigneeId))
    .leftJoin(resolver, eq(resolver.id, complaints.resolvedBy))
    .where(eq(complaints.id, complaintId))
    .limit(1);
  if (!row || !hasPermission(actor, "complaint.manage", row.complaint.city)) throw new AppError("NOT_FOUND");
  const events = await db
    .select({ id: complaintEvents.id, event: complaintEvents.event, fromStatus: complaintEvents.fromStatus, toStatus: complaintEvents.toStatus, note: complaintEvents.note, createdAt: complaintEvents.createdAt, authorName: author.fullName, actorId: complaintEvents.actorId })
    .from(complaintEvents)
    .leftJoin(author, eq(author.id, complaintEvents.actorId))
    .where(eq(complaintEvents.complaintId, complaintId))
    .orderBy(asc(complaintEvents.id));
  const { complaint, ...rest } = row;
  return { ...complaint, ...rest, events };
}

export type AdminComplaint = Awaited<ReturnType<typeof getComplaintForAdmin>>;

/** Open complaints in the staff member's cities (the nav badge and the dashboard); 0 without the permission. */
export async function countOpenComplaints(actor: Actor): Promise<number> {
  if (!hasPermission(actor, "complaint.manage")) return 0;
  const [row] = await requireDb()
    .select({ n: count() })
    .from(complaints)
    .where(and(eq(complaints.status, "open"), inStaffCities(actor)));
  return Number(row?.n ?? 0);
}

/** How many complaints a customer raised or a technician got (their admin pages); null without the permission. */
export async function countComplaintsFor(actor: Actor, who: { customerId: string } | { mechanicId: string }): Promise<number | null> {
  if (!hasPermission(actor, "complaint.manage")) return null;
  const person = "customerId" in who ? eq(complaints.raisedBy, who.customerId) : eq(complaints.mechanicId, who.mechanicId);
  const [row] = await requireDb()
    .select({ n: count() })
    .from(complaints)
    .where(and(person, inStaffCities(actor)));
  return Number(row?.n ?? 0);
}

/** The booking's complaint for the admin booking page; null when none or without the permission. */
export async function complaintForBooking(actor: Actor, bookingId: string): Promise<{ id: string; status: ComplaintStatus } | null> {
  if (!hasPermission(actor, "complaint.manage")) return null;
  const [row] = await requireDb().select({ id: complaints.id, status: complaints.status, city: complaints.city }).from(complaints).where(eq(complaints.bookingId, bookingId)).limit(1);
  return row && hasPermission(actor, "complaint.manage", row.city) ? { id: row.id, status: row.status } : null;
}
