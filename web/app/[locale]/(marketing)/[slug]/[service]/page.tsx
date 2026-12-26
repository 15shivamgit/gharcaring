import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, MapPin } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { getCatalog, getCatalogService } from "@/lib/catalog/cached";
import { CITIES } from "@/lib/catalog/cities";
import { isScrap, localized } from "@/lib/catalog/model";
import { getCityPage, getFaqs, getSiteSettings } from "@/lib/cms/cached";
import { getPublicSettings } from "@/lib/settings/cached";
import { cityOf, cityPagePath } from "@/lib/cms/city-pages";
import { feeLabel } from "@/lib/catalog/fee";
import { jsonLdHtml } from "@/lib/utils/json-ld";
import { seoAlternates } from "@/lib/seo/alternates";
import { serviceGraph } from "@/lib/seo/structured-data";
import { siteUrl } from "@/lib/seo/site-url";
import { ServiceIcon } from "@/components/shared/service-icon";
import { ServiceRates } from "@/components/shared/buy-rates";
import { ServiceViewed } from "@/components/booking/step-viewed";
import { CommonIssues } from "@/components/marketing/common-issues";
import { FaqList } from "@/components/marketing/faq-list";
import { ServiceSideCard } from "@/components/marketing/service-side-card";

/*
 * City × service landing pages (P8-T07 + AC-T14, 09 §7.3): `/{locale}/{city}/{service}`. Next
 * allows one parameter name per level, so the city key sits in `[slug]` (the content pages' segment).
 * Texts come from Website → SEO & city pages once published; until then the code defaults show and
 * the page is `noindex` (and not in the sitemap).
 */

/** Static like the service pages: a cache tag that expires rebuilds the whole page (no fallback shell). */
export const ensureStatic = "navigation";

export async function generateStaticParams() {
  const services = await getCatalog();
  return CITIES.flatMap((c) => services.map((s) => ({ slug: c.key, service: s.slug })));
}

type Params = PageProps<"/[locale]/[slug]/[service]">["params"];

/** The city, the service and the page's texts in one language (null = 404). */
async function load(params: Params, locale: Locale, t: Messages) {
  const { slug, service: serviceSlug } = await params;
  const city = cityOf(slug);
  const service = city ? await getCatalogService(serviceSlug) : null;
  if (!city || !service) return null;
  const cms = await getCityPage(city.key, service.id, locale);
  const vars = { service: localized(service.name, locale), city: city[locale], fee: feeLabel(service, locale, t.scrap.freePickup) };
  return {
    city,
    service,
    vars,
    cms,
    title: cms?.title || fmt(t.cityPage.metaTitle, vars),
    description: cms?.description || fmt(t.cityPage.metaDescription, vars),
    intro: cms?.intro || fmt(t.cityPage.introDefault, vars),
  };
}

export async function generateMetadata({ params }: PageProps<"/[locale]/[slug]/[service]">): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const page = await load(params, locale, t);
  if (!page) return {};
  return {
    title: page.title,
    description: page.description,
    alternates: seoAlternates(locale, cityPagePath(page.city.key, page.service.slug)),
    // Code defaults only: near-identical across 36 pages, so kept out of search until published.
    ...(page.cms?.published ? {} : { robots: { index: false, follow: true } }),
  };
}

export default async function CityServicePage({ params }: PageProps<"/[locale]/[slug]/[service]">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const page = await load(params, locale, t);
  if (!page) notFound();
  const { city, service, vars, cms } = page;
  const [catalog, serviceFaqs, site, settings] = await Promise.all([getCatalog(), getFaqs("service", locale, service.id), getSiteSettings(locale), getPublicSettings()]);
  const costAnswer = fmt(t.cityPage.costA, vars);
  const faqs = [{ id: "cost", q: fmt(t.cityPage.costQ, vars), a: costAnswer, text: costAnswer }, ...serviceFaqs];
  const path = cityPagePath(city.key, service.slug);
  const jsonLd = serviceGraph({
    siteUrl,
    locale,
    business: { name: t.common.appName, phone: settings.support.phone ?? "", address: site.address, cities: CITIES.map((c) => c[locale]) },
    service: { name: vars.service, description: page.intro, feeRupees: service.inspectionFeePaise / 100, path },
    city: city[locale],
    crumbs: [
      { name: t.nav.home, path: "" },
      { name: vars.service, path: `/services/${service.slug}` },
      { name: city[locale], path },
    ],
    faqs: faqs.map((f) => ({ q: f.q, a: f.text })),
  });
  const otherServices = catalog.filter((s) => s.slug !== service.slug);
  const otherCities = CITIES.filter((c) => c.key !== city.key);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 md:px-6 md:py-8" data-testid="city-page">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <ServiceViewed service={service.slug} />
      <Link href={`/${locale}/services/${service.slug}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {vars.service}
      </Link>

      <div className="mt-2 grid grid-cols-1 gap-6 md:grid-cols-[1.5fr_1fr] lg:grid-cols-[minmax(0,1fr)_26rem] lg:gap-x-8">
        <div className="space-y-6">
          <section>
            <div className="flex items-center gap-4">
              <span className="grid size-16 shrink-0 place-items-center rounded-(--radius-lg) bg-navy-50">
                <ServiceIcon icon={service.icon} className="size-11" />
              </span>
              <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{fmt(t.cityPage.title, vars)}</h1>
            </div>
            <p className="mt-4 max-w-3xl text-lg whitespace-pre-line" data-testid="city-intro">
              {page.intro}
            </p>
          </section>

          {cms && cms.areas.length > 0 ? (
            <section aria-labelledby="areas-title" data-testid="city-areas">
              <h2 id="areas-title" className="mb-3 text-lg font-semibold">
                {fmt(t.cityPage.areasTitle, vars)}
              </h2>
              <ul className="flex flex-wrap gap-2">
                {cms.areas.map((area) => (
                  <li key={area} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-sm">
                    <MapPin aria-hidden="true" className="size-4 text-navy-700" />
                    {area}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <CommonIssues service={service} locale={locale} title={isScrap(service) ? t.scrap.whatWeTake : t.services.commonIssuesTitle} />
          <ServiceRates service={service} t={t} locale={locale} />
          <FaqList title={t.services.faqTitle} items={faqs} />
        </div>

        <ServiceSideCard service={service} locale={locale} t={t} />
      </div>

      <nav aria-label={fmt(t.cityPage.moreLabel, vars)} className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
        {otherServices.length > 0 ? (
          <LinkList
            title={fmt(t.cityPage.otherServicesTitle, vars)}
            links={otherServices.map((s) => ({ key: s.slug, href: `/${locale}${cityPagePath(city.key, s.slug)}`, label: localized(s.name, locale), icon: s.icon }))}
          />
        ) : null}
        <LinkList
          title={fmt(t.cityPage.otherCitiesTitle, vars)}
          links={otherCities.map((c) => ({ key: c.key, href: `/${locale}${cityPagePath(c.key, service.slug)}`, label: c[locale], icon: null }))}
        />
      </nav>
    </div>
  );
}

function LinkList({ title, links }: { title: string; links: { key: string; href: string; label: string; icon: string | null }[] }) {
  return (
    <section>
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      <ul className="flex flex-wrap gap-2">
        {links.map((l) => (
          <li key={l.key}>
            <Link
              href={l.href}
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border bg-surface py-1.5 pr-4 pl-2 text-sm font-medium hover:border-navy-700"
            >
              {l.icon ? <ServiceIcon icon={l.icon} className="size-6" /> : <MapPin aria-hidden="true" className="ml-1 size-4 text-navy-700" />}
              {l.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
