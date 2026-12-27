import "server-only";
import { and, eq, ne, notInArray } from "drizzle-orm";
import type { z } from "zod";
import { requireDb, type Tx } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookings, mechanicSkills, mechanics, profiles } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { FINAL_STATUSES } from "@/lib/bookings/state";
import { awaitingReview } from "@/lib/bookings/warranty";
import { blockedSides } from "@/lib/data/chat-blocks";
import { adminAssignInput, adminUnassignInput, bookingNoteInput, type AdminAssignInput } from "@/lib/validation/booking";
import { writeAudit } from "./audit";
import { dispatchAfterCommit, isOffSchedule, withdrawOpenOffer } from "./dispatch";
import { notifyBookingEvent } from "./notify";

/*
 * Staff booking actions (P2-T10; 06-module-booking §2, 03-data-model §4). Each is one
 * transaction: lock booking → (mechanic) → check → write → booking event + admin audit row.
 *
 *   adminAssign     pending → assigned, or swap the mechanic while assigned ("reassigned").
 *                   Mechanic must be approved; skill, "free in that slot" and "works that slot" (P9-T03) are checked too,
 *                   and an override reason lets staff skip those three.
 *   adminUnassign   assigned → pending (the booking goes back to "finding a technician").
 *   addBookingNote  internal `note` event (customers never see it).
 *
 * Assigning withdraws an open dispatch offer; unassigning starts dispatch again (P4-T07, 06 §4).
 * Customer and technicians are notified per 06 §13.
 */

const ASSIGNABLE: readonly BookingStatus[] = ["pending", "assigned"];

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  return parsed.data;
}

/** Assign, unassign and notes are the dispatch desk's (`booking.assign`, AC-T01). */
function requireStaff(actor: Actor) {
  if (!hasPermission(actor, "booking.assign")) throw new AppError("FORBIDDEN");
}

/** Another city's booking answers like a missing one (09 §2). */
async function lockBooking(tx: Tx, actor: Actor, id: string) {
  const [row] = await tx.select().from(bookings).where(eq(bookings.id, id)).for("update");
  if (!row || !hasPermission(actor, "booking.assign", row.city)) throw new AppError("NOT_FOUND");
  return row;
}

export type AssignResult = { id: string; status: "assigned"; mechanicId: string; changed: boolean };

export async function adminAssign(actor: Actor, bookingId: string, input: AdminAssignInput): Promise<AssignResult> {
  requireStaff(actor);
  const { mechanicId, overrideReason } = parse(adminAssignInput, input);

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const booking = await lockBooking(tx, actor, bookingId);
      if (FINAL_STATUSES.includes(booking.status)) throw new AppError("INVALID_TRANSITION");
      if (!ASSIGNABLE.includes(booking.status)) throw new AppError("NOT_ALLOWED");
      // A warranty re-visit is approved or rejected first (P8-T13, 06 §12).
      if (awaitingReview(booking)) throw new AppError("REVISIT_NOT_APPROVED");
      if (booking.mechanicId === mechanicId) return { id: bookingId, status: "assigned" as const, mechanicId, changed: false };

      const [mechanic] = await tx
        .select({ id: mechanics.id, status: mechanics.status, baseCity: mechanics.baseCity, deletedAt: profiles.deletedAt })
        .from(mechanics)
        .innerJoin(profiles, eq(profiles.id, mechanics.id))
        .where(eq(mechanics.id, mechanicId))
        .for("update");
      // Only technicians in the staff member's cities, as in the picker (AC-T01).
      if (!mechanic || !hasPermission(actor, "booking.assign", mechanic.baseCity)) throw new AppError("NOT_FOUND");
      // A partner who deleted their account (P8-T02) is out like one who isn't approved.
      if (mechanic.status !== "approved" || mechanic.deletedAt) throw new AppError("MECHANIC_NOT_APPROVED");

      if (!overrideReason) {
        const [skill] = await tx
          .select({ id: mechanicSkills.mechanicId })
          .from(mechanicSkills)
          .where(and(eq(mechanicSkills.mechanicId, mechanicId), eq(mechanicSkills.categoryId, booking.categoryId)))
          .limit(1);
        if (!skill) throw new AppError("MECHANIC_NO_SKILL");

        const [clash] = await tx
          .select({ id: bookings.id })
          .from(bookings)
          .where(
            and(
              eq(bookings.mechanicId, mechanicId),
              eq(bookings.scheduledDate, booking.scheduledDate),
              eq(bookings.timeSlot, booking.timeSlot),
              notInArray(bookings.status, [...FINAL_STATUSES]),
              ne(bookings.id, bookingId),
            ),
          )
          .limit(1);
        if (clash) throw new AppError("MECHANIC_BUSY");
        if (await isOffSchedule(tx, mechanicId, booking)) throw new AppError("MECHANIC_OFF_SCHEDULE");
        // One of the two blocked the other in the chat (P9-T14, 06 §19.6).
        if ((await blockedSides(tx, { customerId: booking.customerId, mechanicId })).size > 0) throw new AppError("PAIR_BLOCKED");
      }

      const reassign = booking.status === "assigned";
      await withdrawOpenOffer(tx, bookingId, "assigned", { type: "admin", id: actor.userId });
      await tx.update(bookings).set({ status: "assigned", mechanicId, assignedAt: new Date(), dispatchRetryAt: null }).where(eq(bookings.id, bookingId));
      const payload = { mechanicId, previousMechanicId: booking.mechanicId, overrideReason };
      await tx.insert(bookingEvents).values({
        bookingId,
        actorType: "admin",
        actorId: actor.userId,
        fromStatus: booking.status,
        toStatus: "assigned",
        event: reassign ? "reassigned" : "assigned",
        payload,
      });
      await notifyBookingEvent(tx, { bookingId, event: reassign ? "reassigned" : "assigned", actor: "admin", payload });
      await writeAudit(tx, actor, { action: reassign ? "booking.reassign" : "booking.assign", targetTable: "bookings", targetId: bookingId, payload });
      return { id: bookingId, status: "assigned" as const, mechanicId, changed: true };
    }),
  );
}

export async function adminUnassign(actor: Actor, bookingId: string, reason?: string | null): Promise<{ id: string; status: "pending" }> {
  requireStaff(actor);
  const { reason: why } = parse(adminUnassignInput, { reason });

  const result = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const booking = await lockBooking(tx, actor, bookingId);
      if (FINAL_STATUSES.includes(booking.status)) throw new AppError("INVALID_TRANSITION");
      if (booking.status !== "assigned") throw new AppError("NOT_ALLOWED");

      // Back to "finding a technician": auto-dispatch tries again, skipping those already offered.
      await tx
        .update(bookings)
        .set({ status: "pending", mechanicId: null, assignedAt: null, dispatchRetryAt: booking.lat !== null ? new Date() : null })
        .where(eq(bookings.id, bookingId));
      const payload = { previousMechanicId: booking.mechanicId, reason: why };
      await tx.insert(bookingEvents).values({
        bookingId,
        actorType: "admin",
        actorId: actor.userId,
        fromStatus: "assigned",
        toStatus: "pending",
        event: "unassigned",
        payload,
      });
      await notifyBookingEvent(tx, { bookingId, event: "unassigned", actor: "admin", payload });
      await writeAudit(tx, actor, { action: "booking.unassign", targetTable: "bookings", targetId: bookingId, payload });
      return { id: bookingId, status: "pending" as const };
    }),
  );
  await dispatchAfterCommit(bookingId);
  return result;
}

export async function addBookingNote(actor: Actor, bookingId: string, text: unknown): Promise<void> {
  requireStaff(actor);
  const note = parse(bookingNoteInput, { text });
  await requireDb().transaction(async (tx) => {
    await lockBooking(tx, actor, bookingId);
    await tx.insert(bookingEvents).values({ bookingId, actorType: "admin", actorId: actor.userId, event: "note", payload: { text: note.text } });
    await writeAudit(tx, actor, { action: "booking.note", targetTable: "bookings", targetId: bookingId, payload: { length: note.text.length } });
  });
}
