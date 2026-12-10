import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { files, mediaAssets } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { imageDimensions } from "@/lib/files/dimensions";
import { MEDIA_MAX_BYTES, MEDIA_MIMES, MEDIA_SIDE_PX } from "@/lib/files/limits";
import { detectImageMime, EXTENSION } from "@/lib/files/sniff";
import { removeStoredFile, saveFile } from "@/lib/files/storage";
import { mediaUsage } from "@/lib/data/cms";
import { mediaDetailsInput, uuid } from "@/lib/validation/cms";
import { writeAudit } from "./audit";

/*
 * The media library (AC-T09, 09 §7.1), `cms.edit`. The browser prepares the image (1600 px,
 * WebP/JPEG ≤ 300 KB); here the type is read from the bytes, the size and the header's dimensions
 * are checked again. The bytes become a public `files` row of kind `cms_media`
 * (`site-media/<id>.<ext>`, served by /api/files/<id>) plus a `media_assets` row with its name,
 * size and alt texts. An image still used by a block, page or setting can't be deleted.
 */

function editor(actor: Actor) {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
}

/** "Living room AC.webp" → "Living room AC"; empty → "image". */
function cleanName(name: unknown): string {
  const text = typeof name === "string" ? name.trim().replace(/\.[a-z0-9]{2,5}$/i, "").replace(/\s+/g, " ").trim() : "";
  return text.slice(0, 120) || "image";
}

export type UploadedMedia = { id: string; width: number; height: number };

export async function uploadMedia(actor: Actor, bytes: Uint8Array, name: unknown): Promise<UploadedMedia> {
  editor(actor);
  if (bytes.byteLength === 0) throw new AppError("VALIDATION", "Empty file");
  if (bytes.byteLength > MEDIA_MAX_BYTES) throw new AppError("FILE_TOO_LARGE");
  const mime = detectImageMime(bytes);
  if (!mime || !MEDIA_MIMES.includes(mime)) throw new AppError("FILE_TYPE_NOT_ALLOWED");
  const size = imageDimensions(bytes);
  if (!size) throw new AppError("FILE_TYPE_NOT_ALLOWED");
  if (size.width > MEDIA_SIDE_PX || size.height > MEDIA_SIDE_PX) throw new AppError("FILE_TOO_LARGE");

  const id = uuidv7();
  // Built only from server values, never from the upload.
  const path = `site-media/${id}.${EXTENSION[mime]}`;
  await saveFile(path, bytes);
  try {
    await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        await tx.insert(files).values({ id, ownerId: actor.userId, kind: "cms_media", path, mime, sizeBytes: bytes.byteLength });
        await tx.insert(mediaAssets).values({ fileId: id, name: cleanName(name), width: size.width, height: size.height, uploadedBy: actor.userId });
        await writeAudit(tx, actor, { action: "media.upload", targetTable: "media_assets", targetId: id, payload: { name: cleanName(name), bytes: bytes.byteLength } });
      }),
    );
  } catch (error) {
    await removeStoredFile(path).catch(() => {});
    throw error;
  }
  return { id, ...size };
}

/** Renames an image or changes its alt texts. */
export async function updateMedia(actor: Actor, id: unknown, input: unknown): Promise<void> {
  editor(actor);
  if (!uuid.safeParse(id).success) throw new AppError("NOT_FOUND");
  const r = mediaDetailsInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx.select({ fileId: mediaAssets.fileId }).from(mediaAssets).where(eq(mediaAssets.fileId, id as string)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      await tx.update(mediaAssets).set(r.data).where(eq(mediaAssets.fileId, row.fileId));
      await writeAudit(tx, actor, { action: "media.update", targetTable: "media_assets", targetId: row.fileId, payload: r.data });
    }),
  );
}

/** Deletes an image nothing uses (MEDIA_IN_USE otherwise); the file goes after the commit. */
export async function deleteMedia(actor: Actor, id: unknown): Promise<void> {
  editor(actor);
  if (!uuid.safeParse(id).success) throw new AppError("NOT_FOUND");
  const fileId = id as string;
  const path = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx
        .select({ name: mediaAssets.name, path: files.path })
        .from(mediaAssets)
        .innerJoin(files, eq(files.id, mediaAssets.fileId))
        .where(eq(mediaAssets.fileId, fileId))
        .for("update");
      if (!row) throw new AppError("NOT_FOUND");
      const uses = (await mediaUsage([fileId])).get(fileId)!;
      if (uses.length) throw new AppError("MEDIA_IN_USE", uses.map((u) => u.name).join(", "));
      await tx.delete(mediaAssets).where(eq(mediaAssets.fileId, fileId));
      await tx.delete(files).where(eq(files.id, fileId));
      await writeAudit(tx, actor, { action: "media.delete", targetTable: "media_assets", targetId: fileId, payload: { name: row.name } });
      return row.path;
    }),
  );
  await removeStoredFile(path).catch(() => {});
}
