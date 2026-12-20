import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getCatalog } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { CITIES } from "@/lib/catalog/cities";
import { formatINR } from "@/lib/utils/money";
import { Wrench } from "lucide-react";
import { seoAlternates } from "@/lib/seo/alternates";
import { EmptyState } from "@/components/shared/empty-state";
import { ServiceDirectory, type DirectoryCity, type DirectoryService } from "@/components/marketing/service-directory";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return { title: t.servicesPage.metaTitle, description: t.servicesPage.metaDescription, alternates: seoAlternates(locale, "/services") };
}

/**
 * All services (P8-T17, 08 §1.1, the owner's Stitch mock "Services 2"): every active service with
 * its visit fee, a search box, a city picker and a booking summary. Static like the home page: the
 * catalogue is cached and tagged, so an admin edit shows here too.
 */
export default async function ServicesPage() {
  const [catalog, t, locale] = await Promise.all([getCatalog(), getDictionary(), getLocale()]);
  const services: DirectoryService[] = catalog.map((s) => ({
    slug: s.slug,
    icon: s.icon,
    name: localized(s.name, locale),
    description: localized(s.description, locale),
    fee: formatINR(s.inspectionFeePaise, locale),
    // Both languages, so "plumber" finds प्लंबर on the Hindi page and the other way round.
    search: [s.name.en, s.name.hi, s.description.en, s.description.hi, ...s.commonIssues.flatMap((i) => [i.en, i.hi])].join(" ").toLowerCase(),
  }));
  // The live (pilot) city first, as on the home page.
  const cities: DirectoryCity[] = [...CITIES].sort((a, b) => Number(b.pilot) - Number(a.pilot)).map((c) => ({ key: c.key, name: c[locale], live: c.pilot }));

  return (
    <div className="mx-auto w-full max-w-280 px-4 py-8 md:px-6 md:py-10">
      {services.length === 0 ? (
        <>
          <h1 className="font-heading text-[2rem] leading-tight font-extrabold tracking-tight">{t.servicesPage.title}</h1>
          <EmptyState icon={Wrench} title={t.services.emptyTitle} body={t.services.emptyBody} />
        </>
      ) : (
        <ServiceDirectory
          services={services}
          cities={cities}
          locale={locale}
          t={t.servicesPage}
          intro={
            <div className="flex max-w-xl flex-col gap-2">
              <p className="text-xs font-semibold tracking-wider text-orange-700 uppercase">{t.servicesPage.eyebrow}</p>
              <h1 className="font-heading text-[2rem] leading-tight font-extrabold tracking-tight text-balance md:text-5xl">{t.servicesPage.title}</h1>
              <p className="text-pretty text-ink-muted md:text-lg">{t.servicesPage.intro}</p>
            </div>
          }
        />
      )}
    </div>
  );
}
