"use client";

import { useState, useTransition } from "react";
import { Check } from "lucide-react";
import type { TimeSlot } from "@/lib/db/schema/enums";
import type { Messages } from "@/lib/i18n/messages";
import { setWeeklyScheduleAction } from "@/lib/actions/partner-app";
import { offKey } from "@/lib/mechanics/schedule";
import { useHydrated } from "@/lib/hooks/use-hydrated";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { FormMessage } from "@/components/auth/form-message";
import { errorText } from "@/components/admin/kit/use-runner";

type Status = { kind: "idle" } | { kind: "saved" } | { kind: "error"; message: string };

/**
 * Profile → Working hours (P9-T03, 06 §3.1): one card per day with a button per enabled slot
 * (pressed = "I work then") and Day off / Work all day. Save sends the slots that are off.
 */
export function WeeklyScheduleForm({
  initialOff,
  days,
  slots,
  t,
  te,
}: {
  initialOff: readonly string[];
  /** Monday first, with the day's name in the page's language. */
  days: readonly { weekday: number; name: string }[];
  /** The enabled slots with their labels. */
  slots: readonly { slot: TimeSlot; label: string }[];
  t: Messages["partner"]["schedule"];
  te: Messages["errors"];
}) {
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set(initialOff));
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [pending, startTransition] = useTransition();
  const hydrated = useHydrated();

  function change(keys: string[], turnOff: boolean) {
    const next = new Set(off);
    for (const key of keys) {
      if (turnOff) next.add(key);
      else next.delete(key);
    }
    setOff(next);
    setStatus({ kind: "idle" });
  }

  function save() {
    startTransition(async () => {
      try {
        const result = await setWeeklyScheduleAction([...off]);
        setStatus(result.ok ? { kind: "saved" } : { kind: "error", message: errorText(result.code, te) });
      } catch {
        setStatus({ kind: "error", message: t.failed });
      }
    });
  }

  return (
    <div className="space-y-3">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {days.map((day) => {
          const keys = slots.map((s) => offKey(day.weekday, s.slot));
          const allOff = keys.every((k) => off.has(k));
          return (
            <li key={day.weekday} className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-3" data-testid={`schedule-day-${day.weekday}`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">{day.name}</h2>
                <button
                  type="button"
                  onClick={() => change(keys, !allOff)}
                  className="min-h-10 rounded-md px-2 text-sm font-medium text-navy-700 hover:bg-navy-50 hover:underline"
                >
                  {allOff ? t.workAllDay : t.dayOff}
                </button>
              </div>
              {allOff ? <p className="text-sm text-ink-muted">{t.offAllDay}</p> : null}
              <div className="flex flex-wrap gap-2">
                {slots.map(({ slot, label }) => {
                  const key = offKey(day.weekday, slot);
                  const on = !off.has(key);
                  return (
                    <button
                      key={slot}
                      type="button"
                      aria-pressed={on}
                      onClick={() => change([key], on)}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm font-medium",
                        on ? "border-navy-700 bg-navy-700 text-on-strong" : "border-dashed border-ink-muted bg-surface text-ink-muted hover:bg-navy-50",
                      )}
                    >
                      {on ? <Check aria-hidden="true" className="size-4" /> : null}
                      {label}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-ink-muted">{t.note}</p>
      <Button type="button" variant="primary" onClick={save} disabled={!hydrated || pending} aria-busy={pending} data-testid="schedule-save">
        {pending ? t.saving : t.save}
      </Button>
      {status.kind === "saved" ? <FormMessage tone="success">{t.saved}</FormMessage> : null}
      {status.kind === "error" ? <FormMessage tone="error">{status.message}</FormMessage> : null}
    </div>
  );
}
