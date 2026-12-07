import "server-only";
import { and, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { files, mechanics, profiles, type StoredFile } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import { AVATAR_MAX_BYTES, AVATAR_MIMES } from "@/lib/files/limits";
import { detectImageMime, EXTENSION } from "@/lib/files/sniff";
import { removeStoredFile, saveFile } from "@/lib/files/storage";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { isEditable } from "@/lib/mechanics/application";
import { writeAudit } from "./audit";

/**
 * setAvatar(actor, bytes) — replaces the caller's own profile photo (P1-T06, FR-A-04).
 *
 * Order matters: the new file is written to disk first, so the DB never points at a missing
 * file. The profile row is locked while the pointer moves; the old row is deleted in the same
 * transaction and its file removed after commit (a leftover file is harmless, a dangling
 * pointer is not).
 *
 * `onBehalfOf` (assisted onboarding, P3-T14): staff set the photo of a mechanic whose application
 * is still being filled in (draft / rejected); audit-logged.
 */
export async function setAvatar(actor: Actor, bytes: Uint8Array, { onBehalfOf }: { onBehalfOf?: string } = {}): Promise<StoredFile> {
  if (onBehalfOf !== undefined) {
    if (!hasPermission(actor, "partner.onboard_assisted")) throw new AppError("FORBIDDEN");
    if (!isUuid(onBehalfOf)) throw new AppError("NOT_FOUND");
  }
  const userId = onBehalfOf ?? actor.userId;
  if (bytes.byteLength === 0) throw new AppError("VALIDATION", "Empty file");
  if (bytes.byteLength > AVATAR_MAX_BYTES) throw new AppError("FILE_TOO_LARGE");
  const mime = detectImageMime(bytes);
  if (!mime || !AVATAR_MIMES.includes(mime)) throw new AppError("FILE_TYPE_NOT_ALLOWED");

  const id = uuidv7();
  // Built only from server values (session user id or a checked mechanic id + new id) — never from the upload.
  const relative = `avatars/${userId}/${id}.${EXTENSION[mime]}`;
  await saveFile(relative, bytes);

  let oldPath: string | null = null;
  let row: StoredFile;
  try {
    row = await requireDb().transaction(async (tx) => {
      const [profile] = await tx
        .select({ avatarFileId: profiles.avatarFileId })
        .from(profiles)
        .where(eq(profiles.id, userId))
        .for("update");
      if (!profile) throw new AppError("NOT_FOUND");
      if (onBehalfOf !== undefined) {
        const [mechanic] = await tx.select({ status: mechanics.status, baseCity: mechanics.baseCity }).from(mechanics).where(eq(mechanics.id, userId)).for("update");
        if (!mechanic || !hasPermission(actor, "partner.onboard_assisted", mechanic.baseCity)) throw new AppError("NOT_FOUND");
        if (!isEditable(mechanic.status)) throw new AppError("NOT_ALLOWED", `status ${mechanic.status}`);
        await writeAudit(tx, actor, { action: "mechanic.assisted_edit", targetTable: "mechanics", targetId: userId, payload: { step: "profile", fields: ["avatar"] } });
      }

      const created = {
        id,
        ownerId: userId,
        kind: "avatar" as const,
        path: relative,
        mime,
        sizeBytes: bytes.byteLength,
      };
      await tx.insert(files).values(created);
      await tx.update(profiles).set({ avatarFileId: id }).where(eq(profiles.id, userId));

      if (profile.avatarFileId) {
        const oldWhere = and(eq(files.id, profile.avatarFileId), eq(files.ownerId, userId));
        const [old] = await tx.select({ path: files.path }).from(files).where(oldWhere);
        if (old) {
          await tx.delete(files).where(oldWhere);
          oldPath = old.path;
        }
      }
      const [inserted] = await tx.select().from(files).where(eq(files.id, id));
      return inserted!;
    });
  } catch (error) {
    await removeStoredFile(relative).catch(() => {});
    throw error;
  }

  if (oldPath) await removeStoredFile(oldPath).catch(() => {});
  return row;
}
