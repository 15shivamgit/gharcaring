"use server";

import { refresh, updateTag } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { isAdmin } from "@/lib/auth/actor";
import { createCategory, updateCategory } from "@/lib/data/catalog";
import { CATALOG_TAG } from "@/lib/catalog/cached";
import { serviceForm, serviceFormToCategory } from "@/lib/validation/catalog";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Staff service editor (P2-T11). Validates the form, writes through lib/data/catalog (role check,
 * audit row) and then expires the public catalog cache at once (updateTag: read-your-own-writes),
 * so the website and the customer app show the change on their next request.
 */

/** `rateKeys`: the saved rate card keys in row order, so the form can keep editing the same rows. */
export type SaveServiceResult = { ok: true; id: string; rateKeys: string[] } | { ok: false; code: ErrorCode; fields?: string[] };

export async function saveServiceAction(id: unknown, form: unknown): Promise<SaveServiceResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  if (!isAdmin(session.actor)) return { ok: false, code: "FORBIDDEN" };

  const parsed = serviceForm.safeParse(form);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))];
    return { ok: false, code: "VALIDATION", fields };
  }
  const data = serviceFormToCategory(parsed.data);
  try {
    let savedId: string;
    if (typeof id === "string" && id) {
      savedId = (await updateCategory(session.actor, id, data)).id;
    } else {
      if (!parsed.data.slug) return { ok: false, code: "VALIDATION", fields: ["slug"] };
      savedId = (await createCategory(session.actor, { ...data, slug: parsed.data.slug })).id;
    }
    updateTag(CATALOG_TAG);
    refresh();
    return { ok: true, id: savedId, rateKeys: data.rateCard.map((r) => r.key) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, fields: error.code === "SLUG_TAKEN" ? ["slug"] : undefined };
    console.error("[admin] save service failed", error);
    return { ok: false, code: "VALIDATION" };
  }
}
