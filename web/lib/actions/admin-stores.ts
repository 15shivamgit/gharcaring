"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { createStore, updateStore } from "@/lib/data/stores";
import { STORES_TAG } from "@/lib/stores/cached";
import { storeInput } from "@/lib/validation/stores";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Staff store form (P3-T15, 09 §6.4). Validates, writes through lib/data/stores (role check,
 * audit row) and expires the public stores cache at once, so the Contact page shows the change
 * on its next request.
 */

export type SaveStoreResult = { ok: true; id: string } | { ok: false; code: ErrorCode; fields?: string[] };

export const saveStoreAction = adminAction("areas.edit", async (actor, id: unknown, form: unknown): Promise<SaveStoreResult> => {
  const parsed = storeInput.safeParse(form);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))];
    return { ok: false, code: "VALIDATION", fields };
  }
  try {
    const store = typeof id === "string" && id ? await updateStore(actor, id, form) : await createStore(actor, form);
    expireTags(STORES_TAG);
    refresh();
    return { ok: true, id: store.id };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, fields: error.code === "VALIDATION" ? ["city"] : undefined };
    console.error("[admin] save store failed", error);
    return { ok: false, code: "VALIDATION" };
  }
});
