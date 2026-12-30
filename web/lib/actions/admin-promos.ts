"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { CMS_ANNOUNCEMENT_TAG } from "@/lib/cms/tags";
import { saveAnnouncement } from "@/lib/services/announcement";
import { deletePopup, savePopup } from "@/lib/services/popups";

/*
 * Website → Banners → Announcement bar and Popups (AC-T22, 09 §7.12–7.13). The services check
 * `cms.edit` / `cms.publish` again and write the audit rows; a change to the live site expires
 * its cache tag. CONTENT_INCOMPLETE comes back with what is missing.
 */

type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; detail?: string };

async function run<T>(what: string, work: () => Promise<{ tag: string | null } & T>): Promise<Result<Omit<T, "tag">>> {
  try {
    const { tag, ...value } = await work();
    if (tag) {
      expireTags(tag);
      console.info(`[cms] ${what} changed → expired cache tag ${tag}`);
    }
    refresh();
    return { ok: true, value };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, ...(error.code === "CONTENT_INCOMPLETE" ? { detail: error.message } : {}) };
    console.error(`[admin] ${what} action failed`, error);
    return { ok: false, code: "VALIDATION" };
  }
}

export const saveAnnouncementAction = adminAction("cms.publish", (actor, input: unknown) =>
  run("announcement", async () => {
    const saved = await saveAnnouncement(actor, input);
    return { ...saved, tag: saved.changed ? CMS_ANNOUNCEMENT_TAG : null };
  }),
);
export const savePopupAction = adminAction("cms.edit", (actor, input: unknown) => run("popup", () => savePopup(actor, input)));
export const deletePopupAction = adminAction("cms.edit", (actor, id: unknown) => run("popup", () => deletePopup(actor, id)));
