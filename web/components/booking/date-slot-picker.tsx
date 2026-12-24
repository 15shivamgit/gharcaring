"use client";

import type { TimeSlot } from "@/lib/db/schema/enums";
import type { DayOption } from "@/lib/booking/days";
import { cn } from "@/lib/utils/cn";

export type LabelledDay = DayOption & { label: string };

/** First day with at least one open slot. */
export function firstOpenDate(days: DayOption[]): string | undefined {
  return days.find((d) => d.slots.some((s) => s.available))?.date;
}

/** True when `slot` is open on `date`. */
export function isSlotOpen(days: DayOption[], date: string, slot: string | undefined): boolean {
  return days.find((d) => d.date === date)?.slots.some((s) => s.slot === slot && s.available) ?? false;
}

/**
 * Date pills + slot cards (wizard step 3 and the reschedule sheet). Controlled: the parent owns
 * `date` and `slot`. Slot inputs share one radio group per instance (`name`).
 */
export function DateSlotPicker({
  days,
  date,
  slot,
  onDate,
  onSlot,
  slotLabels,
  t,
  name = "timeSlot",
}: {
  days: LabelledDay[];
  date: string;
  slot: string | undefined;
  onDate: (date: string) => void;
  onSlot: (slot: TimeSlot) => void;
  slotLabels: Record<TimeSlot, string>;
  /**
   * `slotBooked`: the label of a Full slot (P9-T04); other unavailable slots say `slotFull`.
   * `dayFull` replaces `noSlotsDay` when a day has no open slot and at least one is Full.
   */
  t: { dateLabel: string; timeLabel: string; noSlotsDay: string; slotFull: string; slotBooked?: string; dayFull?: string };
  name?: string;
}) {
  const day = days.find((d) => d.date === date);
  return (
    <>
      <fieldset className="space-y-3">
        <legend className="text-lg font-semibold">{t.dateLabel}</legend>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
          {days.map((d) => {
            const open = d.slots.some((s) => s.available);
            const on = d.date === date;
            return (
              <button
                key={d.date}
                type="button"
                aria-pressed={on}
                onClick={() => onDate(d.date)}
                className={cn(
                  "min-h-12 shrink-0 rounded-full border-2 px-4 text-sm font-semibold whitespace-nowrap",
                  on ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink hover:border-navy-700",
                  !open && !on && "text-ink-muted",
                )}
              >
                {d.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-lg font-semibold">{t.timeLabel}</legend>
        {day && !day.slots.some((s) => s.available) ? (
          <p className="text-sm text-ink-muted">{day.slots.some((s) => s.full) && t.dayFull ? t.dayFull : t.noSlotsDay}</p>
        ) : null}
        <div className="grid grid-cols-2 gap-3">
          {day?.slots.map((s) => (
            <label
              key={s.slot}
              className={cn(
                "flex min-h-16 flex-col justify-center rounded-(--radius-lg) border-2 px-4 py-3",
                !s.available && "cursor-not-allowed border-border bg-navy-50 text-ink-subtle",
                s.available && slot === s.slot && "cursor-pointer border-navy-700 bg-navy-50",
                s.available && slot !== s.slot && "cursor-pointer border-border bg-surface hover:border-navy-700",
              )}
            >
              <input
                type="radio"
                name={name}
                value={s.slot}
                checked={slot === s.slot}
                disabled={!s.available}
                onChange={() => onSlot(s.slot)}
                className="sr-only"
              />
              <span className="font-semibold">{slotLabels[s.slot]}</span>
              {!s.available ? (
                <span className="text-xs" data-testid={s.full ? "slot-full" : undefined}>
                  {s.full && t.slotBooked ? t.slotBooked : t.slotFull}
                </span>
              ) : null}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}
