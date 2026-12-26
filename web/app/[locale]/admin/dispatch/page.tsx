import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { AlertTriangle, ChevronDown, Clock, Send } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { getDispatchQueue, type DispatchQueue } from "@/lib/data/admin-dispatch";
import { formatDayIST } from "@/lib/utils/dates";
import { formatDistance } from "@/lib/utils/geo";
import { waitedFor } from "@/lib/utils/durations";
import { cn } from "@/lib/utils/cn";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { Countdown, DispatchSound, UpdatedAgo, Waited } from "@/components/admin/dispatch-live";
import { DispatchPick } from "@/components/admin/dispatch-pick";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.dq.title} · ${t.admin.title}` };
}

/**
 * The dispatch queue (AC-T04, 09 §6.1): Unassigned (with "Offer to…" the nearest eligible
 * technicians), Offers in progress and At risk, in the staff member's cities. Refreshes itself every
 * 10 s while visible (03 §5: polling, no WebSockets); an optional sound for new unassigned cards.
 */
export default async function AdminDispatchPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("booking.assign", locale);
  const q = await getDispatchQueue(session.actor);
  const dq = t.admin.dq;
  // Every server render remounts the timers, so they count from the time measured here.
  const stamp = String(q.now.getTime());
  // Wide screens: an empty column (often Offers in progress — offers are short-lived) shrinks to a
  // narrow strip so the busy columns get its width; all empty or all busy → three equal columns.
  const empty = [q.unassigned.length, q.offering.length, q.atRisk.length].map((n) => n === 0);
  const columns = empty.every(Boolean) || !empty.some(Boolean) ? "repeat(3,minmax(0,1fr))" : empty.map((e) => (e ? "14rem" : "minmax(0,1fr)")).join(" ");

  return (
    <div className="space-y-5">
      <AutoRefresh everyMs={10_000} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">{dq.title}</h1>
          <p className="max-w-2xl text-sm text-ink-muted">{dq.intro}</p>
          <p className="text-xs text-ink-muted" data-testid="dispatch-updated">
            <UpdatedAgo key={stamp} label={dq.updated} />
            {" · "}
            <span data-testid="dispatch-needs-attention">{fmt(dq.needsAttentionCount, { n: q.counts.needsAttention })}</span>
          </p>
        </div>
        <DispatchSound ids={q.unassigned.map((b) => b.id)} label={dq.sound} />
      </div>

      {q.autoDispatch ? null : (
        <p role="status" className="rounded-md bg-amber-100 p-3 text-sm font-semibold text-amber-800" data-testid="auto-dispatch-off">
          {dq.autoOff}
        </p>
      )}
      <div
        className="grid grid-cols-1 items-start gap-4 lg:grid-cols-(--dq-columns)"
        style={{ "--dq-columns": columns } as CSSProperties}
        role="group"
        aria-label={dq.columns}
      >
        <Column id="unassigned" title={dq.unassigned} count={q.counts.unassigned} shown={q.unassigned.length} empty={dq.emptyUnassigned} t={t}>
          {q.unassigned.map((b) => (
            <UnassignedCard key={b.id} b={b} stamp={stamp} maxAttempts={q.maxAttempts} t={t} locale={locale} />
          ))}
        </Column>
        <Column id="offering" title={dq.offering} count={q.counts.offering} shown={q.offering.length} empty={dq.emptyOffering} t={t}>
          {q.offering.map((b) => (
            <li key={b.id} className="space-y-1 rounded-md border border-border bg-surface p-3 text-sm" data-testid="dispatch-offering-card" data-booking={b.id}>
              <CardHead b={b} locale={locale} t={t}>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-600 tabular-nums">
                  <Clock aria-hidden="true" className="size-3" />
                  <Countdown key={stamp} ms={b.remainingMs} label={dq.timeLeft} ended={dq.ending} />
                </span>
              </CardHead>
              <p className="font-medium" data-testid="offered-to">
                <Send aria-hidden="true" className="mr-1 inline size-3.5 text-navy-700" />
                {fmt(dq.offeredTo, { name: b.mechanicName ?? "—" })} · {fmt(dq.away, { distance: formatDistance(b.distanceM, locale) })}
              </p>
              <p className="text-xs text-ink-muted">{b.byStaff ? dq.byStaff : fmt(dq.byAuto, { n: b.dispatchAttempts })}</p>
            </li>
          ))}
        </Column>
        <Column id="at-risk" title={dq.atRisk} count={q.counts.atRisk} shown={q.atRisk.length} empty={dq.emptyAtRisk} t={t}>
          {q.atRisk.map((b) => (
            <li key={b.id} className="space-y-1 rounded-md border border-red-600/40 bg-surface p-3 text-sm" data-testid="dispatch-at-risk-card" data-booking={b.id}>
              <CardHead b={b} locale={locale} t={t}>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-600">
                  <AlertTriangle aria-hidden="true" className="size-3" />
                  {fmt(dq.late, { duration: waitedFor(b.minutesLate * 60_000, t.admin.dash) })}
                </span>
              </CardHead>
              <p className="font-medium">{fmt(dq.technician, { name: b.mechanicName ?? "—" })}</p>
            </li>
          ))}
        </Column>
      </div>
    </div>
  );
}

function Column({ id, title, count, shown, empty, t, children }: { id: string; title: string; count: number; shown: number; empty: string; t: Messages; children: ReactNode }) {
  return (
    <section aria-labelledby={`dq-${id}`} className="space-y-3 rounded-(--radius-lg) border border-border bg-bg p-3" data-testid={`dispatch-${id}`}>
      <h2 id={`dq-${id}`} className="flex items-center justify-between gap-2 font-semibold">
        {title}
        <span className="rounded-full bg-surface px-2 py-0.5 text-sm font-bold tabular-nums" data-testid={`count-${id}`}>
          {count}
        </span>
      </h2>
      {shown === 0 ? <p className="text-sm text-ink-muted">{empty}</p> : <ul className="space-y-2">{children}</ul>}
      {count > shown ? <p className="text-xs text-ink-muted">{fmt(t.admin.dq.more, { shown, total: count })}</p> : null}
    </section>
  );
}

type Card = { id: string; code: string; city: string | null; area: string | null; scheduledDate: string; timeSlot: DispatchQueue["atRisk"][number]["timeSlot"]; category: { nameEn: string; nameHi: string } };

/** Code (links to the booking) with a chip, then service · area · city and day · slot. */
function CardHead({ b, locale, t, children }: { b: Card; locale: Locale; t: Messages; children: ReactNode }) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <Link href={`/${locale}/admin/bookings/${b.id}`} className="font-semibold text-navy-700 tabular-nums hover:underline">
          {b.code}
        </Link>
        {children}
      </div>
      <p className="text-ink-muted">{[locale === "hi" ? b.category.nameHi : b.category.nameEn, b.area, b.city].filter(Boolean).join(" · ")}</p>
      <p className="text-xs text-ink-muted">
        {formatDayIST(b.scheduledDate, locale)} · {t.slots[b.timeSlot]}
      </p>
    </>
  );
}

function UnassignedCard({ b, stamp, maxAttempts, t, locale }: { b: DispatchQueue["unassigned"][number]; stamp: string; maxAttempts: number; t: Messages; locale: Locale }) {
  const dq = t.admin.dq;
  const d = t.admin.dash;
  return (
    <li className="space-y-1 rounded-md border border-border bg-surface p-3 text-sm" data-testid="dispatch-unassigned-card" data-booking={b.id}>
      <CardHead b={b} locale={locale} t={t}>
        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 tabular-nums">
          <Waited key={stamp} ms={b.waitedMs} label={dq.waited} t={d} />
        </span>
      </CardHead>
      <p className={cn("text-xs font-semibold", b.reason === "no_pin" || b.reason === "exhausted" ? "text-red-600" : "text-ink-muted")} data-testid="dispatch-reason">
        {fmt(d.reasons[b.reason], { n: b.dispatchAttempts, max: maxAttempts })}
      </p>
      {b.needsAttention ? (
        <p className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800" data-testid="dispatch-attention">
          <AlertTriangle aria-hidden="true" className="size-3" />
          {dq.needsAttention}
        </p>
      ) : null}
      <details className="group pt-1">
        <summary className="inline-flex h-10 cursor-pointer list-none items-center gap-1 rounded-[10px] bg-navy-50 px-3 text-sm font-semibold text-navy-700 hover:bg-navy-100 [&::-webkit-details-marker]:hidden">
          {dq.offerTo}
          <ChevronDown aria-hidden="true" className="size-4 transition-transform group-open:rotate-180" />
        </summary>
        <div className="pt-2">
          <DispatchPick bookingId={b.id} code={b.code} picks={b.picks} locale={locale} t={dq} te={t.errors} />
        </div>
      </details>
    </li>
  );
}
