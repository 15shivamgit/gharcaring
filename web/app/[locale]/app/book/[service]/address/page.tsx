import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { listOwnAddresses } from "@/lib/data/addresses";
import { listActiveAreas } from "@/lib/data/areas";
import { addressServed } from "@/lib/areas/rules";
import { getCatalogService } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { WizardHeader } from "@/components/booking/wizard-header";
import { StepViewed } from "@/components/booking/step-viewed";
import { DraftSummary } from "@/components/booking/draft-summary";
import { AddressStep } from "@/components/booking/address-step";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/book/[service]/address">): Promise<Metadata> {
  const { service: slug } = await params;
  const [service, t, locale] = await Promise.all([getCatalogService(slug), getDictionary(), getLocale()]);
  return service ? { title: fmt(t.book.title, { service: localized(service.name, locale) }) } : {};
}

/** Booking wizard, step 2: where (P2-T06). */
export default async function BookAddressPage({ params }: PageProps<"/[locale]/app/book/[service]/address">) {
  const { service: slug } = await params;
  const [service, t, locale] = await Promise.all([getCatalogService(slug), getDictionary(), getLocale()]);
  if (!service) notFound();
  const session = await requireRole("customer", locale);
  const [addresses, areas] = await Promise.all([listOwnAddresses(session.actor), listActiveAreas()]);
  const base = `/${locale}/app/book/${service.slug}`;

  return (
    <div className="space-y-6">
      <StepViewed step={2} service={service.slug} />
      <WizardHeader title={fmt(t.book.title, { service: localized(service.name, locale) })} step={2} backHref={base} t={t} />
      {/* From lg: the address choice on the left, what you asked for on the right (same order on phones). */}
      <div className="space-y-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-6 lg:space-y-0">
        <section className="flex items-start justify-between gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:col-start-2 lg:row-start-1">
          <DraftSummary
            service={service.slug}
            labels={Object.fromEntries(service.commonIssues.map((i) => [i.en, localized(i, locale)]))}
            t={t.book}
          />
          <Link href={base} className="text-sm font-semibold text-navy-700 hover:underline">
            {t.book.edit}
          </Link>
        </section>
        <div className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <AddressStep
            service={service.slug}
            addresses={addresses.map(({ id, label, line1, area, city, pincode, isDefault, lat, lng, locationUnconfirmed }) => ({
              id,
              label,
              line1,
              area,
              city,
              pincode,
              isDefault,
              pinned: lat !== null && lng !== null,
              unconfirmed: locationUnconfirmed,
              served: addressServed({ lat, lng, city }, areas),
            }))}
            addNewHref={`/${locale}/app/addresses/new?next=${encodeURIComponent(`${base}/address`)}`}
            editHref={`/${locale}/app/addresses/{id}/edit?next=${encodeURIComponent(`${base}/address`)}`}
            needPin={t.errors.LOCATION_REQUIRED}
            outsideArea={t.errors.AREA_NOT_SERVICEABLE}
            stepOneHref={base}
            nextHref={`${base}/slot`}
            locale={locale}
            t={t.book}
            ta={t.addresses}
          />
        </div>
      </div>
    </div>
  );
}
