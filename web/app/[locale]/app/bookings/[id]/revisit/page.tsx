import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Info, ShieldCheck } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { getRevisitInfo } from "@/lib/data/warranty";
import { getSetting } from "@/lib/data/settings";
import { labelledBookableDays } from "@/lib/booking/days";
import { isAppError } from "@/lib/errors";
import { ServiceIcon } from "@/components/shared/service-icon";
import { RevisitForm } from "@/components/booking/revisit-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.revisit.title };
}

/**
 * Request a free warranty re-visit (P8-T13, FR-C-25, 06 §12): for a completed repair, inside the
 * warranty days, once. Not eligible: why, and a link back.
 */
export default async function RevisitPage({ params }: PageProps<"/[locale]/app/bookings/[id]/revisit">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  let booking, info;
  try {
    [booking, info] = await Promise.all([getBookingForCustomer(session.actor, id), getRevisitInfo(session.actor, id)]);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const enabled = await getSetting("slots_enabled");
  const service = locale === "hi" ? booking.category.nameHi : booking.category.nameEn;
  const tr = t.revisit;
  const back = `/${locale}/app/bookings/${booking.id}`;

  return (
    <div className="space-y-5">
      <Link href={back} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {tr.backToBooking}
      </Link>

      <header className="flex items-center gap-3">
        <ServiceIcon icon={booking.category.icon} className="size-12 shrink-0" />
        <div className="min-w-0">
          <h1 className="text-xl font-bold">{tr.title}</h1>
          <p className="text-sm text-ink-muted tabular-nums">{fmt(tr.intro, { service, code: booking.code })}</p>
        </div>
      </header>

      {info.block ? (
        <p className="flex items-start gap-2 rounded-md bg-navy-50 p-3 text-sm text-navy-700" data-testid="revisit-blocked">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {tr.blocked[info.block]}
        </p>
      ) : (
        <>
          <p className="flex items-start gap-2 rounded-md bg-green-50 p-3 text-sm text-green-700">
            <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {tr.terms}
          </p>
          <RevisitForm
            bookingId={booking.id}
            bookingsHref={`/${locale}/app/bookings`}
            days={labelledBookableDays(enabled, { locale, today: t.book.today, tomorrow: t.book.tomorrow })}
            slotLabels={t.slots}
            t={tr}
            tb={t.book}
            te={t.errors}
          />
        </>
      )}
    </div>
  );
}
