import "server-only";
import { eq } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookings, complaintEvents, complaints, files } from "@/lib/db/schema";
import type { ComplaintStatus } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { BOOKING_PHOTO_MAX_BYTES, BOOKING_PHOTO_MIMES } from "@/lib/files/limits";
import { detectImageMime, EXTENSION, type ImageMime } from "@/lib/files/sniff";
import { removeStoredFile, saveFile } from "@/lib/files/storage";
import {
  COMPLAINT_MOVES,
  MAX_COMPLAINT_PHOTOS,
  canMove,
  complaintBlock,
  complaintInput,
  resolutionInput,
  staffNoteInput,
  type ComplaintMove,
} from "@/lib/complaints/rules";
import type { NotificationType } from "@/lib/notifications/catalog";
import { writeAudit } from "./audit";
import { queueNotifications } from "./notify";

/*
 * Complaints (P8-T03, 06 §15): the customer raises one per completed booking within 7 days; staff
 * with `complaint.manage` in the booking's city start, note, resolve and reopen it. Every change
 * locks the complaint, writes a `complaint_events` row and (staff) an audit row; the customer is
 * notified when it is received, worked on and resolved.
 */

type Clock = { now?: Date };

/** The customer's complaint on their completed booking, with up to 3 photos (already compressed). */
export async function raiseComplaint(actor: Actor, bookingId: string, input: unknown, photos: Uint8Array[] = [], { now = new Date() }: Clock = {}): Promise<{ id: string }> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const parsed = complaintInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.path.join(".") ?? "input");
  if (photos.length > MAX_COMPLAINT_PHOTOS) throw new AppError("LIMIT_REACHED");
  const checked: { bytes: Uint8Array; mime: ImageMime }[] = photos.map((bytes) => {
    if (bytes.byteLength === 0) throw new AppError("VALIDATION", "photo");
    if (bytes.byteLength > BOOKING_PHOTO_MAX_BYTES) throw new AppError("FILE_TOO_LARGE");
    const mime = detectImageMime(bytes);
    if (!mime || !BOOKING_PHOTO_MIMES.includes(mime)) throw new AppError("FILE_TYPE_NOT_ALLOWED");
    return { bytes, mime };
  });

  // Ownership and the window first, so nothing is written to disk for a booking that can't take it.
  const [owned] = await requireDb()
    .select({ customerId: bookings.customerId })
    .from(bookings)
    .where(eq(bookings.id, bookingId))
    .limit(1);
  if (!owned || owned.customerId !== actor.userId) throw new AppError("NOT_FOUND");

  const id = uuidv7();
  const written = checked.map(({ bytes, mime }) => {
    const fileId = uuidv7();
    // Built only from server values — never from the upload.
    return { id: fileId, bytes, mime, path: `complaint-photos/${id}/${fileId}.${EXTENSION[mime]}` };
  });
  try {
    for (const w of written) await saveFile(w.path, w.bytes);
    await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const [booking] = await tx
          .select({ status: bookings.status, completedAt: bookings.completedAt, mechanicId: bookings.mechanicId, city: bookings.city, code: bookings.code })
          .from(bookings)
          .where(eq(bookings.id, bookingId))
          .for("update");
        const [existing] = await tx.select({ id: complaints.id }).from(complaints).where(eq(complaints.bookingId, bookingId)).limit(1);
        const block = complaintBlock(booking!, { exists: Boolean(existing), now });
        if (block === "not_completed") throw new AppError("NOT_ALLOWED");
        if (block === "exists") throw new AppError("COMPLAINT_EXISTS");
        if (block === "window_closed") throw new AppError("COMPLAINT_WINDOW_CLOSED");

        if (written.length) {
          await tx.insert(files).values(written.map((w) => ({ id: w.id, ownerId: actor.userId, kind: "complaint_photo" as const, path: w.path, mime: w.mime, sizeBytes: w.bytes.byteLength })));
        }
        await tx.insert(complaints).values({
          id,
          bookingId,
          raisedBy: actor.userId,
          mechanicId: booking!.mechanicId,
          city: booking!.city,
          category: parsed.data.category,
          description: parsed.data.description,
          photoFileIds: written.map((w) => w.id),
          createdAt: now,
          updatedAt: now,
        });
        await tx.insert(complaintEvents).values({ complaintId: id, actorId: actor.userId, event: "raised", toStatus: "open", createdAt: now });
        await notifyCustomer(tx, actor.userId, "complaint_received", bookingId, booking!.code, now);
      }),
    );
  } catch (error) {
    await Promise.all(written.map((w) => removeStoredFile(w.path).catch(() => {})));
    throw error;
  }
  return { id };
}

async function notifyCustomer(tx: Tx, userId: string, type: NotificationType, bookingId: string, code: string, now: Date) {
  await queueNotifications(tx, [{ userId, type, bookingId, params: { code } }], now);
}

/** The complaint row locked for this transaction, after checking `complaint.manage` in its city. */
async function lockForStaff(tx: Tx, actor: Actor, complaintId: string) {
  if (!hasPermission(actor, "complaint.manage")) throw new AppError("FORBIDDEN");
  const [row] = await tx
    .select({ status: complaints.status, city: complaints.city, assigneeId: complaints.assigneeId, raisedBy: complaints.raisedBy, bookingId: complaints.bookingId, code: bookings.code })
    .from(complaints)
    .innerJoin(bookings, eq(bookings.id, complaints.bookingId))
    .where(eq(complaints.id, complaintId))
    .for("update");
  if (!row || !hasPermission(actor, "complaint.manage", row.city)) throw new AppError("NOT_FOUND");
  return row;
}

const NOTICE: Record<ComplaintMove, NotificationType> = {
  start: "complaint_in_progress",
  resolve: "complaint_resolved",
  reopen: "complaint_in_progress",
};

/**
 * Staff move a complaint: `start` (open → in progress; they become the assignee if there is none),
 * `resolve` (with the note for the customer) or `reopen` (resolved → in progress, with a reason).
 */
export async function moveComplaint(actor: Actor, complaintId: string, move: ComplaintMove, note: unknown = "", { now = new Date() }: Clock = {}): Promise<void> {
  if (!Object.hasOwn(COMPLAINT_MOVES, move)) throw new AppError("VALIDATION", "move");
  let text: string | null = null;
  if (move !== "start") {
    const parsed = (move === "resolve" ? resolutionInput : staffNoteInput).safeParse(note);
    if (!parsed.success) throw new AppError("VALIDATION", "note");
    text = parsed.data;
  }
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const row = await lockForStaff(tx, actor, complaintId);
      if (!canMove(row.status, move)) throw new AppError("INVALID_TRANSITION");
      const { to, event } = COMPLAINT_MOVES[move];
      const from: ComplaintStatus = row.status;
      await tx
        .update(complaints)
        .set({
          status: to,
          updatedAt: now,
          ...(move === "start" && !row.assigneeId ? { assigneeId: actor.userId } : {}),
          ...(move === "resolve" ? { resolutionNote: text, resolvedBy: actor.userId, resolvedAt: now } : {}),
          ...(move === "reopen" ? { resolutionNote: null, resolvedBy: null, resolvedAt: null } : {}),
        })
        .where(eq(complaints.id, complaintId));
      await tx.insert(complaintEvents).values({ complaintId, actorId: actor.userId, event, fromStatus: from, toStatus: to, note: text, createdAt: now });
      await writeAudit(tx, actor, { action: `complaint.${move}`, targetTable: "complaints", targetId: complaintId, payload: { from, to, ...(text ? { noteLength: text.length } : {}) } });
      await notifyCustomer(tx, row.raisedBy, NOTICE[move], row.bookingId, row.code, now);
    }),
  );
}

/** An internal note on the timeline (never shown to the customer). */
export async function addComplaintNote(actor: Actor, complaintId: string, note: unknown, { now = new Date() }: Clock = {}): Promise<void> {
  const parsed = staffNoteInput.safeParse(note);
  if (!parsed.success) throw new AppError("VALIDATION", "note");
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockForStaff(tx, actor, complaintId);
      await tx.insert(complaintEvents).values({ complaintId, actorId: actor.userId, event: "note", note: parsed.data, createdAt: now });
      await tx.update(complaints).set({ updatedAt: now }).where(eq(complaints.id, complaintId));
      await writeAudit(tx, actor, { action: "complaint.note", targetTable: "complaints", targetId: complaintId, payload: { noteLength: parsed.data.length } });
    }),
  );
}
