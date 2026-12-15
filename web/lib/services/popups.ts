import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { cmsPopups, type CmsPopup } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { popupProblems } from "@/lib/cms/popups";
import { CMS_POPUPS_TAG } from "@/lib/cms/tags";
import { readMediaInfo } from "@/lib/data/cms";
import { readPopups } from "@/lib/data/popups";
import { readTokenValues } from "@/lib/data/token-values";
import { popupInput, uuid } from "@/lib/validation/cms";
import { writeAudit } from "./audit";

/*
 * Popups (AC-T22, 09 §7.12). Like banners: an unpublished popup is the draft (`cms.edit`);
 * publishing, or changing, unpublishing or deleting a published one, needs `cms.publish`. Saves
 * carry the `updatedAt` the editor loaded (CONTENT_CHANGED). Publishing checks the content and that
 * no other published popup of the audience is live at the same time (CONTENT_INCOMPLETE `overlap`),
 * inside the transaction so two publishes can't both pass. Each call answers the tag to expire.
 */

const can = (actor: Actor, permission: "cms.edit" | "cms.publish") => {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
};

const content = (r: CmsPopup) => {
  const { id: _id, updatedBy: _by, updatedAt: _at, createdAt: _created, ...rest } = r;
  return { ...rest, startsAt: r.startsAt?.toISOString() ?? null, endsAt: r.endsAt?.toISOString() ?? null };
};

export type SavedPopup = { id: string; updatedAt: string; tag: string | null };

export async function savePopup(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedPopup> {
  can(actor, "cms.edit");
  const r = popupInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  const { id, loaded, ...c } = r.data;
  const media = await readMediaInfo(c.imageAssetId ? [c.imageAssetId] : []);
  if (c.imageAssetId && !media.has(c.imageAssetId)) throw new AppError("VALIDATION", "imageAssetId");
  if (c.isPublished) can(actor, "cms.publish");
  const values = await readTokenValues();
  const after = { ...c, startsAt: c.startsAt?.toISOString() ?? null, endsAt: c.endsAt?.toISOString() ?? null };

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // One publish at a time per audience: lock that audience's rows before the overlap check.
      if (c.isPublished) {
        await tx.select({ id: cmsPopups.id }).from(cmsPopups).where(eq(cmsPopups.audience, c.audience)).for("update");
        const problems = popupProblems({ id: id ?? "", ...c }, await readPopups(c.audience, tx), media, values, now);
        if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
      }
      const row = { ...c, updatedBy: actor.userId, updatedAt: now };
      if (!id) {
        const newId = uuidv7();
        await tx.insert(cmsPopups).values({ id: newId, ...row, createdAt: now });
        await writeAudit(tx, actor, { action: "cms.popup_create", targetTable: "cms_popups", targetId: newId, payload: { after } });
        return { id: newId, updatedAt: now.toISOString(), tag: c.isPublished ? CMS_POPUPS_TAG : null };
      }
      const [old] = await tx.select().from(cmsPopups).where(eq(cmsPopups.id, id)).for("update");
      if (!old) throw new AppError("NOT_FOUND");
      if (loaded === null || old.updatedAt.getTime() !== new Date(loaded).getTime()) throw new AppError("CONTENT_CHANGED");
      if (old.isPublished) can(actor, "cms.publish");
      await tx.update(cmsPopups).set(row).where(eq(cmsPopups.id, id));
      await writeAudit(tx, actor, { action: "cms.popup_update", targetTable: "cms_popups", targetId: id, payload: { before: content(old), after } });
      return { id, updatedAt: now.toISOString(), tag: old.isPublished || c.isPublished ? CMS_POPUPS_TAG : null };
    }),
  );
}

export async function deletePopup(actor: Actor, id: unknown): Promise<{ tag: string | null }> {
  can(actor, "cms.edit");
  if (!uuid.safeParse(id).success) throw new AppError("NOT_FOUND");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(cmsPopups)
        .where(eq(cmsPopups.id, id as string))
        .for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (row.isPublished) can(actor, "cms.publish");
      await tx.delete(cmsPopups).where(eq(cmsPopups.id, row.id));
      await writeAudit(tx, actor, { action: "cms.popup_delete", targetTable: "cms_popups", targetId: row.id, payload: { before: content(row) } });
      return { tag: row.isPublished ? CMS_POPUPS_TAG : null };
    }),
  );
}

