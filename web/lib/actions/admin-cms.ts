"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { isAppError, type ErrorCode } from "@/lib/errors";
import {
  createPage,
  markLegalReviewed,
  publishBlocks,
  publishPage,
  restoreBlockVersion,
  restorePageVersion,
  saveBlockDraft,
  savePageDraft,
  schedulePagePublish,
  unschedulePagePublish,
  type Published,
  type SavedDraft,
} from "@/lib/services/cms";
import { deleteMedia, updateMedia, uploadMedia, type UploadedMedia } from "@/lib/services/media";
import { saveSiteSettings } from "@/lib/services/site-settings";
import { CMS_MEDIA_TAG, CMS_SETTINGS_TAG } from "@/lib/cms/tags";

/*
 * Website CMS (AC-T09, 09 §7): drafts (`cms.edit`), publishing (`cms.publish`) and the media
 * library (`cms.edit`). The services check the permission again and write the audit rows.
 * Publishing expires only the published page's cache tag (expireTags), so the next visit to that
 * page reads the new content while every other page stays cached.
 */

/** Codes whose message names what to fix: where an image is used, which fields are incomplete. */
const DETAILED: ErrorCode[] = ["MEDIA_IN_USE", "CONTENT_INCOMPLETE"];

async function run<T>(work: () => Promise<T>, again = true): Promise<{ ok: true; value: T } | { ok: false; code: ErrorCode; detail?: string }> {
  let value: T;
  try {
    value = await work();
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, ...(DETAILED.includes(error.code) ? { detail: error.message } : {}) };
    console.error("[admin] cms action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
  if (again) refresh();
  return { ok: true, value };
}

/**
 * Expires the tag of what was published (nothing published → nothing expires) and logs it; a page
 * may also expire the custom-page list or the re-consent versions (`also`).
 */
function expire({ count, tag, also = [] }: Published) {
  if (!count) return;
  expireTags(tag, ...also);
  console.info(`[cms] published ${count} → expired cache tag ${[tag, ...also].join(", ")}`);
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

// `override`: "Publish anyway" over placeholders (super_admin on staging only, AC-T24).
export const publishPageAction = adminAction("cms.publish", (actor, slug: unknown, note?: unknown, reconsent?: unknown, override?: unknown) =>
  run(async () => {
    const published = await publishPage(actor, slug, note, { reconsent, override });
    expire(published);
    return published.count;
  }),
);

export const restorePageVersionAction = adminAction("cms.edit", (actor, versionId: unknown) => run(() => restorePageVersion(actor, versionId)));

export const createPageAction = adminAction("cms.edit", (actor, input: unknown) => run(() => createPage(actor, input), false));

export const schedulePageAction = adminAction("cms.publish", (actor, input: unknown) => run(async () => (await schedulePagePublish(actor, input)).at.toISOString()));

export const unschedulePageAction = adminAction("cms.publish", (actor, slug: unknown) => run(() => unschedulePagePublish(actor, slug)));

// "Legal reviewed on <date> by <name>" (AC-T24): editor-only, no public page changes.
export const markLegalReviewedAction = adminAction("cms.publish", (actor, input: unknown) => run(() => markLegalReviewed(actor, input)));

export const uploadMediaAction = adminAction("cms.edit", async (actor, formData: FormData) => {
  const file = formData.get("file");
  if (!(file instanceof Blob)) return { ok: false as const, code: "VALIDATION" as const };
  const bytes = new Uint8Array(await file.arrayBuffer());
  return run<UploadedMedia>(() => uploadMedia(actor, bytes, formData.get("name")));
});

// An image's alt text or presence shows on pages that use it: expire their `cms:media` tag.
export const updateMediaAction = adminAction("cms.edit", (actor, id: unknown, input: unknown) =>
  run(async () => {
    await updateMedia(actor, id, input);
    expireTags(CMS_MEDIA_TAG);
  }),
);

export const deleteMediaAction = adminAction("cms.edit", (actor, id: unknown) =>
  run(async () => {
    await deleteMedia(actor, id);
    expireTags(CMS_MEDIA_TAG);
  }),
);

/** Site settings go live at once (`cms.publish`): expire `cms:settings` when a group changed. */
export const saveSiteSettingsAction = adminAction("cms.publish", (actor, input: unknown) =>
  run(async () => {
    const { changed } = await saveSiteSettings(actor, input);
    if (changed.length) expireTags(CMS_SETTINGS_TAG);
    return changed.length;
  }),
);
