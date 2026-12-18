import "server-only";
import { and, eq, like } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { cmsBlocks, cmsCityServiceContent, type CmsCityServiceContent } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import type { CityPageContent } from "@/lib/cms/city-pages";
import { SERVICE_SEO_BLOCK } from "@/lib/cms/service-seo";

/*
 * City page reads (P8-T07 + AC-T14, 09 §7.3). Public pages go through lib/cms/cached.ts; the
 * admin grid and editor need `cms.edit`. 6 cities × a handful of services: read whole.
 */

const editor = (actor: Actor) => {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
};

export type CityPageRow = CityPageContent & { city: string; serviceId: string; isPublished: boolean; updatedAt: string };

const toRow = (r: CmsCityServiceContent): CityPageRow => ({
  city: r.city,
  serviceId: r.serviceId,
  introEn: r.introEn,
  introHi: r.introHi,
  areas: { en: r.areas?.en ?? [], hi: r.areas?.hi ?? [] },
  seo: { titleEn: r.seo?.titleEn ?? "", titleHi: r.seo?.titleHi ?? "", descriptionEn: r.seo?.descriptionEn ?? "", descriptionHi: r.seo?.descriptionHi ?? "" },
  isPublished: r.isPublished,
  updatedAt: r.updatedAt.toISOString(),
});

/** One page's content: published only, or (Draft Mode preview) the saved row whatever its state. */
export async function readCityPage(city: string, serviceId: string, { draft = false }: { draft?: boolean } = {}): Promise<CityPageRow | null> {
  const [row] = await requireDb()
    .select()
    .from(cmsCityServiceContent)
    .where(and(eq(cmsCityServiceContent.city, city), eq(cmsCityServiceContent.serviceId, serviceId), draft ? undefined : eq(cmsCityServiceContent.isPublished, true)));
  return row ? toRow(row) : null;
}

/** The published pages (sitemap, `noindex`): city and service only. */
export async function readPublishedCityPages(): Promise<{ city: string; serviceId: string }[]> {
  return requireDb()
    .select({ city: cmsCityServiceContent.city, serviceId: cmsCityServiceContent.serviceId })
    .from(cmsCityServiceContent)
    .where(eq(cmsCityServiceContent.isPublished, true));
}

/** Every saved row, for the admin grid. */
export async function listCityPagesForAdmin(actor: Actor): Promise<CityPageRow[]> {
  editor(actor);
  const rows = await requireDb().select().from(cmsCityServiceContent);
  return rows.map(toRow);
}

/** One saved row for the editor (null = nothing saved yet). */
export async function getCityPageForAdmin(actor: Actor, city: string, serviceId: string): Promise<CityPageRow | null> {
  editor(actor);
  return readCityPage(city, serviceId, { draft: true });
}

export type ServiceSeoDraft = { slug: string; data: Record<string, unknown>; status: "draft" | "published"; updatedAt: string };

/** The saved `seo` blocks of the service pages (drafts with their state), for Website → SEO. */
export async function listServiceSeoForAdmin(actor: Actor): Promise<ServiceSeoDraft[]> {
  editor(actor);
  const rows = await requireDb()
    .select({ page: cmsBlocks.page, draft: cmsBlocks.draft, status: cmsBlocks.status, updatedAt: cmsBlocks.updatedAt })
    .from(cmsBlocks)
    .where(and(like(cmsBlocks.page, "service:%"), eq(cmsBlocks.type, SERVICE_SEO_BLOCK)));
  return rows.map((r) => ({ slug: r.page.slice("service:".length), data: r.draft.data, status: r.status === "published" ? "published" : "draft", updatedAt: r.updatedAt.toISOString() }));
}
