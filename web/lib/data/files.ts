import "server-only";
import { and, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingPhotos, bookings, files, type StoredFile } from "@/lib/db/schema";
import type { FileKind } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import { isAdmin, type Actor } from "@/lib/auth/actor";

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

/** Owner or staff (all private kinds). */
export function canRead(actor: Actor | null, file: Pick<StoredFile, "kind" | "ownerId">): boolean {
  if (isPublicKind(file.kind)) return true;
  if (!actor) return false;
  return file.ownerId === actor.userId || isAdmin(actor);
}

/** canRead, plus booking photos for both booking parties (customer and assigned mechanic). */
export async function canReadFile(actor: Actor | null, file: Pick<StoredFile, "id" | "kind" | "ownerId">): Promise<boolean> {
  if (canRead(actor, file)) return true;
  if (!actor || file.kind !== "booking_photo") return false;
  const [row] = await requireDb()
    .select({ customerId: bookings.customerId, mechanicId: bookings.mechanicId })
    .from(bookingPhotos)
    .innerJoin(bookings, eq(bookings.id, bookingPhotos.bookingId))
    .where(and(eq(bookingPhotos.fileId, file.id)))
    .limit(1);
  return Boolean(row && (row.customerId === actor.userId || row.mechanicId === actor.userId));
}
