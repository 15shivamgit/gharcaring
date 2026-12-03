import { notFound } from "next/navigation";
import { MapPin } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { getCatalogService } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { ButtonLink } from "@/components/shared/button-link";
import { EmptyState } from "@/components/shared/empty-state";
import { WizardHeader } from "@/components/booking/wizard-header";
import { StepViewed } from "@/components/booking/step-viewed";
import { DraftSummary } from "@/components/booking/draft-summary";

/** Wizard step 2 — placeholder until P2-T06 adds address + slot selection. */
export default async function BookAddressPage({ params }: PageProps<"/[locale]/app/book/[service]/address">) {
  const { service: slug } = await params;
  const [service, t, locale] = await Promise.all([getCatalogService(slug), getDictionary(), getLocale()]);
  if (!service) notFound();
  const stepOne = `/${locale}/app/book/${service.slug}`;

  return (
    <div className="space-y-6">
      <StepViewed step={2} service={service.slug} />
      <WizardHeader title={fmt(t.book.title, { service: localized(service.name, locale) })} step={2} backHref={stepOne} t={t} />
      <section className="space-y-3 rounded-[var(--radius-lg)] border border-border bg-surface p-4">
        <DraftSummary
          service={service.slug}
          labels={Object.fromEntries(service.commonIssues.map((i) => [i.en, localized(i, locale)]))}
          t={t.book}
        />
        <ButtonLink href={stepOne} variant="light" size="sm">
          {t.book.editProblem}
        </ButtonLink>
      </section>
      <EmptyState icon={MapPin} title={t.book.addressTitle} body={t.book.addressSoon} />
    </div>
  );
}
