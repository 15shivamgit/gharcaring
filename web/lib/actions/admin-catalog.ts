"use server";

import { refresh, updateTag } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { createCategory, updateCategory } from "@/lib/data/catalog";
import { CATALOG_TAG } from "@/lib/catalog/cached";
import { PLANS_TAG } from "@/lib/plans/cached";
import { blockTag, CMS_MENUS_TAG } from "@/lib/cms/tags";
import { servicePage } from "@/lib/cms/service-seo";
import { serviceForm, serviceFormToCategory } from "@/lib/validation/catalog";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Staff service editor (P2-T11). Validates the form, writes through lib/data/catalog (role check,
 * audit row) and then expires the public catalog cache at once (updateTag: read-your-own-writes),
 * so the website and the customer app show the change on their next request.
 */

/** `rateKeys` / `buyKeys`: the saved rate card and buying-rate keys in row order, so the form keeps editing the same rows. */
export type SaveServiceResult = { ok: true; id: string; rateKeys: string[]; buyKeys: string[] } | { ok: false; code: ErrorCode; fields?: string[] };

export const saveServiceAction = adminAction("catalog.edit", async (actor, id: unknown, form: unknown): Promise<SaveServiceResult> => {
  const parsed = serviceForm.safeParse(form);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".")))];
    return { ok: false, code: "VALIDATION", fields };
  }
  const data = serviceFormToCategory(parsed.data);
  try {
    let savedId: string;
    if (typeof id === "string" && id) {
      // The web address can change (AC-T21): the old addresses get 301s, the SEO block and menus follow.
      const saved = await updateCategory(actor, id, parsed.data.slug ? { ...data, slug: parsed.data.slug } : data);
      savedId = saved.id;
      updateTag(CMS_MENUS_TAG);
      updateTag(blockTag(servicePage(saved.slug)));
    } else {
      if (!parsed.data.slug) return { ok: false, code: "VALIDATION", fields: ["slug"] };
      savedId = (await createCategory(actor, { ...data, slug: parsed.data.slug })).id;
    }
    updateTag(CATALOG_TAG);
    updateTag(PLANS_TAG); // the plan lists show the service's name and leave out a switched-off one
    refresh();
    return { ok: true, id: savedId, rateKeys: data.rateCard.map((r) => r.key), buyKeys: data.buyRates.map((r) => r.key) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, fields: error.code === "SLUG_TAKEN" ? ["slug"] : undefined };
    console.error("[admin] save service failed", error);
    return { ok: false, code: "VALIDATION" };
  }
});
