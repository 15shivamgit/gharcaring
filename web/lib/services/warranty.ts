import "server-only";
import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookingOtps, bookings } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission, isStaff } from "@/lib/auth/permissions";
import { getAllSettings } from "@/lib/data/settings";
import { slotProblem } from "@/lib/bookings/slots";
import { REVISIT_FLAG, awaitingReview, countsAsRevisit, revisitBlock, type RevisitBlock } from "@/lib/bookings/warranty";
import { revisitRequestInput, revisitReviewInput, type RevisitRequestInput } from "@/lib/validation/warranty";
import { writeAudit } from "./audit";
import { nextBookingCode } from "./booking-code";
import { lockBookingCustomer, newOtp, type CreatedBooking } from "./bookings";
import { dispatchAfterCommit } from "./dispatch";
import { notifyBookingEvent } from "./notify";

/*
 * Free warranty re-visits (P8-T13, FR-C-25 / FR-D-16, 06 §12). The customer's request is the
 * booking: `pending`, fee 0, flag `warranty_review` and no dispatch until staff approve it.
 *
 * Errors: VALIDATION, NOT_FOUND (not yours / another city's), FORBIDDEN (wrong role),
 * BOOKINGS_PAUSED, CUSTOMER_BLOCKED, SLOT_UNAVAILABLE, REVISIT_NOT_ALLOWED (off, not a repair, a
 * re-visit itself), REVISIT_WINDOW_CLOSED, REVISIT_EXISTS, INVALID_TRANSITION (already decided).
 */

type Clock = { now?: Date };

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  return parsed.data;
}

const BLOCK_ERROR: Record<RevisitBlock, "REVISIT_NOT_ALLOWED" | "REVISIT_WINDOW_CLOSED" | "REVISIT_EXISTS"> = {
  off: "REVISIT_NOT_ALLOWED",
  not_repaired: "REVISIT_NOT_ALLOWED",
  is_revisit: "REVISIT_NOT_ALLOWED",
  window_closed: "REVISIT_WINDOW_CLOSED",
  exists: "REVISIT_EXISTS",
};

export async function requestWarrantyRevisit(
  actor: Actor,
  parentId: string,
  input: RevisitRequestInput,
  { now = new Date() }: Clock = {},
): Promise<CreatedBooking> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const data = parse(revisitRequestInput, input);
  const settings = await getAllSettings();
  if (settings.maintenance_mode) throw new AppError("BOOKINGS_PAUSED");

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockBookingCustomer(tx, actor.userId);
      // The original is locked, so two taps can't make two re-visits.
      const [parent] = await tx.select().from(bookings).where(eq(bookings.id, parentId)).for("update");
      if (!parent || parent.customerId !== actor.userId) throw new AppError("NOT_FOUND");
      const earlier = await tx
        .select({ status: bookings.status, cancelledBy: bookings.cancelledBy, mechanicId: bookings.mechanicId })
        .from(bookings)
        .where(and(eq(bookings.parentBookingId, parent.id), eq(bookings.isWarrantyRevisit, true)));
      const block = revisitBlock(parent, { exists: earlier.some(countsAsRevisit), warrantyDays: settings.warranty_days, now });
      if (block) throw new AppError(BLOCK_ERROR[block], block);
      const problem = slotProblem(data.scheduledDate, data.timeSlot, { now, enabled: settings.slots_enabled });
      if (problem) throw new AppError("SLOT_UNAVAILABLE", problem);

      // The original's service, address and pin: the warranty is for that repair at that home.
      const id = uuidv7();
      const code = await nextBookingCode(tx, now);
      const pinned = parent.lat !== null && parent.lng !== null;
      await tx.insert(bookings).values({
        id,
        code,
        customerId: actor.userId,
        categoryId: parent.categoryId,
        status: "pending",
        addressSnapshot: parent.addressSnapshot,
        lat: parent.lat,
        lng: parent.lng,
        dispatchRetryAt: null, // waits for staff (06 §12)
        scheduledDate: data.scheduledDate,
        timeSlot: data.timeSlot,
        issueTags: [],
        issueNote: data.issueNote,
        inspectionFeePaise: 0,
        totalDuePaise: 0,
        source: "app",
        createdBy: actor.userId,
        parentBookingId: parent.id,
        isWarrantyRevisit: true,
        flags: pinned ? [REVISIT_FLAG] : [REVISIT_FLAG, "location_unconfirmed"],
        createdAt: now,
      });
      await tx.insert(bookingOtps).values({ bookingId: id, otp: newOtp() });
      const by = { actorType: "customer" as const, actorId: actor.userId, event: "revisit_requested" };
      await tx.insert(bookingEvents).values([
        { ...by, bookingId: id, toStatus: "pending", payload: { code, parentId: parent.id, parentCode: parent.code } },
        { ...by, bookingId: parent.id, payload: { revisitId: id, revisitCode: code } },
      ]);
      await notifyBookingEvent(tx, { bookingId: id, event: "revisit_requested", actor: "customer", now });
      return { id, code, duplicate: false };
    }),
  );
}

export type ReviewedRevisit = { id: string; status: "pending" | "cancelled" };

export async function reviewWarrantyRevisit(
  actor: Actor,
  bookingId: string,
  approve: unknown,
  reason?: unknown,
  { now = new Date() }: Clock = {},
): Promise<ReviewedRevisit> {
  if (!isStaff(actor) || !hasPermission(actor, "booking.assign")) throw new AppError("FORBIDDEN");
  const data = parse(revisitReviewInput, { approve, reason });

  const reviewed = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking || !hasPermission(actor, "booking.assign", booking.city)) throw new AppError("NOT_FOUND");
      if (!booking.isWarrantyRevisit || booking.status !== "pending" || !awaitingReview(booking)) throw new AppError("INVALID_TRANSITION");
      const flags = booking.flags.filter((f) => f !== REVISIT_FLAG);
      const staff = { actorType: "admin" as const, actorId: actor.userId, bookingId };

      if (data.approve) {
        const pinned = booking.lat !== null && booking.lng !== null;
        await tx
          .update(bookings)
          .set({ flags, dispatchRetryAt: pinned ? now : null })
          .where(eq(bookings.id, bookingId));
        await tx.insert(bookingEvents).values({ ...staff, event: "revisit_approved", payload: {} });
        await notifyBookingEvent(tx, { bookingId, event: "revisit_approved", actor: "admin", now });
        await writeAudit(tx, actor, { action: "booking.revisit_approve", targetTable: "bookings", targetId: bookingId, payload: { parentId: booking.parentBookingId } });
        return { id: bookingId, status: "pending" as const };
      }

      await tx
        .update(bookings)
        .set({ flags, status: "cancelled", cancelledBy: "admin", cancelReason: data.reason, cancelledAt: now })
        .where(eq(bookings.id, bookingId));
      await tx.insert(bookingEvents).values({ ...staff, fromStatus: "pending", toStatus: "cancelled", event: "revisit_rejected", payload: { reason: data.reason } });
      await notifyBookingEvent(tx, { bookingId, event: "revisit_rejected", actor: "admin", extra: { reason: data.reason }, now });
      await writeAudit(tx, actor, {
        action: "booking.revisit_reject",
        targetTable: "bookings",
        targetId: bookingId,
        payload: { parentId: booking.parentBookingId, reason: data.reason },
      });
      return { id: bookingId, status: "cancelled" as const };
    }),
  );
  if (reviewed.status === "pending") await dispatchAfterCommit(bookingId, now); // original technician first (06 §12)
  return reviewed;
}
