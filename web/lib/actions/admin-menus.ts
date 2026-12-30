"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { discardMenuDraft, publishMenu, saveMenuDraft } from "@/lib/services/menus";

/*
 * Header and footer menus (AC-T19, 09 §7.10). The service checks `cms.edit` / `cms.publish` again,
 * runs the broken-link check, writes the audit rows and answers the cache tag to expire.
 */

type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; detail?: string };

async function run<T>(work: () => Promise<{ tag: string | null } & T>): Promise<Result<Omit<T, "tag">>> {
  try {
    const { tag, ...value } = await work();
    if (tag) {
      expireTags(tag);
      console.info(`[cms] menu published → expired cache tag ${tag}`);
    }
    refresh();
    return { ok: true, value };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, ...(error.code === "CONTENT_INCOMPLETE" ? { detail: error.message } : {}) };
    console.error("[admin] menu action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
}

export const saveMenuDraftAction = adminAction("cms.edit", (actor, input: unknown) => run(() => saveMenuDraft(actor, input)));
export const publishMenuAction = adminAction("cms.edit", (actor, input: unknown) => run(() => publishMenu(actor, input)));
export const discardMenuDraftAction = adminAction("cms.edit", (actor, input: unknown) => run(() => discardMenuDraft(actor, input)));
