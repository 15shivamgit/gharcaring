import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { getCatalog } from "@/lib/catalog/cached";
import { listActiveAreas } from "@/lib/data/areas";
import { getSetting } from "@/lib/data/settings";
import { labelledBookableDays } from "@/lib/booking/days";
import { AssistedBookingForm, type AssistedPrefill } from "@/components/admin/assisted-booking-form";
import { leadPrefill } from "@/lib/data/admin-leads";
import { getCustomerForAdmin } from "@/lib/data/admin-customers";
import { hasPermission } from "@/lib/auth/permissions";
import { isAppError } from "@/lib/errors";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.nb.title} · ${t.admin.title}` };
}

/**
 * Assisted (phone / WhatsApp / walk-in) booking by staff (P2-T14, 06-module-booking §11).
 * `?customer=<id>` (a customer's profile, AC-T05) fills in their number; `?lead=<id>` (a lead's
 * "Create phone booking", AC-T23) its number, name, service, city and message, and the booking marks
 * the lead converted. A customer or lead this staff member can't see (or a closed lead) is ignored.
 */
export default async function AdminNewBookingPage({ searchParams }: PageProps<"/[locale]/admin/bookings/new">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("booking.create_assisted", locale);
  const initial = await prefill(session.actor, raw);
  const [services, areas, enabled, maintenance] = await Promise.all([getCatalog(), listActiveAreas(), getSetting("slots_enabled"), getSetting("maintenance_mode")]);
  const days = labelledBookableDays(enabled, { locale, today: t.book.today, tomorrow: t.book.tomorrow });
  const cities = [...new Set(areas.map((a) => a.city))].sort();

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href={`/${locale}/admin/bookings`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t.admin.nb.back}
      </Link>
      <h1 className="text-2xl font-bold">{t.admin.nb.title}</h1>
      {/* Maintenance (AC-T07): customers can't book, phone bookings still work. */}
      {maintenance ? (
        <p role="status" className="rounded-md bg-amber-100 p-3 text-sm font-semibold text-amber-800" data-testid="nb-maintenance">
          {t.admin.nb.maintenanceOn}
        </p>
      ) : null}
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
        initial={initial}
      />
    </div>
  );
}

async function prefill(actor: Parameters<typeof getCustomerForAdmin>[0], raw: Record<string, string | string[] | undefined>): Promise<AssistedPrefill | undefined> {
  if (typeof raw.lead === "string") {
    const lead = await leadPrefill(actor, raw.lead);
    return lead ? { phone: lead.phone, fullName: lead.name, serviceId: lead.serviceId, note: lead.message, city: lead.city, leadId: lead.leadId } : undefined;
  }
  if (typeof raw.customer === "string") {
    const phone = await customerPhone(actor, raw.customer);
    return phone ? { phone } : undefined;
  }
  return undefined;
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
