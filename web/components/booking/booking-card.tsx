import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { BookingListItem } from "@/lib/data/bookings";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { formatDayIST } from "@/lib/utils/dates";
import { ServiceIcon } from "@/components/shared/service-icon";
import { StatusChip } from "@/components/shared/status-chip";
import { Skeleton } from "@/components/ui/skeleton";

/** One row in My bookings: service, code, when, status (P2-T07). */
export function BookingCard({ booking, href, locale, t }: { booking: BookingListItem; href: string; locale: Locale; t: Messages }) {
  const name = locale === "hi" ? booking.category.nameHi : booking.category.nameEn;
  return (
    <Link
      href={href}
      data-testid="booking-card"
      className="flex items-center gap-3 rounded-[var(--radius-lg)] border border-border bg-surface p-4 hover:border-navy-700"
    >
      <ServiceIcon icon={booking.category.icon} className="size-11 shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="truncate font-semibold">{name}</p>
          <StatusChip status={booking.status} label={t.status[booking.status]} />
        </div>
        <p className="text-sm text-ink-muted">
          {formatDayIST(booking.scheduledDate, locale)} · {t.slots[booking.timeSlot]}
        </p>
        <p className="text-xs text-ink-subtle tabular-nums">{booking.code}</p>
      </div>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-subtle" />
    </Link>
  );
}

export function BookingCardSkeleton() {
  return <Skeleton className="h-[92px] w-full rounded-[var(--radius-lg)]" />;
}
