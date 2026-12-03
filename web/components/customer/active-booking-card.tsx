import Link from "next/link";
import { CalendarClock, ChevronRight } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import type { BookingListItem } from "@/lib/data/bookings";
import { formatDayIST } from "@/lib/utils/dates";
import { ServiceIcon } from "@/components/shared/service-icon";
import { StatusChip } from "@/components/shared/status-chip";

/** Pinned on the customer home while a booking is still open (08-screens "Customer — Home"). */
export function ActiveBookingCard({ booking, t, locale }: { booking: BookingListItem; t: Messages; locale: Locale }) {
  const name = locale === "hi" ? booking.category.nameHi : booking.category.nameEn;
  return (
    <section aria-label={t.app.activeBookingTitle}>
      {/* The booking detail page arrives in P2-T07; until then the card opens the list. */}
      <Link
        href={`/${locale}/app/bookings`}
        className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-navy-100 bg-navy-50 p-4 transition-colors hover:border-navy-700"
        data-testid="active-booking"
      >
        <ServiceIcon icon={booking.category.icon} className="size-11 shrink-0" />
        <span className="min-w-0 flex-1 space-y-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{name}</span>
            <StatusChip status={booking.status} label={t.status[booking.status]} />
          </span>
          <span className="flex items-center gap-1 text-sm text-ink-muted">
            <CalendarClock aria-hidden="true" className="size-4 shrink-0" />
            {formatDayIST(booking.scheduledDate, locale)} · {t.slots[booking.timeSlot]}
          </span>
          <span className="block text-xs text-ink-muted tabular-nums">{booking.code}</span>
        </span>
        <span className="flex items-center gap-0.5 text-sm font-semibold text-navy-700">
          <span className="sr-only md:not-sr-only">{t.app.viewBooking}</span>
          <ChevronRight aria-hidden="true" className="size-4" />
        </span>
      </Link>
    </section>
  );
}
