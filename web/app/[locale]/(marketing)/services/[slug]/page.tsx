import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, ChevronDown, Info } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getCatalog, getCatalogService } from "@/lib/catalog/cached";
import { getFaqs } from "@/lib/cms/cached";
import { Markdown } from "@/components/cms/markdown";
import { localized } from "@/lib/catalog/model";
import { formatINR } from "@/lib/utils/money";
import { ServiceIcon } from "@/components/shared/service-icon";
import { PriceRow } from "@/components/shared/price-row";
import { RateCard } from "@/components/shared/rate-card";
import { Card } from "@/components/ui/card";
import { ServiceViewed } from "@/components/booking/step-viewed";
import { LeadForm } from "@/components/leads/lead-form";

/**
 * The whole page is static (like the content pages): a new or unlisted service waits for its full
 * page, and after a cache tag expires (theme, menus, banners, FAQs…) the page is rebuilt as a whole
 * instead of a fallback shell that would read `params` outside <Suspense> and answer 500.
 */
export const ensureStatic = "navigation";

export async function generateStaticParams() {
  return (await getCatalog()).map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: PageProps<"/[locale]/services/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const [service, locale] = await Promise.all([getCatalogService(slug), getLocale()]);
  if (!service) return {};
  return { title: localized(service.name, locale), description: localized(service.description, locale) };
}

/** Service page (P2-T04, FR-C-23): description, common issues, inspection fee, the rate card and its FAQs (AC-T12). */
export default async function ServicePage({ params }: PageProps<"/[locale]/services/[slug]">) {
  const { slug } = await params;
  const [service, catalog, t, locale] = await Promise.all([getCatalogService(slug), getCatalog(), getDictionary(), getLocale()]);
  if (!service) notFound();
  const others = catalog.filter((s) => s.slug !== service.slug);
  const faqs = await getFaqs("service", locale, service.id);

  return (
    <div className="mx-auto max-w-280 px-4 py-6 md:px-6 md:py-10">
      <ServiceViewed service={service.slug} />
      <Link
        href={`/${locale}#services`}
        className="inline-flex items-center gap-1 text-sm font-medium text-navy-700 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t.nav.services}
      </Link>

      <div className="mt-4 grid gap-6 md:grid-cols-[1.5fr_1fr]">
        <div className="space-y-8">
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
            <p className="mt-5 text-lg">{localized(service.description, locale)}</p>
            <p className="mt-4 flex gap-2 rounded-md bg-blue-50 p-3 text-sm text-ink">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-blue-600" />
              {t.services.pageNote}
            </p>
          </section>

          {service.commonIssues.length > 0 ? (
            <section aria-labelledby="issues-title">
              <h2 id="issues-title" className="mb-3 text-lg font-semibold">
                {t.services.commonIssuesTitle}
              </h2>
              <ul className="flex flex-wrap gap-2">
                {service.commonIssues.map((issue) => (
                  <li
                    key={issue.en}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1.5 text-sm"
                  >
                    <Check aria-hidden="true" className="size-4 text-green-700" />
                    {localized(issue, locale)}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <RateCard items={service.rateCard} t={t} locale={locale} />

          {faqs.length > 0 ? (
            <section aria-labelledby="faq-title" data-testid="service-faqs">
              <h2 id="faq-title" className="mb-3 text-lg font-semibold">
                {t.services.faqTitle}
              </h2>
              <div className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
                {faqs.map((item) => (
                  <details key={item.id} className="group">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 font-medium [&::-webkit-details-marker]:hidden">
                      {item.q}
                      <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-navy-700 transition-transform group-open:rotate-180" />
                    </summary>
                    <Markdown source={item.a} className="px-4 pb-4 text-ink-muted" />
                  </details>
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <Card className="h-fit space-y-4 md:sticky md:top-24">
          <PriceRow label={t.common.inspectionFee} amount={formatINR(service.inspectionFeePaise, locale)} emphasis />
          <div className="rounded-md bg-orange-50 p-4">
            <p className="font-semibold">{t.services.bookingSoonTitle}</p>
            <p className="mt-1 text-sm text-ink-muted">{t.services.bookingSoonBody}</p>
          </div>
          {/* AC-T23: a call-back request → Leads, with this service. */}
          <details className="group rounded-md border border-border" data-testid="callback">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 font-semibold [&::-webkit-details-marker]:hidden">
              {t.leads.callbackTitle}
              <ChevronDown aria-hidden="true" className="size-5 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-3 border-t border-border p-4">
              <p className="text-sm text-ink-muted">{t.leads.callbackBody}</p>
              <LeadForm form="callback" source="service_page" service={service.slug} locale={locale} t={t.leads} />
            </div>
          </details>
        </Card>
      </div>

      {others.length > 0 ? (
        <section className="mt-10">
          <h2 className="mb-3 text-lg font-semibold">{t.services.otherServices}</h2>
          <ul className="flex flex-wrap gap-2">
            {others.map((s) => (
              <li key={s.slug}>
                <Link
                  href={`/${locale}/services/${s.slug}`}
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-surface py-1.5 pr-4 pl-2 text-sm font-medium hover:border-navy-700"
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
