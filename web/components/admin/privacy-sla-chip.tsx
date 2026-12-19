import type { Messages } from "@/lib/i18n/messages";
import { privacySla } from "@/lib/admin/privacy";
import { fmt } from "@/lib/i18n/format";
import { formatDateIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import type { Locale } from "@/lib/i18n/config";

/** The SLA of a privacy request (AC-T16): days left (amber from 7), overdue (red), or its due date once closed. */
export function PrivacySlaChip({ dueAt, status, now, locale, t }: { dueAt: Date; status: "open" | "done" | "rejected"; now: Date; locale: Locale; t: Messages["admin"]["pr"] }) {
  const sla = privacySla(dueAt, status, now);
  if (sla.kind === "closed") return <span className="text-sm text-ink-muted">{formatDateIST(dueAt, locale)}</span>;
  const text =
    sla.kind === "overdue"
      ? sla.days === 1
        ? t.overdueOne
        : fmt(t.overdue, { n: sla.days })
      : sla.days === 0
        ? t.dueToday
        : sla.days === 1
          ? t.dayLeft
          : fmt(t.daysLeft, { n: sla.days });
  const tone = sla.tone === "late" ? "bg-red-50 text-red-600" : sla.tone === "soon" ? "bg-amber-100 text-amber-800" : "bg-green-50 text-green-700";
  return (
    <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", tone)} data-testid="privacy-sla" data-tone={sla.tone}>
      {text}
    </span>
  );
}
