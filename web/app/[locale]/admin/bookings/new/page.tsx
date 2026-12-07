import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { getCatalog } from "@/lib/catalog/cached";
import { listActiveAreas } from "@/lib/data/areas";
import { getSetting } from "@/lib/data/settings";
import { labelledBookableDays } from "@/lib/booking/days";
import { AssistedBookingForm } from "@/components/admin/assisted-booking-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.nb.title} · ${t.admin.title}` };
}

/** Assisted (phone / WhatsApp / walk-in) booking by staff (P2-T14, 06-module-booking §11). */
export default async function AdminNewBookingPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  await requirePermission("booking.create_assisted", locale);
  const [services, areas, enabled] = await Promise.all([getCatalog(), listActiveAreas(), getSetting("slots_enabled")]);
  const days = labelledBookableDays(enabled, { locale, today: t.book.today, tomorrow: t.book.tomorrow });
  const cities = [...new Set(areas.map((a) => a.city))].sort();

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/bookings`} className="inline-flex items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t.admin.nb.back}
      </Link>
      <h1 className="text-2xl font-bold">{t.admin.nb.title}</h1>
      <AssistedBookingForm
        locale={locale}
        services={services.map((s) => ({ id: s.id, name: s.name, commonIssues: s.commonIssues, inspectionFeePaise: s.inspectionFeePaise }))}
        cities={cities}
        days={days}
        t={t.admin.nb}
        tPicker={t.book}
        slotLabels={t.slots}
        statusLabels={t.status}
        te={t.errors}
      />
    </div>
  );
}
