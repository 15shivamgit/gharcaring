import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requireRole } from "@/lib/auth/guards";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { bookingHasComplaint } from "@/lib/data/complaints";
import { complaintBlock } from "@/lib/complaints/rules";
import { isAppError } from "@/lib/errors";
import { ServiceIcon } from "@/components/shared/service-icon";
import { ReportForm } from "@/components/complaints/report-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.complaints.title };
}

/**
 * Report a problem (P8-T03, FR-C-21, 06 §15): once per completed booking, up to 7 days after the
 * visit. Not completed, too late or already sent: why, and a link back.
 */
export default async function ReportPage({ params }: PageProps<"/[locale]/app/bookings/[id]/report">) {
  const [{ id }, t, locale] = await Promise.all([params, getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  let booking;
  try {
    booking = await getBookingForCustomer(session.actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
  const block = complaintBlock(booking, { exists: await bookingHasComplaint(booking.id) });
  const service = locale === "hi" ? booking.category.nameHi : booking.category.nameEn;
  const tc = t.complaints;
  const back = `/${locale}/app/bookings/${booking.id}`;

  return (
    <div className="space-y-5">
      <Link href={back} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {tc.backToBooking}
      </Link>

      <header className="flex items-center gap-3">
        <ServiceIcon icon={booking.category.icon} className="size-12 shrink-0" />
        <div className="min-w-0">
          <h1 className="text-xl font-bold">{tc.title}</h1>
          <p className="text-sm text-ink-muted tabular-nums">{fmt(tc.intro, { service, code: booking.code })}</p>
        </div>
      </header>

      {block ? (
        <p className="flex items-start gap-2 rounded-md bg-navy-50 p-3 text-sm text-navy-700" data-testid="report-blocked">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {tc.blocked[block]}
        </p>
      ) : (
        <ReportForm bookingId={booking.id} doneHref={back} t={tc} tb={t.book} te={t.errors} />
      )}
    </div>
  );
}
