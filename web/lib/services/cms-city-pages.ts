import "server-only";
import { and, eq, ne, or } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { cmsCityServiceContent, serviceCategories, type CmsCityServiceContent } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { cityPageProblems, type CityPageContent } from "@/lib/cms/city-pages";
import { CMS_CITY_PAGES_TAG } from "@/lib/cms/tags";
import { cityPageInput } from "@/lib/validation/cms";
import { writeAudit } from "./audit";

/*
 * City × service pages (P8-T07 + AC-T14, 09 §7.3). A row that is not published is the draft
 * (`cms.edit`); publishing, unpublishing or changing a published row needs `cms.publish` and passes
 * the publish check (both intros 80–1000 characters and unique, SEO pairs complete). Saves carry the
 * `updatedAt` the editor loaded (CONTENT_CHANGED). Answers the cache tag to expire when the live site
 * changed (null otherwise).
 */

const can = (actor: Actor, permission: "cms.edit" | "cms.publish") => {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
};

const contentOf = (r: Pick<CmsCityServiceContent, "introEn" | "introHi" | "areas" | "seo" | "isPublished">) => ({
  introEn: r.introEn,
  introHi: r.introHi,
  areas: r.areas,
  seo: r.seo,
  isPublished: r.isPublished,
});

export type SavedCityPage = { updatedAt: string; tag: string | null };

export async function saveCityPage(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedCityPage> {
  can(actor, "cms.edit");
  const r = cityPageInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  const { city, serviceId, loaded, isPublished, ...fields } = r.data;
  const content: CityPageContent = fields;
  if (isPublished) can(actor, "cms.publish");

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [service] = await tx.select({ id: serviceCategories.id, isActive: serviceCategories.isActive }).from(serviceCategories).where(eq(serviceCategories.id, serviceId));
      if (!service?.isActive) throw new AppError("NOT_FOUND");
      const key = and(eq(cmsCityServiceContent.city, city), eq(cmsCityServiceContent.serviceId, serviceId));
      const [row] = await tx.select().from(cmsCityServiceContent).where(key).for("update");
      if (row ? loaded === null || row.updatedAt.getTime() !== new Date(loaded).getTime() : loaded !== null) throw new AppError("CONTENT_CHANGED");
      if (row?.isPublished) can(actor, "cms.publish");

      if (isPublished) {
        // The other published pages' intros, for the "unique intros" rule (36 rows at most).
        const others = await tx
          .select({ introEn: cmsCityServiceContent.introEn, introHi: cmsCityServiceContent.introHi })
          .from(cmsCityServiceContent)
          .where(and(eq(cmsCityServiceContent.isPublished, true), or(ne(cmsCityServiceContent.city, city), ne(cmsCityServiceContent.serviceId, serviceId))));
        const problems = cityPageProblems(content, others);
        if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
      }

      const after = { ...content, isPublished };
      if (row) await tx.update(cmsCityServiceContent).set({ ...after, updatedBy: actor.userId, updatedAt: now }).where(key);
      else await tx.insert(cmsCityServiceContent).values({ city, serviceId, ...after, updatedBy: actor.userId, updatedAt: now, createdAt: now });
      await writeAudit(tx, actor, {
        action: "cms.city_page_save",
        targetTable: "cms_city_service_content",
        // The target id column holds one id: the service; the city goes in the payload.
        targetId: serviceId,
        payload: { city, before: row ? contentOf(row) : null, after },
      });
      return { updatedAt: now.toISOString(), tag: row?.isPublished || isPublished ? CMS_CITY_PAGES_TAG : null };
    }),
  );
}
