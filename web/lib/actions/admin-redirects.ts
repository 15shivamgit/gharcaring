"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { deleteRedirect, importRedirects, saveRedirect, type ImportResult } from "@/lib/services/redirects";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Website → Redirects (AC-T21, 09 §7.11). The service checks `cms.edit` again, keeps chains one hop
 * and refuses loops; the proxy's copy reloads at once in this process.
 */

export type RedirectActionResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };
export type ImportActionResult = ({ ok: true } & ImportResult) | { ok: false; code: ErrorCode | "generic" };

async function run<T extends object>(work: () => Promise<T>): Promise<({ ok: true } & T) | { ok: false; code: ErrorCode | "generic" }> {
  try {
    const out = await work();
    refresh();
    return { ok: true, ...out };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-redirects]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
}

export const saveRedirectAction = adminAction("cms.edit", async (actor, id: unknown, input: unknown): Promise<RedirectActionResult> =>
  run(async () => {
    await saveRedirect(actor, typeof id === "string" && id ? id : null, input);
    return {};
  }),
);

export const deleteRedirectAction = adminAction("cms.edit", async (actor, id: unknown): Promise<RedirectActionResult> =>
  run(async () => {
    await deleteRedirect(actor, typeof id === "string" ? id : "");
    return {};
  }),
);

export const importRedirectsAction = adminAction("cms.edit", async (actor, text: unknown): Promise<ImportActionResult> => run(() => importRedirects(actor, text)));
