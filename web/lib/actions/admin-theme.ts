"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { CMS_THEME_TAG } from "@/lib/cms/tags";
import { saveTheme, type SavedTheme } from "@/lib/services/theme";

/*
 * Website → Theme (AC-T20, 09 §7.9). Live when saved (`cms.publish`, checked again by the
 * service). The form sends `input` (JSON) and, for a newly chosen app icon, `icon`: the 512 × 512
 * PNG the browser drew from the picture.
 */

type Result = { ok: true; value: SavedTheme } | { ok: false; code: ErrorCode };

export const saveThemeAction = adminAction("cms.publish", async (actor, formData: FormData): Promise<Result> => {
  try {
    const raw = formData.get("input");
    const file = formData.get("icon");
    const icon = file instanceof Blob ? new Uint8Array(await file.arrayBuffer()) : null;
    const saved = await saveTheme(actor, typeof raw === "string" ? JSON.parse(raw) : null, icon);
    if (saved.changed) {
      expireTags(CMS_THEME_TAG);
      console.info(`[cms] theme saved → expired cache tag ${CMS_THEME_TAG}`);
    }
    refresh();
    return { ok: true, value: saved };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin] theme save failed", error);
    return { ok: false, code: "VALIDATION" };
  }
});
