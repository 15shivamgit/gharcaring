import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CalendarClock, CheckCircle2, MapPin, Search } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { isAppError } from "@/lib/errors";
import { formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { ServiceIcon } from "@/components/shared/service-icon";
import { StatusChip } from "@/components/shared/status-chip";
import { FormMessage } from "@/components/auth/form-message";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.app.bookingsTitle };
}

async function load(actor: Parameters<typeof getBookingForCustomer>[0], id: string) {
  try {
    return await getBookingForCustomer(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }
}

/**
 * Booking detail — first version (P2-T06: where the wizard lands, with the success message).
 * P2-T07 adds the timeline, OTP, cancel and reschedule.
 */
export default async function BookingDetailPage({ params, searchParams }: PageProps<"/[locale]/app/bookings/[id]">) {
  const [{ id }, query, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  const booking = await load(session.actor, id);
  const name = locale === "hi" ? booking.category.nameHi : booking.category.nameEn;
  const a = booking.addressSnapshot;

  return (
    <div className="space-y-5">
      <Link
        href={`/${locale}/app/bookings`}
        className="inline-flex items-center gap-1 text-sm font-medium text-navy-700 hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        {t.book.myBookings}
      </Link>

      {query.booked === "1" ? (
        <div className="space-y-2">
          <p role="status" className="flex items-start gap-2 rounded-[var(--radius-md)] bg-green-50 p-3 font-semibold text-green-700">
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            {t.book.booked}
          </p>
          {query.photos === "failed" ? <FormMessage tone="error">{t.book.bookedPhotosFailed}</FormMessage> : null}
        </div>
      ) : null}

      <header className="flex items-center gap-3">
        <ServiceIcon icon={booking.category.icon} className="size-12 shrink-0" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold">{name}</h1>
          <p className="text-sm text-ink-muted">
            {t.book.detailCode}: <span className="font-semibold text-ink tabular-nums">{booking.code}</span>
          </p>
        </div>
        <StatusChip status={booking.status} label={t.status[booking.status]} />
      </header>

      {booking.status === "pending" ? (
        <p className="flex items-center gap-2 rounded-[var(--radius-md)] bg-navy-50 p-3 text-sm text-navy-700">
          <Search aria-hidden="true" className="size-4 shrink-0" />
          {t.book.detailFinding}
        </p>
      ) : null}

      <dl className="space-y-3 rounded-[var(--radius-lg)] border border-border bg-surface p-4 text-sm">
        <div className="flex gap-2">
          <CalendarClock aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-navy-700" />
          <div>
            <dt className="text-ink-muted">{t.book.summaryWhen}</dt>
            <dd className="font-medium">
              {formatDayIST(booking.scheduledDate, locale)} · {t.slots[booking.timeSlot]}
            </dd>
          </div>
        </div>
        <div className="flex gap-2">
          <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-navy-700" />
          <div>
            <dt className="text-ink-muted">{t.book.summaryAddress}</dt>
            <dd className="font-medium">
              {a.line1}, {a.area}, {a.city} {a.pincode}
            </dd>
          </div>
        </div>
        <div>
          <dt className="text-ink-muted">{t.book.summaryProblem}</dt>
          <dd className="font-medium">{[...booking.issueTags, booking.issueNote].filter(Boolean).join(" · ") || "—"}</dd>
        </div>
        <div className="flex items-baseline justify-between border-t border-border pt-3">
          <dt className="font-semibold">{t.book.detailFee}</dt>
          <dd className="text-base font-bold">{formatINR(booking.inspectionFeePaise, locale)}</dd>
        </div>
      </dl>

      {booking.photos.length > 0 ? (
        <section className="space-y-2">
          <h2 className="font-semibold">{t.book.detailPhotos}</h2>
          <ul className="grid grid-cols-3 gap-3">
            {booking.photos.map((p, i) => (
              <li key={p.id} className="aspect-square overflow-hidden rounded-[var(--radius-md)] border border-border bg-navy-50">
                {/* Private, session-checked file route: not optimisable by next/image. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/files/${p.fileId}`}
                  alt={`${t.book.detailPhotos} ${i + 1}`}
                  loading="lazy"
                  className="size-full object-cover"
                  data-testid="booking-photo"
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
