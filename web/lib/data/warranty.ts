import "server-only";
import { and, asc, count, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import { bookings, profiles, serviceCategories } from "@/lib/db/schema";
import type { BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { REVISIT_FLAG, countsAsRevisit, revisitBlock, warrantyEndsAt, type RevisitBlock } from "@/lib/bookings/warranty";
import { getSetting } from "./settings";

/*
 * Warranty re-visit reads (P8-T13, 06 §12). Writes are in lib/services/warranty.ts.
 *
 *   customer → their booking's re-visit state: the original (on a re-visit), its re-visit (on the
 *              original), whether a new one may be asked for and until when
 *   staff    → the re-visit queue in their cities (`booking.view`) and the waiting count (nav badge)
 */

export type RevisitLink = { id: string; code: string; status: BookingStatus; waiting: boolean };

export type RevisitInfo = {
  /** On a re-visit: the original booking. */
  parent: { id: string; code: string } | null;
  /** On an original: its latest re-visit that counts (06 §12). */
  revisit: RevisitLink | null;
  /** This re-visit still waits for staff. */
  waiting: boolean;
  /** Why a new re-visit can't be asked for now; null = it can. */
  block: RevisitBlock | null;
  /** The warranty's last moment (completed + warranty days); null without one. */
  endsAt: Date | null;
};

const waitingSql = sql<number>`JSON_CONTAINS(${bookings.flags}, JSON_QUOTE(${REVISIT_FLAG}))`.mapWith(Number);

/** The customer's view of a booking they own; anyone else's answers NOT_FOUND. */
export async function getRevisitInfo(actor: Actor, bookingId: string, { now = new Date() }: { now?: Date } = {}): Promise<RevisitInfo> {
  const db = requireDb();
  const [booking] = await db
    .select({
      id: bookings.id,
      status: bookings.status,
      completedAt: bookings.completedAt,
      approvedEstimatePaise: bookings.approvedEstimatePaise,
      isWarrantyRevisit: bookings.isWarrantyRevisit,
      parentBookingId: bookings.parentBookingId,
      waiting: waitingSql,
    })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.customerId, actor.userId)))
    .limit(1);
  if (!booking) throw new AppError("NOT_FOUND");

  const [warrantyDays, parentRows, children] = await Promise.all([
    getSetting("warranty_days"),
    booking.parentBookingId ? db.select({ id: bookings.id, code: bookings.code }).from(bookings).where(eq(bookings.id, booking.parentBookingId)).limit(1) : [],
    db
      .select({ id: bookings.id, code: bookings.code, status: bookings.status, cancelledBy: bookings.cancelledBy, mechanicId: bookings.mechanicId, waiting: waitingSql })
      .from(bookings)
      .where(and(eq(bookings.parentBookingId, booking.id), eq(bookings.isWarrantyRevisit, true)))
      .orderBy(desc(bookings.createdAt)),
  ]);
  const counted = children.filter(countsAsRevisit);
  const latest = counted[0];
  return {
    parent: parentRows[0] ?? null,
    revisit: latest ? { id: latest.id, code: latest.code, status: latest.status, waiting: latest.waiting === 1 } : null,
    waiting: booking.isWarrantyRevisit && booking.status === "pending" && booking.waiting === 1,
    block: revisitBlock(booking, { exists: counted.length > 0, warrantyDays, now }),
    endsAt: booking.isWarrantyRevisit ? null : warrantyEndsAt(booking, warrantyDays),
  };
}

// ── Staff ────────────────────────────────────────────────────────────────────

export const REVISIT_TABS = ["waiting", "approved", "rejected"] as const;
export type RevisitTab = (typeof REVISIT_TABS)[number];

export function revisitTabOf(value: unknown): RevisitTab {
  return (REVISIT_TABS as readonly unknown[]).includes(value) ? (value as RevisitTab) : "waiting";
}

function inStaffCities(actor: Actor): SQL | undefined {
  const scope = cityScope(actor);
  return scope ? inArray(bookings.city, scope) : undefined;
}

const parent = alias(bookings, "parent_booking");
const customer = alias(profiles, "revisit_customer");
const originalTech = alias(profiles, "original_technician");

/**
 * Waiting: still flagged (oldest first) · Approved: unflagged and not rejected · Rejected:
 * cancelled by staff while waiting (event `revisit_rejected`, so `cancelled_by` admin + the flag gone).
 */
function tabWhere(tab: RevisitTab): SQL | undefined {
  const flagged = sql`JSON_CONTAINS(${bookings.flags}, JSON_QUOTE(${REVISIT_FLAG}))`;
  const rejected = sql`EXISTS (SELECT 1 FROM booking_events e WHERE e.booking_id = ${bookings.id} AND e.event = 'revisit_rejected')`;
  if (tab === "waiting") return and(eq(bookings.status, "pending"), flagged);
  if (tab === "rejected") return rejected;
  return and(sql`NOT ${flagged}`, sql`NOT ${rejected}`);
}

const PAGE = 100;

export type AdminRevisitRow = {
  id: string;
  code: string;
  status: BookingStatus;
  createdAt: Date;
  scheduledDate: string;
  timeSlot: TimeSlot;
  issueNote: string | null;
  city: string | null;
  service: { nameEn: string; nameHi: string };
  customerName: string | null;
  parent: { id: string; code: string; technician: string | null };
};

/** The queue for `/admin/revisits` (`booking.view`, the staff member's cities), up to 100 rows. */
export async function listWarrantyRevisits(actor: Actor, tab: RevisitTab): Promise<AdminRevisitRow[]> {
  if (!hasPermission(actor, "booking.view")) throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select({
      id: bookings.id,
      code: bookings.code,
      status: bookings.status,
      createdAt: bookings.createdAt,
      scheduledDate: bookings.scheduledDate,
      timeSlot: bookings.timeSlot,
      issueNote: bookings.issueNote,
      city: bookings.city,
      nameEn: serviceCategories.nameEn,
      nameHi: serviceCategories.nameHi,
      customerName: customer.fullName,
      parentId: parent.id,
      parentCode: parent.code,
      technician: originalTech.fullName,
    })
    .from(bookings)
    .innerJoin(parent, eq(parent.id, bookings.parentBookingId))
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .innerJoin(customer, eq(customer.id, bookings.customerId))
    .leftJoin(originalTech, eq(originalTech.id, parent.mechanicId))
    .where(and(eq(bookings.isWarrantyRevisit, true), tabWhere(tab), inStaffCities(actor)))
    .orderBy(tab === "waiting" ? asc(bookings.createdAt) : desc(bookings.createdAt))
    .limit(PAGE);
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    status: r.status,
    createdAt: r.createdAt,
    scheduledDate: r.scheduledDate,
    timeSlot: r.timeSlot,
    issueNote: r.issueNote,
    city: r.city,
    service: { nameEn: r.nameEn, nameHi: r.nameHi },
    customerName: r.customerName,
    parent: { id: r.parentId, code: r.parentCode, technician: r.technician },
  }));
}

/** Re-visits waiting for staff in their cities (the nav badge); 0 without `booking.view`. */
export async function countWaitingRevisits(actor: Actor): Promise<number> {
  if (!hasPermission(actor, "booking.view")) return 0;
  const [row] = await requireDb()
    .select({ n: count() })
    .from(bookings)
    .where(and(eq(bookings.isWarrantyRevisit, true), tabWhere("waiting"), inStaffCities(actor)));
  return Number(row?.n ?? 0);
}

/** For the staff booking page: the original (on a re-visit) and the re-visits of this booking. */
export async function revisitLinksForAdmin(actor: Actor, booking: { id: string; parentBookingId: string | null }) {
  if (!hasPermission(actor, "booking.view")) return { parent: null, revisits: [] as { id: string; code: string; status: BookingStatus }[] };
  const db = requireDb();
  const [parentRows, revisits] = await Promise.all([
    booking.parentBookingId
      ? db
          .select({ id: parent.id, code: parent.code, technician: originalTech.fullName })
          .from(parent)
          .leftJoin(originalTech, eq(originalTech.id, parent.mechanicId))
          .where(eq(parent.id, booking.parentBookingId))
          .limit(1)
      : [],
    db
      .select({ id: bookings.id, code: bookings.code, status: bookings.status })
      .from(bookings)
      .where(and(eq(bookings.parentBookingId, booking.id), eq(bookings.isWarrantyRevisit, true)))
      .orderBy(desc(bookings.createdAt)),
  ]);
  return { parent: parentRows[0] ?? null, revisits };
}
