import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { fmt } from "@/lib/i18n/format";
import { getCatalog } from "@/lib/catalog/cached";
import { CITIES } from "@/lib/catalog/cities";
import { listMediaOptions } from "@/lib/data/cms";
import { listCityPagesForAdmin, listServiceSeoForAdmin } from "@/lib/data/cms-city-pages";
import { cityCellState, type CityCellState } from "@/lib/cms/city-pages";
import { serviceSeoOf } from "@/lib/cms/service-seo";
import { WebsiteTabs } from "@/components/admin/website-tabs";
import { ServiceSeoCard } from "@/components/admin/service-seo-card";
import { cn } from "@/lib/utils/cn";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.seoPages.title} · ${t.admin.title}` };
}

const CELL_CLASS: Record<CityCellState, string> = {
  published: "bg-green-50 text-green-700",
  draft: "bg-orange-50 text-orange-700",
  empty: "bg-navy-50 text-ink-muted",
};

/**
 * Website → SEO & city pages (P8-T07 + AC-T14, 09 §7.3): the service pages' search texts and share
 * images, and the grid of city × service pages. `cms.edit`; publishing needs `cms.publish`.
 */
export default async function AdminSeoPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const { actor } = await requirePermission("cms.edit", locale); // session first: keeps the build away from the DB
  const [services, seoRows, cityRows, media] = await Promise.all([getCatalog(), listServiceSeoForAdmin(actor), listCityPagesForAdmin(actor), listMediaOptions(actor)]);
  const s = t.admin.seoPages;
  const base = `/${locale}/admin/website`;
  const canPublish = hasPermission(actor, "cms.publish");
  const total = CITIES.length * services.length;
  const published = cityRows.filter((r) => r.isPublished && services.some((x) => x.id === r.serviceId)).length;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{s.title}</h1>
        <p className="text-sm text-ink-muted">{s.intro}</p>
      </div>
      <WebsiteTabs base={base} current="seo" t={t.admin.websiteTabs} />

      <section aria-labelledby="seo-cities" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="seo-cities" className="text-lg font-semibold">
            {s.citiesTitle}
          </h2>
          <p className="text-sm font-semibold" data-testid="city-pages-count">
            {fmt(s.publishedCount, { count: published, total })}
          </p>
        </div>
        <p className="text-sm text-ink-muted">{s.citiesIntro}</p>
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full text-sm">
            <caption className="sr-only">{s.gridCaption}</caption>
            <thead>
              <tr className="border-b border-border text-left">
                <th scope="col" className="px-3 py-2 font-semibold">
                  {s.cityColumn}
                </th>
                {services.map((svc) => (
                  <th key={svc.id} scope="col" className="px-3 py-2 font-semibold whitespace-nowrap">
                    {svc.name[locale] || svc.name.en}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {CITIES.map((city) => (
                <tr key={city.key} className="border-b border-border last:border-0">
                  <th scope="row" className="px-3 py-2 text-left font-semibold whitespace-nowrap">
                    {city[locale]}
                  </th>
                  {services.map((svc) => {
                    const state = cityCellState(cityRows.find((r) => r.city === city.key && r.serviceId === svc.id));
                    return (
                      <td key={svc.id} className="px-3 py-2">
                        <Link
                          href={`${base}/seo/${city.key}/${svc.slug}`}
                          className={cn("inline-flex min-h-9 items-center rounded-full px-3 text-xs font-semibold whitespace-nowrap hover:underline", CELL_CLASS[state])}
                          aria-label={`${fmt(s.editTitle, { service: svc.name[locale] || svc.name.en, city: city[locale] })}: ${s.cell[state]}`}
                        >
                          {s.cell[state]}
                        </Link>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="seo-services" className="space-y-3">
        <h2 id="seo-services" className="text-lg font-semibold">
          {s.servicesTitle}
        </h2>
        <p className="text-sm text-ink-muted">{s.servicesIntro}</p>
        <div className="grid gap-4 lg:grid-cols-2">
          {services.map((svc) => {
            const row = seoRows.find((r) => r.slug === svc.slug);
            return (
              <ServiceSeoCard
                key={svc.id}
                slug={svc.slug}
                name={svc.name[locale] || svc.name.en}
                defaults={{ titleEn: svc.name.en, titleHi: svc.name.hi || svc.name.en, descriptionEn: svc.description.en, descriptionHi: svc.description.hi || svc.description.en }}
                initial={serviceSeoOf(row?.data)}
                loaded={row?.updatedAt ?? null}
                state={row ? row.status : "default"}
                media={media}
                libraryHref={`${base}/media`}
                canPublish={canPublish}
                t={s}
                te={t.errors}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}
