"use client";

import { useMemo, useSyncExternalStore } from "react";
import { CalendarClock, MapPin, Phone, UserCheck } from "lucide-react";
import { parseSavedBookings, readSavedBookingsRaw, type SavedBooking } from "@/lib/offline/bookings";
import { parseStartCodes, readStartCodesRaw, type SavedStartCode } from "@/lib/booking/start-codes";
import { isFinal } from "@/lib/bookings/state";
import { timeSlots } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { formatDateTimeIST, formatDayIST } from "@/lib/utils/dates";
import { OtpDisplay } from "@/components/booking/otp-display";
import { StatusChip } from "@/components/shared/status-chip";
import { buttonVariants } from "@/components/ui/button";

export const RECENT_MAX = 5;

export type OfflineText = {
  offline: Messages["offline"];
  status: Messages["status"];
  slots: Messages["slots"];
  /** "Booking ID" */
  codeLabel: string;
  otpTitle: string;
  otpHelp: string;
  call: string;
  /** "Call {name}" */
  callLabel: string;
};

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

const slotOrder = (b: SavedBooking) => `${b.scheduledDate}${timeSlots.indexOf(b.timeSlot)}`;

/** Active bookings soonest first, each with its start code; the recent finished ones; codes with no saved booking. */
function offlineView(bookings: SavedBooking[], codes: SavedStartCode[]) {
  const active = bookings.filter((b) => !isFinal(b.status)).sort((a, b) => slotOrder(a).localeCompare(slotOrder(b)));
  const recent = bookings
    .filter((b) => isFinal(b.status))
    .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate))
    .slice(0, RECENT_MAX);
  const activeIds = new Set(active.map((b) => b.id));
  return {
    active: active.map((booking) => ({ booking, code: codes.find((c) => c.bookingId === booking.id)?.code ?? null })),
    recent,
    orphans: codes.filter((c) => !activeIds.has(c.bookingId)),
    savedAt: bookings[0]?.savedAt ?? null,
  };
}

/**
 * On the offline page: what the customer app kept on this phone (P6-T08, ADR-031, 08 §1.1) — the
 * active bookings with their start codes, the recent ones, when it was saved — and start codes
 * with no saved booking (P3-T11). Nothing on the server or when nothing is kept.
 */
export function OfflineBookings({ locale, t }: { locale: Locale; t: OfflineText }) {
  const rawBookings = useSyncExternalStore(subscribe, readSavedBookingsRaw, () => null);
  const rawCodes = useSyncExternalStore(subscribe, readStartCodesRaw, () => null);
  const view = useMemo(() => offlineView(parseSavedBookings(rawBookings), parseStartCodes(rawCodes)), [rawBookings, rawCodes]);
  const name = (b: SavedBooking) => (locale === "hi" ? b.nameHi : b.nameEn);
  if (view.active.length + view.recent.length + view.orphans.length === 0) return null;

  return (
    <div className="w-full max-w-sm space-y-5 text-left" data-testid="offline-saved">
      {view.active.length > 0 ? (
        <section aria-labelledby="offline-active" className="space-y-3">
          <h2 id="offline-active" className="font-semibold">
            {t.offline.activeTitle}
          </h2>
          <ul className="space-y-3">
            {view.active.map(({ booking: b, code }) => (
              <li key={b.id} className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="offline-booking">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">{name(b)}</p>
                    <p className="text-xs text-ink-subtle tabular-nums">
                      {t.codeLabel}: {b.code}
                    </p>
                  </div>
                  <StatusChip status={b.status} label={t.status[b.status]} />
                </div>
                <p className="flex items-center gap-2 text-sm">
                  <CalendarClock aria-hidden="true" className="size-4 shrink-0 text-navy-700" />
                  {formatDayIST(b.scheduledDate, locale)} · {t.slots[b.timeSlot]}
                </p>
                {b.detail ? (
                  <p className="flex gap-2 text-sm text-ink-muted">
                    <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-navy-700" />
                    {b.detail.address}
                  </p>
                ) : null}
                {b.detail?.mechanicName ? (
                  <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                    <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
                      <UserCheck aria-hidden="true" className="size-4 shrink-0 text-navy-700" />
                      <span className="truncate">{b.detail.mechanicName}</span>
                    </p>
                    {b.detail.mechanicPhone ? (
                      <a
                        href={`tel:${b.detail.mechanicPhone}`}
                        aria-label={fmt(t.callLabel, { name: b.detail.mechanicName })}
                        className={buttonVariants({ variant: "outline", size: "sm" })}
                      >
                        <Phone aria-hidden="true" />
                        {t.call}
                      </a>
                    ) : null}
                  </div>
                ) : null}
                {code ? <OtpDisplay code={code} title={t.otpTitle} help={t.otpHelp} id={`offline-otp-${b.id}`} /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {view.orphans.length > 0 ? (
        <div className="space-y-3" data-testid="offline-start-codes">
          {view.orphans.map((s) => (
            <div key={s.bookingId} className="space-y-1">
              <p className="text-sm font-medium">{fmt(t.offline.startCodeFor, { service: s.service, code: s.bookingCode })}</p>
              <OtpDisplay code={s.code} title={t.otpTitle} help={t.otpHelp} id={`otp-title-${s.bookingId}`} />
            </div>
          ))}
          <p className="text-xs text-ink-muted">{t.offline.startCodeSaved}</p>
        </div>
      ) : null}

      {view.recent.length > 0 ? (
        <section aria-labelledby="offline-recent" className="space-y-2">
          <h2 id="offline-recent" className="font-semibold">
            {t.offline.recentTitle}
          </h2>
          <ul className="divide-y divide-border rounded-(--radius-lg) border border-border bg-surface">
            {view.recent.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 p-3 text-sm" data-testid="offline-recent">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{name(b)}</span>
                  <span className="text-ink-muted">{formatDayIST(b.scheduledDate, locale)}</span>
                </span>
                <StatusChip status={b.status} label={t.status[b.status]} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {view.savedAt !== null ? <p className="text-xs text-ink-muted">{fmt(t.offline.savedAt, { time: formatDateTimeIST(view.savedAt, locale) })}</p> : null}
    </div>
  );
}
