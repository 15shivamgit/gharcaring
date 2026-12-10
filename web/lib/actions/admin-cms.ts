"use server";

import { refresh, updateTag } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { publishBlocks, publishPage, restoreBlockVersion, restorePageVersion, saveBlockDraft, savePageDraft, type SavedDraft } from "@/lib/services/cms";
import { deleteMedia, updateMedia, uploadMedia, type UploadedMedia } from "@/lib/services/media";

/*
 * Website CMS (AC-T09, 09 §7): drafts (`cms.edit`), publishing (`cms.publish`) and the media
 * library (`cms.edit`). The services check the permission again and write the audit rows.
 * Publishing expires only the published page's cache tag (updateTag), so the next visit to that
 * page reads the new content while every other page stays cached.
 */

async function run<T>(work: () => Promise<T>, again = true): Promise<{ ok: true; value: T } | { ok: false; code: ErrorCode; detail?: string }> {
  let value: T;
  try {
    value = await work();
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, ...(error.code === "MEDIA_IN_USE" ? { detail: error.message } : {}) };
    console.error("[admin] cms action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
  if (again) refresh();
  return { ok: true, value };
}

/** Expires the one tag of what was published (nothing published → nothing expires) and logs it. */
function expire({ count, tag }: { count: number; tag: string }) {
  if (!count) return;
  updateTag(tag);
  console.info(`[cms] published ${count} → expired cache tag ${tag}`);
}

export const saveBlockDraftAction = adminAction("cms.edit", (actor, input: unknown) => run<SavedDraft>(() => saveBlockDraft(actor, input), false));

export const publishBlocksAction = adminAction("cms.publish", (actor, page: unknown, note?: unknown) =>
  run(async () => {
    const published = await publishBlocks(actor, page, note);
    expire(published);
    return published.count;
  }),
);

export const restoreBlockVersionAction = adminAction("cms.edit", (actor, versionId: unknown) => run(() => restoreBlockVersion(actor, versionId)));

export const savePageDraftAction = adminAction("cms.edit", (actor, input: unknown) => run<SavedDraft>(() => savePageDraft(actor, input), false));

export const publishPageAction = adminAction("cms.publish", (actor, slug: unknown, note?: unknown) =>
  run(async () => {
    const published = await publishPage(actor, slug, note);
    expire(published);
    return published.count;
  }),
);

export const restorePageVersionAction = adminAction("cms.edit", (actor, versionId: unknown) => run(() => restorePageVersion(actor, versionId)));

export const uploadMediaAction = adminAction("cms.edit", async (actor, formData: FormData) => {
  const file = formData.get("file");
  if (!(file instanceof Blob)) return { ok: false as const, code: "VALIDATION" as const };
  const bytes = new Uint8Array(await file.arrayBuffer());
  return run<UploadedMedia>(() => uploadMedia(actor, bytes, formData.get("name")));
});

export const updateMediaAction = adminAction("cms.edit", (actor, id: unknown, input: unknown) => run(() => updateMedia(actor, id, input)));

export const deleteMediaAction = adminAction("cms.edit", (actor, id: unknown) => run(() => deleteMedia(actor, id)));
