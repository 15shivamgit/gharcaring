"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { saveCityPage } from "@/lib/services/cms-city-pages";

/*
 * Website → SEO & city pages (P8-T07 + AC-T14, 09 §7.3). The service checks `cms.edit` /
 * `cms.publish` again, writes the audit row and names the cache tag to expire when the live site
 * changed. Service-page SEO uses the block actions (lib/actions/admin-cms.ts).
 */

type Result = { ok: true; value: { updatedAt: string } } | { ok: false; code: ErrorCode; detail?: string };

export const saveCityPageAction = adminAction("cms.edit", async (actor, input: unknown): Promise<Result> => {
  try {
    const { tag, updatedAt } = await saveCityPage(actor, input);
    if (tag) {
      expireTags(tag);
      console.info(`[cms] city page changed → expired cache tag ${tag}`);
    }
    refresh();
    return { ok: true, value: { updatedAt } };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, ...(error.code === "CONTENT_INCOMPLETE" ? { detail: error.message } : {}) };
    console.error("[admin] city page save failed", error);
    return { ok: false, code: "VALIDATION" };
  }
});
