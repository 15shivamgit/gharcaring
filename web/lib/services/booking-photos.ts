import "server-only";
import { and, count, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingEvents, bookingPhotos, bookings, files } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import { BOOKING_PHOTO_MAX_BYTES, BOOKING_PHOTO_MIMES, MAX_BOOKING_PHOTOS } from "@/lib/files/limits";
import { detectImageMime, EXTENSION, type ImageMime } from "@/lib/files/sniff";
import { removeStoredFile, saveFile } from "@/lib/files/storage";
import type { Actor } from "@/lib/auth/actor";

/**
 * addProblemPhotos(actor, bookingId, photos) — the customer's problem photos for their own
 * booking (FR-C-07, P2-T06), right after createBooking. Max 3 per booking, WebP/JPEG ≤ 400 KB
 * each (compressed in the browser; checked again here by magic bytes).
 *
 * Files are written first, then the rows go in one transaction with the booking locked; if the
 * transaction fails the written files are removed again.
 */
export async function addProblemPhotos(actor: Actor, bookingId: string, photos: Uint8Array[]): Promise<number> {
  if (photos.length === 0) return 0;
  if (photos.length > MAX_BOOKING_PHOTOS) throw new AppError("LIMIT_REACHED");

  const checked: { bytes: Uint8Array; mime: ImageMime }[] = photos.map((bytes) => {
    if (bytes.byteLength === 0) throw new AppError("VALIDATION", "Empty file");
    if (bytes.byteLength > BOOKING_PHOTO_MAX_BYTES) throw new AppError("FILE_TOO_LARGE");
    const mime = detectImageMime(bytes);
    if (!mime || !BOOKING_PHOTO_MIMES.includes(mime)) throw new AppError("FILE_TYPE_NOT_ALLOWED");
    return { bytes, mime };
  });

  // Ownership first, so nothing is written to disk for someone else's booking.
  const [owned] = await requireDb()
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.id, bookingId), eq(bookings.customerId, actor.userId)))
    .limit(1);
  if (!owned) throw new AppError("NOT_FOUND");

  const written = checked.map(({ bytes, mime }) => {
    const id = uuidv7();
    // Built only from server values — never from the upload.
    return { id, bytes, mime, path: `booking-photos/${bookingId}/${id}.${EXTENSION[mime]}` };
  });
  try {
    for (const w of written) await saveFile(w.path, w.bytes);
    await requireDb().transaction(async (tx) => {
      const [booking] = await tx
        .select({ status: bookings.status, customerId: bookings.customerId })
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .for("update");
      if (!booking || booking.customerId !== actor.userId) throw new AppError("NOT_FOUND");
      if (booking.status === "completed" || booking.status === "cancelled") throw new AppError("NOT_ALLOWED");

      const [existing] = await tx
        .select({ n: count() })
        .from(bookingPhotos)
        .where(and(eq(bookingPhotos.bookingId, bookingId), eq(bookingPhotos.kind, "problem")));
      if ((existing?.n ?? 0) + written.length > MAX_BOOKING_PHOTOS) throw new AppError("LIMIT_REACHED");

      await tx.insert(files).values(
        written.map((w) => ({
          id: w.id,
          ownerId: actor.userId,
          kind: "booking_photo" as const,
          path: w.path,
          mime: w.mime,
          sizeBytes: w.bytes.byteLength,
        })),
      );
      await tx.insert(bookingPhotos).values(
        written.map((w) => ({ id: uuidv7(), bookingId, uploadedBy: actor.userId, fileId: w.id, kind: "problem" as const })),
      );
      await tx.insert(bookingEvents).values({
        bookingId,
        actorType: "customer",
        actorId: actor.userId,
        event: "photos_added",
        payload: { count: written.length, kind: "problem" },
      });
    });
  } catch (error) {
    await Promise.all(written.map((w) => removeStoredFile(w.path).catch(() => {})));
    throw error;
  }
  return written.length;
}
