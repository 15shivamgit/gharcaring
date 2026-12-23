import type { TimeSlot } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { offDays, weekdayName } from "@/lib/mechanics/schedule";

/** A technician's working hours for staff (P9-T03, 08 §1.5): "Every day, all slots", or the slots off per day. */
export function WorkingHoursSummary({
  off,
  enabled,
  slotLabels,
  locale,
  t,
}: {
  off: readonly string[];
  enabled: readonly TimeSlot[];
  slotLabels: Record<TimeSlot, string>;
  locale: Locale;
  t: { allOn: string; offAllDay: string; offLine: string };
}) {
  const days = offDays(new Set(off), enabled);
  if (!days.length) return <p className="text-sm text-ink-muted">{t.allOn}</p>;
  return (
    <ul className="space-y-1 text-sm" data-testid="working-hours">
      {days.map((d) => (
        <li key={d.weekday}>
          {fmt(t.offLine, { day: weekdayName(d.weekday, locale), slots: d.allDay ? t.offAllDay : d.slots.map((s) => slotLabels[s]).join(", ") })}
        </li>
      ))}
    </ul>
  );
}
