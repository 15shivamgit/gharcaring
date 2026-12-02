import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { files, type StoredFile } from "@/lib/db/schema";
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
 * `booking_photo` widens to the booking's customer and mechanic when bookings exist (Phase 3).
 */
export async function getFileForRead(actor: Actor | null, id: string): Promise<StoredFile> {
  const row = await findFile(id);
  if (!row) throw new AppError("NOT_FOUND");
  if (canRead(actor, row)) return row;
  throw new AppError(actor ? "FORBIDDEN" : "UNAUTHENTICATED");
}

export function canRead(actor: Actor | null, file: Pick<StoredFile, "kind" | "ownerId">): boolean {
  if (isPublicKind(file.kind)) return true;
  if (!actor) return false;
  return file.ownerId === actor.userId || isAdmin(actor);
}
