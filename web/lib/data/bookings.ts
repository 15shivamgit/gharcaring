import "server-only";
import { and, asc, desc, eq, inArray, isNull, lt, notInArray, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import {
  bookingEvents,
  bookingOtps,
  bookingPhotos,
  bookings,
  profiles,
  serviceCategories,
  type BookingEvent,
} from "@/lib/db/schema";
import type { BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import { isAdmin, type Actor } from "@/lib/auth/actor";
import { FINAL_STATUSES } from "@/lib/bookings/state";
import { getMechanicPublic } from "./mechanics";

/*
 * Booking reads (03-data-model §3a). Writes never happen here — only lib/services.
 *
 *   customer  → own bookings; may see the start OTP of their own booking
 *   mechanic  → bookings assigned to them; NEVER the OTP (they verify through verifyStartOtp)
 *   staff     → all bookings (city scope arrives with staff roles, ADR-021); not the OTP either
 *
 * Every function selects its columns explicitly, so a new column can't leak by accident.
 * A booking the caller may not see answers NOT_FOUND, so ids can't be probed.
 */

/** Events only staff see (dispatch details, notes, failed OTP tries…). */
export const INTERNAL_EVENTS: readonly string[] = [
  "note",
  "offer_sent",
  "offer_rejected",
  "offer_expired",
  "otp_failed",
  "flagged",
  "dispatch_exhausted",
];

/** OTP is shown to the customer until it is used, while the job hasn't started. */
const OTP_VISIBLE: readonly BookingStatus[] = ["pending", "assigned", "on_the_way", "arrived"];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const listColumns = {
  id: bookings.id,
  code: bookings.code,
  status: bookings.status,
  scheduledDate: bookings.scheduledDate,
  timeSlot: bookings.timeSlot,
  inspectionFeePaise: bookings.inspectionFeePaise,
  totalDuePaise: bookings.totalDuePaise,
  createdAt: bookings.createdAt,
  category: {
    id: serviceCategories.id,
    slug: serviceCategories.slug,
    nameEn: serviceCategories.nameEn,
    nameHi: serviceCategories.nameHi,
    icon: serviceCategories.icon,
  },
};

/** Fields both booking parties may see (no flags, no dispatch counters, no OTP). */
const partyColumns = {
  ...listColumns,
  mechanicId: bookings.mechanicId,
  addressSnapshot: bookings.addressSnapshot,
  issueTags: bookings.issueTags,
  issueNote: bookings.issueNote,
  approvedEstimatePaise: bookings.approvedEstimatePaise,
  paymentStatus: bookings.paymentStatus,
  cancelledBy: bookings.cancelledBy,
  cancelReason: bookings.cancelReason,
  cancellationFeePaise: bookings.cancellationFeePaise,
  isWarrantyRevisit: bookings.isWarrantyRevisit,
  assignedAt: bookings.assignedAt,
  journeyStartedAt: bookings.journeyStartedAt,
  arrivedAt: bookings.arrivedAt,
  startedAt: bookings.startedAt,
  completedAt: bookings.completedAt,
  cancelledAt: bookings.cancelledAt,
  updatedAt: bookings.updatedAt,
};

export type PublicBookingEvent = Pick<BookingEvent, "id" | "event" | "fromStatus" | "toStatus" | "actorType" | "createdAt"> & {
  /** Only for `rescheduled`: the new date + slot. Other payloads stay internal. */
  rescheduledTo?: { date: string; slot: TimeSlot };
};
export type BookingPhotoRef = { id: string; fileId: string; kind: "problem" | "before" | "after"; createdAt: Date };

async function eventsFor(bookingId: string, includeInternal: boolean) {
  const rows = await requireDb()
    .select()
    .from(bookingEvents)
    .where(eq(bookingEvents.bookingId, bookingId))
    .orderBy(asc(bookingEvents.id));
  if (includeInternal) return rows;
  return rows
    .filter((e) => !INTERNAL_EVENTS.includes(e.event))
    .map(({ id, event, fromStatus, toStatus, actorType, createdAt, payload }) => {
      const publicEvent: PublicBookingEvent = { id, event, fromStatus, toStatus, actorType, createdAt };
      const to = event === "rescheduled" ? (payload as { to?: { date?: unknown; slot?: unknown } } | null)?.to : undefined;
      if (to && typeof to.date === "string" && typeof to.slot === "string") {
        publicEvent.rescheduledTo = { date: to.date, slot: to.slot as TimeSlot };
      }
      return publicEvent;
    });
}

async function photosFor(bookingId: string): Promise<BookingPhotoRef[]> {
  return requireDb()
    .select({ id: bookingPhotos.id, fileId: bookingPhotos.fileId, kind: bookingPhotos.kind, createdAt: bookingPhotos.createdAt })
    .from(bookingPhotos)
    .where(eq(bookingPhotos.bookingId, bookingId))
    .orderBy(asc(bookingPhotos.createdAt));
}

// ── Customer ──────────────────────────────────────────────────────────────────

export const BOOKINGS_PAGE_SIZE = 20;
export type BookingTab = "active" | "past";

/**
 * The customer's bookings for one tab ("active" = not completed/cancelled), newest first.
 * Cursor pagination on the id: ids are UUID v7, so they sort by creation time. Pass the last
 * page's `nextCursor` to get the next (older) page.
 */
export async function listOwnBookings(
  actor: Actor,
  { tab = "active", cursor, limit = BOOKINGS_PAGE_SIZE }: { tab?: BookingTab; cursor?: string | null; limit?: number } = {},
) {
  const size = Math.min(Math.max(limit, 1), 100);
  const filters: SQL[] = [
    eq(bookings.customerId, actor.userId),
    tab === "past" ? inArray(bookings.status, [...FINAL_STATUSES]) : notInArray(bookings.status, [...FINAL_STATUSES]),
  ];
  if (cursor && UUID.test(cursor)) filters.push(lt(bookings.id, cursor));
  const rows = await requireDb()
    .select(listColumns)
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(and(...filters))
    .orderBy(desc(bookings.id))
    .limit(size + 1);
  const items = rows.slice(0, size);
  return { items, nextCursor: rows.length > size ? items.at(-1)!.id : null };
}

/** The customer's most recent booking that isn't completed/cancelled — the home-screen card. */
export async function getActiveBookingForCustomer(actor: Actor) {
  const [row] = await requireDb()
    .select(listColumns)
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(and(eq(bookings.customerId, actor.userId), notInArray(bookings.status, [...FINAL_STATUSES])))
    .orderBy(desc(bookings.createdAt))
    .limit(1);
  return row ?? null;
}

export type BookingListItem = Awaited<ReturnType<typeof listOwnBookings>>["items"][number];

export async function getBookingForCustomer(actor: Actor, id: string) {
  const [row] = await requireDb()
    .select(partyColumns)
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(and(eq(bookings.id, id), eq(bookings.customerId, actor.userId)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");

  const [otpRow] = OTP_VISIBLE.includes(row.status)
    ? await requireDb()
        .select({ otp: bookingOtps.otp })
        .from(bookingOtps)
        .where(and(eq(bookingOtps.bookingId, id), isNull(bookingOtps.verifiedAt)))
        .limit(1)
    : [];

  const { mechanicId, ...booking } = row;
  return {
    ...booking,
    mechanic: mechanicId ? await getMechanicPublic(mechanicId) : null,
    startOtp: otpRow?.otp ?? null,
    events: (await eventsFor(id, false)) as PublicBookingEvent[],
    photos: await photosFor(id),
  };
}

export type CustomerBookingDetail = Awaited<ReturnType<typeof getBookingForCustomer>>;

// ── Status polling (P2-T08) ───────────────────────────────────────────────────

export type BookingStatusSnapshot = {
  status: BookingStatus;
  /** Changes on every booking update (status, reschedule, assignment) — the client's "something changed" signal. */
  updatedAt: string;
  mechanic: { fullName: string | null } | null;
};

/**
 * The tiny payload the booking pages poll every ~10 s. Booking parties (customer, assigned
 * mechanic) and staff only; anyone else gets NOT_FOUND, same as the detail.
 */
export async function getBookingStatus(actor: Actor, id: string): Promise<BookingStatusSnapshot> {
  const [row] = await requireDb()
    .select({
      status: bookings.status,
      updatedAt: bookings.updatedAt,
      customerId: bookings.customerId,
      mechanicId: bookings.mechanicId,
      mechanicName: profiles.fullName,
    })
    .from(bookings)
    .leftJoin(profiles, eq(profiles.id, bookings.mechanicId))
    .where(eq(bookings.id, id))
    .limit(1);
  const allowed = row && (row.customerId === actor.userId || row.mechanicId === actor.userId || isAdmin(actor));
  if (!row || !allowed) throw new AppError("NOT_FOUND");
  return {
    status: row.status,
    updatedAt: row.updatedAt.toISOString(),
    mechanic: row.mechanicId ? { fullName: row.mechanicName } : null,
  };
}

// ── Mechanic ──────────────────────────────────────────────────────────────────

export async function listAssignedBookings(actor: Actor, { limit = 50 }: { limit?: number } = {}) {
  return requireDb()
    .select(listColumns)
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(eq(bookings.mechanicId, actor.userId))
    .orderBy(desc(bookings.scheduledDate), desc(bookings.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200));
}

/** The assigned mechanic's view: address + job details + the customer's name. Never the OTP. */
export async function getBookingForMechanic(actor: Actor, id: string) {
  const [row] = await requireDb()
    .select({ ...partyColumns, lat: bookings.lat, lng: bookings.lng, customerName: profiles.fullName })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .innerJoin(profiles, eq(profiles.id, bookings.customerId))
    .where(and(eq(bookings.id, id), eq(bookings.mechanicId, actor.userId)))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  const { mechanicId: _assigned, customerName, ...booking } = row;
  return {
    ...booking,
    customer: { fullName: customerName },
    events: (await eventsFor(id, false)) as PublicBookingEvent[],
    photos: await photosFor(id),
  };
}

export type MechanicBookingDetail = Awaited<ReturnType<typeof getBookingForMechanic>>;

// ── Staff ─────────────────────────────────────────────────────────────────────

export async function listBookingsForAdmin(
  actor: Actor,
  { status, city, limit = 50, offset = 0 }: { status?: BookingStatus; city?: string; limit?: number; offset?: number } = {},
) {
  if (!isAdmin(actor)) throw new AppError("FORBIDDEN");
  const filters: SQL[] = [];
  if (status) filters.push(eq(bookings.status, status));
  if (city) filters.push(eq(bookings.city, city));
  return requireDb()
    .select({
      ...listColumns,
      city: bookings.city,
      source: bookings.source,
      customerId: bookings.customerId,
      customerName: profiles.fullName,
      customerPhone: profiles.phone,
      mechanicId: bookings.mechanicId,
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .innerJoin(profiles, eq(profiles.id, bookings.customerId))
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(bookings.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200))
    .offset(Math.max(offset, 0));
}

/** Full booking for the admin console: everything except the start OTP. */
export async function getBookingForAdmin(actor: Actor, id: string) {
  if (!isAdmin(actor)) throw new AppError("FORBIDDEN");
  const [row] = await requireDb()
    .select({
      booking: bookings,
      category: listColumns.category,
      customer: { id: profiles.id, fullName: profiles.fullName, phone: profiles.phone },
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .innerJoin(profiles, eq(profiles.id, bookings.customerId))
    .where(eq(bookings.id, id))
    .limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return {
    ...row.booking,
    category: row.category,
    customer: row.customer,
    mechanic: row.booking.mechanicId ? await getMechanicPublic(row.booking.mechanicId) : null,
    events: await eventsFor(id, true),
    photos: await photosFor(id),
  };
}
