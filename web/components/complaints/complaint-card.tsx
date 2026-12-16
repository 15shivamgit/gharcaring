import { CheckCircle2, Circle, MessageSquareWarning } from "lucide-react";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { formatDateTimeIST } from "@/lib/utils/dates";
import type { OwnComplaint } from "@/lib/data/complaints";
import { CUSTOMER_EVENTS } from "@/lib/complaints/rules";
import { cn } from "@/lib/utils/cn";

/**
 * The customer's complaint on their booking (P8-T03, 06 §15): what they reported, the steps
 * (Received · We're working on it · Resolved) with times, and what we did. Internal notes never show.
 */
export function ComplaintCard({ complaint, locale, t }: { complaint: OwnComplaint; locale: Locale; t: Messages["complaints"] }) {
  const at = (event: (typeof CUSTOMER_EVENTS)[number]) => complaint.steps.findLast((s) => s.event === event)?.createdAt ?? null;
  const resolved = complaint.status === "resolved";
  // After a reopen the "started" step is the latest one and "resolved" is not current.
  const steps = CUSTOMER_EVENTS.map((event) => {
    const when = event === "resolved" && !resolved ? null : at(event);
    return { event, when };
  });
  return (
    <section aria-labelledby="complaint-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="complaint-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="complaint-title" className="flex items-center gap-2 font-semibold">
          <MessageSquareWarning aria-hidden="true" className="size-5 text-navy-700" />
          {t.cardTitle}
        </h2>
        <span
          className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", resolved ? "bg-green-50 text-green-700" : "bg-amber-100 text-amber-800")}
          data-testid="complaint-status"
        >
          {t.statuses[complaint.status]}
        </span>
      </div>
      <p className="text-sm font-medium">{t.categories[complaint.category]}</p>
      <ol className="space-y-1.5" aria-label={t.cardTitle}>
        {steps.map(({ event, when }) => (
          <li key={event} className="flex items-start gap-2 text-sm">
            {when ? <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-green-700" /> : <Circle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-ink-subtle" />}
            <span className={when ? "text-ink" : "text-ink-muted"}>
              {t.steps[event]}
              {when ? <span className="block text-xs text-ink-muted">{formatDateTimeIST(when, locale)}</span> : null}
            </span>
          </li>
        ))}
      </ol>
      {complaint.resolutionNote && resolved ? (
        <div className="space-y-1 rounded-md bg-green-50 p-3" data-testid="complaint-resolution">
          <p className="text-sm font-semibold text-green-700">{t.resolutionTitle}</p>
          <p className="text-sm whitespace-pre-line text-ink">{complaint.resolutionNote}</p>
        </div>
      ) : null}
      <details className="text-sm">
        <summary className="cursor-pointer font-semibold text-navy-700">{t.youWrote}</summary>
        <p className="mt-2 whitespace-pre-line text-ink">{complaint.description || t.erased}</p>
        {complaint.photoFileIds.length ? (
          <ul className="mt-2 grid grid-cols-3 gap-2">
            {complaint.photoFileIds.map((fileId, i) => (
              <li key={fileId} className="aspect-square overflow-hidden rounded-md border border-border bg-navy-50">
                {/* Private file served by /api/files with the owner check; next/image can't fetch it with the session. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/files/${fileId}`} alt={fmt(t.photoAlt, { n: i + 1 })} className="size-full object-cover" loading="lazy" />
              </li>
            ))}
          </ul>
        ) : null}
      </details>
    </section>
  );
}
