import Link from "next/link";
import { RotateCcw, ShieldCheck } from "lucide-react";
import type { BookingStatus } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import type { RevisitInfo } from "@/lib/data/warranty";
import { fmt } from "@/lib/i18n/format";
import { formatDayIST, todayIST } from "@/lib/utils/dates";
import { buttonVariants } from "@/components/ui/button";

/**
 * The warranty re-visit part of the customer's booking page (P8-T13, 06 §12):
 * - on a re-visit: "Free re-visit of GC…", then "Waiting for approval" or why it was rejected;
 * - on a repair with a re-visit: a link to it;
 * - on a repair still under warranty: "Same problem again? Request free re-visit".
 */
export function RevisitCard({
  bookingId,
  info,
  rejectedReason,
  statusLabels,
  locale,
  t,
}: {
  bookingId: string;
  info: RevisitInfo;
  /** This re-visit was rejected by staff: their reason. */
  rejectedReason: string | null;
  statusLabels: Record<BookingStatus, string>;
  locale: Locale;
  t: Messages["revisit"];
}) {
  const base = `/${locale}/app/bookings`;
  if (info.parent) {
    return (
      <section aria-label={t.badge} className="space-y-2 rounded-(--radius-lg) bg-green-50 p-4 text-sm" data-testid="revisit-banner">
        <p className="flex items-center gap-2 font-semibold text-green-700">
          <ShieldCheck aria-hidden="true" className="size-5 shrink-0" />
          <Link href={`${base}/${info.parent.id}`} className="hover:underline">
            {fmt(t.ofBooking, { code: info.parent.code })}
          </Link>
        </p>
        {info.waiting ? (
          <p className="text-ink" data-testid="revisit-waiting">
            {t.waiting}
          </p>
        ) : null}
        {rejectedReason ? (
          <p className="font-medium text-red-600" data-testid="revisit-rejected">
            {fmt(t.rejected, { reason: rejectedReason })}
          </p>
        ) : null}
      </section>
    );
  }
  if (info.revisit) {
    return (
      <p className="rounded-md bg-navy-50 p-3 text-sm" data-testid="revisit-link">
        <Link href={`${base}/${info.revisit.id}`} className="inline-flex min-h-6 items-center gap-1 font-medium text-navy-700 hover:underline">
          <RotateCcw aria-hidden="true" className="size-4" />
          {fmt(t.requested, { code: info.revisit.code })}
        </Link>{" "}
        · {info.revisit.waiting ? t.waitingShort : statusLabels[info.revisit.status]}
      </p>
    );
  }
  if (info.block || !info.endsAt) return null;
  return (
    <section aria-labelledby="revisit-title" className="flex flex-wrap items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="revisit-card">
      <RotateCcw aria-hidden="true" className="size-6 shrink-0 text-navy-700" />
      <div className="min-w-0 flex-1">
        <h2 id="revisit-title" className="font-semibold">
          {t.cardTitle}
        </h2>
        <p className="text-sm text-ink-muted">{fmt(t.cardBody, { date: formatDayIST(todayIST(info.endsAt), locale) })}</p>
      </div>
      <Link href={`${base}/${bookingId}/revisit`} className={buttonVariants({ variant: "outline", size: "sm" })}>
        {t.cardButton}
      </Link>
    </section>
  );
}
