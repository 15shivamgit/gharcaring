"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { adoptBuiltinFaqs, deleteFaq, deleteTestimonial, moveFaq, moveTestimonial, saveFaq, saveTestimonial } from "@/lib/services/cms-lists";

/*
 * FAQs and testimonials (AC-T12, 09 §7.3). The services check `cms.edit` / `cms.publish` again,
 * write the audit rows and answer the cache tag to expire when the live site changed.
 */

type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; detail?: string };

/** Runs a change: expires the tag it names (if any) and refreshes the admin screen. */
async function run<T>(work: () => Promise<{ tag: string | null } & T>): Promise<Result<Omit<T, "tag">>> {
  try {
    const { tag, ...value } = await work();
    if (tag) {
      expireTags(tag);
      console.info(`[cms] live list changed → expired cache tag ${tag}`);
    }
    refresh();
    return { ok: true, value };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, ...(error.code === "CONTENT_INCOMPLETE" ? { detail: error.message } : {}) };
    console.error("[admin] cms list action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
}

export const saveFaqAction = adminAction("cms.edit", (actor, input: unknown) => run(() => saveFaq(actor, input)));
export const deleteFaqAction = adminAction("cms.edit", (actor, id: unknown) => run(() => deleteFaq(actor, id)));
export const moveFaqAction = adminAction("cms.edit", (actor, input: unknown) => run(() => moveFaq(actor, input)));
export const adoptBuiltinFaqsAction = adminAction("cms.publish", (actor) => run(() => adoptBuiltinFaqs(actor)));
export const saveTestimonialAction = adminAction("cms.edit", (actor, input: unknown) => run(() => saveTestimonial(actor, input)));
export const deleteTestimonialAction = adminAction("cms.edit", (actor, id: unknown) => run(() => deleteTestimonial(actor, id)));
export const moveTestimonialAction = adminAction("cms.edit", (actor, input: unknown) => run(() => moveTestimonial(actor, input)));
