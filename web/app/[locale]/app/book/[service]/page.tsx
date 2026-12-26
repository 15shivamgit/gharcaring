import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { getCatalogService } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { ServiceIcon } from "@/components/shared/service-icon";
import { ServiceRates } from "@/components/shared/buy-rates";
import { feeLabel } from "@/lib/catalog/fee";
import { WizardHeader } from "@/components/booking/wizard-header";
import { ProblemStep } from "@/components/booking/problem-step";
import { StepViewed } from "@/components/booking/step-viewed";
import { LeadForm } from "@/components/leads/lead-form";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/book/[service]">): Promise<Metadata> {
  const { service: slug } = await params;
  const [service, t, locale] = await Promise.all([getCatalogService(slug), getDictionary(), getLocale()]);
  return service ? { title: fmt(t.book.title, { service: localized(service.name, locale) }) } : {};
}

/** Booking wizard, step 1: the problem (P2-T05, 08-screens `/app/book/[service]`). */
export default async function BookProblemPage({ params }: PageProps<"/[locale]/app/book/[service]">) {
  const { service: slug } = await params;
  const [service, t, locale] = await Promise.all([getCatalogService(slug), getDictionary(), getLocale()]);
  if (!service) notFound();
  const name = localized(service.name, locale);
  // "Usual repair prices": inside the form on phones (between the issues and the note); from lg in the
  // sidebar under "Need help?", open, so the sidebar isn't an empty block beside the long form. Two
  // copies, one per breakpoint (the hidden one is display:none), each with its own heading id.
  const hasRates = (service.kind === "scrap" ? service.buyRates.length : service.rateCard.length) > 0;
  const rates = hasRates
    ? (where: "form" | "side") => (
        <details className="group rounded-(--radius-lg) border border-border bg-surface" open={where === "side"}>
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 font-semibold [&::-webkit-details-marker]:hidden">
            {t.book.ratesToggle}
            <ChevronDown aria-hidden="true" className="size-5 transition-transform group-open:rotate-180" />
          </summary>
          <div className="border-t border-border p-4">
            <ServiceRates service={service} t={t} locale={locale} titleId={where === "side" ? "rates-side-title" : undefined} />
          </div>
        </details>
      )
    : null;

  return (
    <div className="space-y-6">
      <StepViewed step={1} service={service.slug} />
      <WizardHeader title={fmt(t.book.title, { service: name })} step={1} backHref={`/${locale}/app`} t={t} />

      {/* From lg: the problem form on the left; the service, "Need help?" and the usual prices on the right (phones: service, form with the prices, help; flex gap, so the display:none copy adds no space). */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_auto_1fr] lg:items-start lg:gap-x-6 lg:gap-y-4">
        <div className="flex items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:col-start-2 lg:row-start-1">
          <ServiceIcon icon={service.icon} className="size-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{name}</p>
            <p className="text-sm text-ink-muted">
              {t.common.inspectionFee}: <span className="font-semibold text-ink">{feeLabel(service, locale, t.scrap.freePickup)}</span>
            </p>
          </div>
        </div>

        <div className="min-w-0 lg:col-start-1 lg:row-span-3 lg:row-start-1">
          <ProblemStep
            service={service.slug}
            issues={service.commonIssues.map((issue) => ({ value: issue.en, label: localized(issue, locale) }))}
            nextHref={`/${locale}/app/book/${service.slug}/address`}
            t={t.book}
            rates={rates ? <div className="lg:hidden">{rates("form")}</div> : null}
          />
        </div>

        {/* AC-T23: stuck? Ask for a call back (→ Leads, with this service). */}
        <details className="group rounded-(--radius-lg) border border-border bg-surface lg:col-start-2 lg:row-start-2" data-testid="booking-help">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-4 font-semibold [&::-webkit-details-marker]:hidden">
            {t.leads.helpTitle}
            <ChevronDown aria-hidden="true" className="size-5 transition-transform group-open:rotate-180" />
          </summary>
          <div className="space-y-3 border-t border-border p-4">
            <p className="text-sm text-ink-muted">{t.leads.callbackBody}</p>
            <LeadForm form="callback" source="booking_help" service={service.slug} locale={locale} t={t.leads} />
          </div>
        </details>

        {rates ? <div className="hidden min-w-0 lg:col-start-2 lg:row-start-3 lg:block">{rates("side")}</div> : null}
      </div>
    </div>
  );
}
