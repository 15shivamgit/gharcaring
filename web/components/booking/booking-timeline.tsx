import { Check } from "lucide-react";
import type { TimeSlot } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import type { TimelineItem } from "@/lib/bookings/timeline";
import { formatDateTimeIST, formatDayIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";

/** Vertical status timeline on the booking detail (P2-T07). Items come from buildTimeline. */
export function BookingTimeline({
  items,
  locale,
  t,
  slotLabels,
}: {
  items: TimelineItem[];
  locale: Locale;
  t: Messages["bookings"];
  slotLabels: Record<TimeSlot, string>;
}) {
  return (
    <section aria-labelledby="timeline-title" className="space-y-3">
      <h2 id="timeline-title" className="font-semibold">
        {t.timelineTitle}
      </h2>
      <ol className="space-y-0" data-testid="booking-timeline">
        {items.map((item, i) => {
          const label =
            item.key === "rescheduled" && item.rescheduledTo
              ? fmt(t.timeline.rescheduled, {
                  when: `${formatDayIST(item.rescheduledTo.date, locale)} · ${slotLabels[item.rescheduledTo.slot]}`,
                })
              : item.key === "rescheduled"
                ? fmt(t.timeline.rescheduled, { when: "—" })
                : t.timeline[item.key];
          const last = i === items.length - 1;
          return (
            <li
              key={`${item.key}-${i}`}
              data-state={item.state}
              aria-current={item.state === "current" ? "step" : undefined}
              className="relative flex gap-3 pb-4 last:pb-0"
            >
              {!last ? (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-6 bottom-0 left-2.75 w-0.5",
                    item.state === "done" ? "bg-navy-700" : "bg-border",
                  )}
                />
              ) : null}
              <span
                aria-hidden="true"
                className={cn(
                  "relative z-1 grid size-6 shrink-0 place-items-center rounded-full border-2",
                  item.state === "done" && "border-navy-700 bg-navy-700 text-on-strong",
                  item.state === "current" && "border-orange-500 bg-surface",
                  item.state === "upcoming" && "border-border bg-surface",
                  item.key === "cancelled" && "border-red-600 bg-red-600",
                )}
              >
                {item.state === "done" ? <Check className="size-3.5" /> : null}
                {item.state === "current" ? <span className="size-2.5 rounded-full bg-orange-500" /> : null}
              </span>
              <div className="min-w-0 pt-0.5">
                <p className={cn("text-sm font-semibold", item.state === "upcoming" && "font-medium text-ink-subtle")}>{label}</p>
                {item.at ? <p className="text-xs text-ink-muted">{formatDateTimeIST(item.at, locale)}</p> : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
