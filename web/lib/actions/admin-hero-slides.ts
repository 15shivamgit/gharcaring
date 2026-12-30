"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { deleteHeroSlide, reorderHeroSlides, saveHeroSlide } from "@/lib/services/hero-slides";

/*
 * Hero slides (AC-T18, 09 §7.3). The service checks `cms.edit` / `cms.publish` again, writes the
 * audit rows and answers the cache tag to expire when the live site changed.
 */

type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; detail?: string };

async function run<T>(work: () => Promise<{ tag: string | null } & T>): Promise<Result<Omit<T, "tag">>> {
  try {
    const { tag, ...value } = await work();
    if (tag) {
      expireTags(tag);
      console.info(`[cms] hero slide changed → expired cache tag ${tag}`);
    }
    refresh();
    return { ok: true, value };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, ...(error.code === "CONTENT_INCOMPLETE" ? { detail: error.message } : {}) };
    console.error("[admin] hero slide action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
}

export const saveHeroSlideAction = adminAction("cms.edit", (actor, input: unknown) => run(() => saveHeroSlide(actor, input)));
export const deleteHeroSlideAction = adminAction("cms.edit", (actor, id: unknown) => run(() => deleteHeroSlide(actor, id)));
export const reorderHeroSlidesAction = adminAction("cms.edit", (actor, ids: unknown) => run(() => reorderHeroSlides(actor, ids)));
