import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { listOwnAddresses } from "@/lib/data/addresses";
import { owedLateFeeOf } from "@/lib/data/refunds";
import { getSetting } from "@/lib/data/settings";
import { fullSlotsByCity } from "@/lib/data/slot-capacity";
import { usablePlansForService } from "@/lib/data/plan-visits";
import { getCatalogService } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { labelledBookableDays } from "@/lib/booking/days";
import { formatINR } from "@/lib/utils/money";
import { feeLabel } from "@/lib/catalog/fee";
import { WizardHeader } from "@/components/booking/wizard-header";
import { SlotStep } from "@/components/booking/slot-step";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/book/[service]/slot">): Promise<Metadata> {
  const { service: slug } = await params;
  const [service, t, locale] = await Promise.all([getCatalogService(slug), getDictionary(), getLocale()]);
  return service ? { title: fmt(t.book.title, { service: localized(service.name, locale) }) } : {};
}

/** Booking wizard, step 3: when + review + confirm (P2-T06). Availability is computed now, in IST; Full slots per city (P9-T04). */
export default async function BookSlotPage({ params }: PageProps<"/[locale]/app/book/[service]/slot">) {
  const { service: slug } = await params;
  const [service, t, locale] = await Promise.all([getCatalogService(slug), getDictionary(), getLocale()]);
  if (!service) notFound();
  const session = await requireRole("customer", locale);
  const [addresses, enabled, carryToNext] = await Promise.all([
    listOwnAddresses(session.actor),
    getSetting("slots_enabled"),
    getSetting("late_cancel_fee_next_booking"),
  ]);
  // P7-T08 (06 §7): unpaid late-cancel fees ride on this booking — say so before Confirm.
  // A scrap pickup never carries late-cancel fees (06 §16).
  const owed = carryToNext && service.kind !== "scrap" ? await owedLateFeeOf(session.actor) : null;
  const days = labelledBookableDays(enabled, { locale, today: t.book.today, tomorrow: t.book.tomorrow });
  // P9-T04 (06 §3.2): Full slots for each city the customer has an address in (empty while the setting is off).
  const [fullByCity, planByAddress] = await Promise.all([
    fullSlotsByCity(session.actor, {
      cities: addresses.map((a) => a.city),
      categoryId: service.id,
      dates: days.map((d) => d.date),
      slots: enabled,
    }),
    // P9-T09 (06 §18.3): a usable plan at the chosen home makes the visit fee ₹0 (repairs only).
    service.kind === "repair" ? usablePlansForService(session.actor, service.id) : {},
  ]);

  const base = `/${locale}/app/book/${service.slug}`;
  const name = localized(service.name, locale);

  return (
    <div className="space-y-6">
      <WizardHeader title={fmt(t.book.title, { service: name })} step={3} backHref={`${base}/address`} t={t} />
      <SlotStep
        service={{ id: service.id, slug: service.slug, name, fee: feeLabel(service, locale, t.scrap.freePickup), feePaise: service.kind === "scrap" ? 0 : service.inspectionFeePaise }}
        days={days}
        fullByCity={fullByCity}
        planByAddress={planByAddress}
        slotLabels={t.slots}
        issueLabels={Object.fromEntries(service.commonIssues.map((i) => [i.en, localized(i, locale)]))}
        addresses={addresses.map(({ id, label, line1, area, city, pincode, isDefault }) => ({ id, label, line1, area, city, pincode, isDefault }))}
        hrefs={{ stepOne: base, stepTwo: `${base}/address`, bookings: `/${locale}/app/bookings`, detail: `/${locale}/app/bookings` }}
        locale={locale}
        t={t.book}
        te={t.errors}
        feeLabel={t.common.inspectionFee}
        tc={service.kind === "scrap" ? null : t.coupon}
        carriedNote={owed && owed.totalPaise > 0 ? fmt(t.book.carriedFee, { fee: formatINR(owed.totalPaise, locale) }) : null}
      />
    </div>
  );
}
