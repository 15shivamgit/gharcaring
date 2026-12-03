import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { listOwnAddresses } from "@/lib/data/addresses";
import { getSetting } from "@/lib/data/settings";
import { getCatalogService } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { bookableDays } from "@/lib/booking/days";
import { addDays } from "@/lib/bookings/slots";
import { formatDayIST, todayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { WizardHeader } from "@/components/booking/wizard-header";
import { StepViewed } from "@/components/booking/step-viewed";
import { SlotStep } from "@/components/booking/slot-step";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/book/[service]/slot">): Promise<Metadata> {
  const { service: slug } = await params;
  const [service, t, locale] = await Promise.all([getCatalogService(slug), getDictionary(), getLocale()]);
  return service ? { title: fmt(t.book.title, { service: localized(service.name, locale) }) } : {};
}

/** Booking wizard, step 3: when + review + confirm (P2-T06). Availability is computed now, in IST. */
export default async function BookSlotPage({ params }: PageProps<"/[locale]/app/book/[service]/slot">) {
  const { service: slug } = await params;
  const [service, t, locale] = await Promise.all([getCatalogService(slug), getDictionary(), getLocale()]);
  if (!service) notFound();
  const session = await requireRole("customer", locale);
  const [addresses, enabled] = await Promise.all([listOwnAddresses(session.actor), getSetting("slots_enabled")]);

  const now = new Date();
  const today = todayIST(now);
  const dayLabel = (date: string) =>
    date === today ? t.book.today : date === addDays(today, 1) ? t.book.tomorrow : formatDayIST(date, locale);
  const base = `/${locale}/app/book/${service.slug}`;
  const name = localized(service.name, locale);

  return (
    <div className="space-y-6">
      <StepViewed step={3} service={service.slug} />
      <WizardHeader title={fmt(t.book.title, { service: name })} step={3} backHref={`${base}/address`} t={t} />
      <SlotStep
        service={{ id: service.id, slug: service.slug, name, fee: formatINR(service.inspectionFeePaise, locale) }}
        days={bookableDays(enabled, now).map((d) => ({ ...d, label: dayLabel(d.date) }))}
        slotLabels={t.slots}
        issueLabels={Object.fromEntries(service.commonIssues.map((i) => [i.en, localized(i, locale)]))}
        addresses={addresses.map(({ id, label, line1, area, city, pincode, isDefault }) => ({ id, label, line1, area, city, pincode, isDefault }))}
        hrefs={{ stepOne: base, stepTwo: `${base}/address`, bookings: `/${locale}/app/bookings`, detail: `/${locale}/app/bookings` }}
        locale={locale}
        t={t.book}
        te={t.errors}
        feeLabel={t.common.inspectionFee}
      />
    </div>
  );
}
