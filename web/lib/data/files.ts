import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingMessages, bookingPhotos, bookings, complaints, files, mechanics, type StoredFile } from "@/lib/db/schema";
import type { FileKind } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission, isStaff } from "@/lib/auth/permissions";
import { technicianMayReadChat } from "@/lib/bookings/chat-rules";

/*
 * Read rules per file kind (03-data-model §6). `GET /api/files/{id}` is the only way to read
 * a stored file; it asks this module first.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Kinds anyone may read (served with long public cache headers). */
const PUBLIC_KINDS: readonly FileKind[] = ["avatar", "cms_media"];

export function isPublicKind(kind: FileKind): boolean {
  return PUBLIC_KINDS.includes(kind);
}

/** File metadata without permission checks (used to decide whether a session is needed). */
export async function findFile(id: string): Promise<StoredFile | null> {
  if (!UUID.test(id)) return null;
  const [row] = await requireDb().select().from(files).where(eq(files.id, id)).limit(1);
  return row ?? null;
}

/**
 * The file if `actor` may read it. Throws NOT_FOUND for unknown ids and FORBIDDEN otherwise.
 */
export async function getFileForRead(actor: Actor | null, id: string): Promise<StoredFile> {
  const row = await findFile(id);
  if (!row) throw new AppError("NOT_FOUND");
  if (await canReadFile(actor, row)) return row;
  throw new AppError(actor ? "FORBIDDEN" : "UNAUTHENTICATED");
}

/** Public kinds, or the owner. Staff need canReadFile (permission + the record's city). */
export function canRead(actor: Actor | null, file: Pick<StoredFile, "kind" | "ownerId">): boolean {
  if (isPublicKind(file.kind)) return true;
  return Boolean(actor && file.ownerId === actor.userId);
}

/**
 * canRead, plus booking photos for both booking parties (customer and assigned mechanic), and for
 * staff (AC-T01): a partner's documents with `partner.view`, booking photos with `booking.view`,
 * complaint photos with `complaint.manage` (P8-T03; never the technician), each only in their cities.
 * Chat photos (P9-T12) have their own rule and no uploader shortcut.
 */
export async function canReadFile(actor: Actor | null, file: Pick<StoredFile, "id" | "kind" | "ownerId">): Promise<boolean> {
  if (file.kind === "chat_photo") return canReadChatPhoto(actor, file.id);
  if (canRead(actor, file)) return true;
  if (!actor) return false;
  if (file.kind === "mechanic_doc") {
    if (!isStaff(actor) || !file.ownerId) return false;
    const [m] = await requireDb().select({ baseCity: mechanics.baseCity }).from(mechanics).where(eq(mechanics.id, file.ownerId)).limit(1);
    return hasPermission(actor, "partner.view", m?.baseCity ?? null);
  }
  if (file.kind === "complaint_photo") {
    if (!isStaff(actor)) return false;
    const [c] = await requireDb()
      .select({ city: complaints.city })
      .from(complaints)
      .where(sql`JSON_CONTAINS(${complaints.photoFileIds}, JSON_QUOTE(${file.id}))`)
      .limit(1);
    return Boolean(c && hasPermission(actor, "complaint.manage", c.city));
  }
  if (file.kind !== "booking_photo") return false;
  const [row] = await requireDb()
    .select({ customerId: bookings.customerId, mechanicId: bookings.mechanicId, city: bookings.city })
    .from(bookingPhotos)
    .innerJoin(bookings, eq(bookings.id, bookingPhotos.bookingId))
    .where(and(eq(bookingPhotos.fileId, file.id)))
    .limit(1);
  return Boolean(row && (row.customerId === actor.userId || row.mechanicId === actor.userId || hasPermission(actor, "booking.view", row.city)));
}

/**
 * A chat photo (P9-T12, 06 §19.4): the booking's customer; the technician the message was sent with,
 * while they may read the chat (its current technician, until 7 days after the job); staff with
 * `booking.view` in the booking's city. Not "the uploader": a previous technician can't open even
 * their own, and a photo staff hid (P9-T13, 06 §19.5) is served to staff only.
 */
async function canReadChatPhoto(actor: Actor | null, fileId: string): Promise<boolean> {
  if (!actor) return false;
  const [row] = await requireDb()
    .select({
      customerId: bookings.customerId,
      mechanicId: bookings.mechanicId,
      status: bookings.status,
      completedAt: bookings.completedAt,
      cancelledAt: bookings.cancelledAt,
      city: bookings.city,
      sentWith: bookingMessages.mechanicId,
      hiddenAt: bookingMessages.hiddenAt,
    })
    .from(bookingMessages)
    .innerJoin(bookings, eq(bookings.id, bookingMessages.bookingId))
    .where(eq(bookingMessages.photoFileId, fileId))
    .limit(1);
  if (!row) return false;
  if (!row.hiddenAt) {
    if (row.customerId === actor.userId) return true;
    if (row.sentWith === actor.userId && technicianMayReadChat(row, actor.userId)) return true;
  }
  return isStaff(actor) && hasPermission(actor, "booking.view", row.city);
}
