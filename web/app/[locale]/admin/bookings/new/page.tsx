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
import { getCustomerForAdmin } from "@/lib/data/admin-customers";
import { hasPermission } from "@/lib/auth/permissions";
import { isAppError } from "@/lib/errors";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.nb.title} · ${t.admin.title}` };
}

/**
 * Assisted (phone / WhatsApp / walk-in) booking by staff (P2-T14, 06-module-booking §11).
 * `?customer=<id>` (a customer's profile, AC-T05) fills in their number; a customer this staff
 * member can't see is ignored.
 */
export default async function AdminNewBookingPage({ searchParams }: PageProps<"/[locale]/admin/bookings/new">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("booking.create_assisted", locale);
  const initialPhone = typeof raw.customer === "string" ? await customerPhone(session.actor, raw.customer) : undefined;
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
        initialPhone={initialPhone}
      />
    </div>
  );
}

/** The customer's 10-digit number, or undefined when they are missing or out of scope. */
async function customerPhone(actor: Parameters<typeof getCustomerForAdmin>[0], customerId: string): Promise<string | undefined> {
  if (!hasPermission(actor, "customer.view")) return undefined;
  try {
    return (await getCustomerForAdmin(actor, customerId)).phone.replace(/^\+91/, "");
  } catch (error) {
    if (isAppError(error)) return undefined;
    throw error;
  }
}
