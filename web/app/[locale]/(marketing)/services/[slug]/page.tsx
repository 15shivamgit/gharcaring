import type { Metadata, ResolvingMetadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Info, MapPin } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getCatalog, getCatalogService } from "@/lib/catalog/cached";
import { getFaqs, getServiceSeo, getSiteSettings } from "@/lib/cms/cached";
import { getPublicSettings } from "@/lib/settings/cached";
import { isScrap, localized } from "@/lib/catalog/model";
import { CITIES } from "@/lib/catalog/cities";
import { cityPagePath } from "@/lib/cms/city-pages";
import { fmt } from "@/lib/i18n/format";
import { seoAlternates } from "@/lib/seo/alternates";
import { serviceGraph } from "@/lib/seo/structured-data";
import { jsonLdHtml } from "@/lib/utils/json-ld";
import { siteUrl } from "@/lib/seo/site-url";
import { ServiceIcon } from "@/components/shared/service-icon";
import { ServiceRates } from "@/components/shared/buy-rates";
import { ServiceViewed } from "@/components/booking/step-viewed";
import { CommonIssues } from "@/components/marketing/common-issues";
import { FaqList } from "@/components/marketing/faq-list";
import { ServiceSideCard } from "@/components/marketing/service-side-card";

/**
 * The whole page is static (like the content pages): a new or unlisted service waits for its full
 * page, and after a cache tag expires (theme, menus, banners, FAQs…) the page is rebuilt as a whole
 * instead of a fallback shell that would read `params` outside <Suspense> and answer 500.
 */
export const ensureStatic = "navigation";

export async function generateStaticParams() {
  return (await getCatalog()).map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/services/[slug]">, parent: ResolvingMetadata): Promise<Metadata> {
  const { slug } = await params;
  const [service, locale] = await Promise.all([getCatalogService(slug), getLocale()]);
  if (!service) return {};
  // Website → SEO & city pages (P8-T07): published search texts and share image, else the service's own.
  const seo = await getServiceSeo(service.slug, locale);
  return {
    title: seo.title || localized(service.name, locale),
    description: seo.description || localized(service.description, locale),
    alternates: seoAlternates(locale, `/services/${service.slug}`),
    // The layout's share settings stay (site name, locale); only the image changes.
    ...(seo.imageId ? { openGraph: { ...(await parent).openGraph, images: [`/api/files/${seo.imageId}`] } } : {}),
  };
}

/** Service page (P2-T04, FR-C-23): description, common issues, inspection fee, the rate card and its FAQs (AC-T12). */
export default async function ServicePage({ params }: PageProps<"/[locale]/services/[slug]">) {
  const { slug } = await params;
  const [service, catalog, t, locale] = await Promise.all([getCatalogService(slug), getCatalog(), getDictionary(), getLocale()]);
  if (!service) notFound();
  const others = catalog.filter((s) => s.slug !== service.slug);
  const [faqs, site, settings] = await Promise.all([getFaqs("service", locale, service.id), getSiteSettings(locale), getPublicSettings()]);
  const name = localized(service.name, locale);
  const jsonLd = serviceGraph({
    siteUrl,
    locale,
    business: { name: t.common.appName, phone: settings.support.phone ?? "", address: site.address, cities: CITIES.map((c) => c[locale]) },
    service: { name, description: localized(service.description, locale), feeRupees: service.inspectionFeePaise / 100, path: `/services/${service.slug}` },
    city: null,
    crumbs: [
      { name: t.nav.home, path: "" },
      { name, path: `/services/${service.slug}` },
    ],
    faqs: faqs.map((f) => ({ q: f.q, a: f.text })),
  });

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-6 md:py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <ServiceViewed service={service.slug} />
      <Link
        href={`/${locale}/services`}
        className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t.nav.services}
      </Link>

      <div className="mt-2 grid grid-cols-1 gap-6 md:grid-cols-[1.5fr_1fr] lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-x-8">
        <div className="space-y-6">
          <section>
            <div className="flex items-center gap-4">
              <span className="grid size-16 shrink-0 place-items-center rounded-(--radius-lg) bg-navy-50">
                <ServiceIcon icon={service.icon} className="size-11" />
              </span>
              <div>
                <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{localized(service.name, locale)}</h1>
                {service.featuredLabel ? (
                  <p className="mt-1 inline-block rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-on-accent">
                    {localized(service.featuredLabel, locale)}
                  </p>
                ) : null}
              </div>
            </div>
            <p className="mt-4 max-w-3xl text-lg">{localized(service.description, locale)}</p>
            <p className="mt-4 flex gap-2 rounded-md bg-blue-50 p-3 text-sm text-ink">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-blue-600" />
              {isScrap(service) ? t.scrap.pageNote : t.services.pageNote}
            </p>
          </section>

          <CommonIssues service={service} locale={locale} title={isScrap(service) ? t.scrap.whatWeTake : t.services.commonIssuesTitle} />

          <ServiceRates service={service} t={t} locale={locale} />

          <FaqList title={t.services.faqTitle} items={faqs} />

          {/* P8-T07: every city page is reachable by a link. */}
          <section aria-labelledby="cities-title" data-testid="service-cities">
            <h2 id="cities-title" className="mb-3 text-lg font-semibold">
              {fmt(t.services.inCitiesTitle, { service: name })}
            </h2>
            <ul className="flex flex-wrap gap-2">
              {CITIES.map((c) => (
                <li key={c.key}>
                  <Link
                    href={`/${locale}${cityPagePath(c.key, service.slug)}`}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-navy-700"
                  >
                    <MapPin aria-hidden="true" className="size-4 text-navy-700" />
                    {c[locale]}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <ServiceSideCard service={service} locale={locale} t={t} />
      </div>

      {others.length > 0 ? (
        <section className="mt-6">
          <h2 className="mb-3 text-lg font-semibold">{t.services.otherServices}</h2>
          <ul className="flex flex-wrap gap-2">
            {others.map((s) => (
              <li key={s.slug}>
                <Link
                  href={`/${locale}/services/${s.slug}`}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-surface py-1.5 pr-4 pl-2 text-sm font-medium hover:border-navy-700"
                >
                  <ServiceIcon icon={s.icon} className="size-6" />
                  {localized(s.name, locale)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
