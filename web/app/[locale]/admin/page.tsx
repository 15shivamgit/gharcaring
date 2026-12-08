import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Ban, CheckCircle2, ChevronRight, Clock, IndianRupee, Activity, Inbox, ListChecks, TrafficCone, UserPlus, Wrench, XCircle, type LucideIcon } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { getAdminDashboard, STALE_PENDING_MINUTES } from "@/lib/data/admin-dashboard";
import { countLeadsNeedingAttention } from "@/lib/data/admin-leads";
import { countDispatchQueue, type DispatchCounts } from "@/lib/data/admin-dispatch";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { formatDayIST, formatTimeIST } from "@/lib/utils/dates";
import { waitedFor } from "@/lib/utils/durations";
import { cn } from "@/lib/utils/cn";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { PushSettings } from "@/components/push/push-settings";
import { vapidPublicKey } from "@/lib/push/vapid";
import { getSmsUsage } from "@/lib/data/sms";
import { formatINR } from "@/lib/utils/money";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.dashboard} · ${t.admin.title}` };
}

function Tile({ label, value, Icon, tone, testId, note }: { label: string; value: string; Icon: LucideIcon; tone: string; testId: string; note?: string }) {
  return (
    <div className="space-y-1 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid={testId}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-ink-muted">{label}</span>
        <span className={cn("grid size-8 place-items-center rounded-full", tone)}>
          <Icon aria-hidden="true" className="size-4" />
        </span>
      </div>
      <p className="text-3xl font-bold tabular-nums" data-value>
        {value}
      </p>
      {note ? <p className="text-xs text-ink-muted">{note}</p> : null}
    </div>
  );
}

/**
 * Admin dashboard v1 (P2-T09, 09-module-admin-console §4): today's KPIs, bookings that need staff
 * (with the reason and a link, P4-T10), recent activity, and the alerts switch for this device
 * (P6-T03). Refreshes itself every 15 s while visible. By staff role (AC-T01): the booking parts
 * need `booking.view` (only their cities), the SMS cost `payment.view`; anyone else gets a short
 * pointer to their menus until the role-based widgets (AC-T03).
 */
export default async function AdminDashboardPage({ searchParams }: PageProps<"/[locale]/admin">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("dashboard.view", locale);
  const denied = (await searchParams).denied === "1";
  const now = new Date();
  const [board, sms, leadsDue, queue] = await Promise.all([
    hasPermission(session.actor, "booking.view") ? getAdminDashboard(session.actor, { now }) : null,
    hasPermission(session.actor, "payment.view") ? getSmsUsage(session.actor, { now }) : null,
    countLeadsNeedingAttention(session.actor, now),
    hasPermission(session.actor, "booking.assign") ? countDispatchQueue(session.actor, now) : null,
  ]);
  const monthName = new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const d = t.admin.dash;
  const pushKey = vapidPublicKey();

  const eventLabel = (e: NonNullable<typeof board>["recentEvents"][number]) => {
    if (e.event in d.events && e.event !== "status" && e.event !== "other") return d.events[e.event as keyof typeof d.events];
    if (e.toStatus) return fmt(d.events.status, { status: t.status[e.toStatus as BookingStatus] });
    return d.events.other;
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {denied ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-amber-100 p-3 text-sm font-semibold text-amber-800" data-testid="access-denied">
          <Ban aria-hidden="true" className="size-4 shrink-0" />
          {t.admin.access.denied}
        </p>
      ) : null}
      {board ? <BookingBoard {...{ t, locale, now, board, eventLabel, leadsDue, queue }} /> : <LimitedBoard t={t} />}

      {/* SMS sent per month and what it costs (P6-T10, 09 §4). */}
      {sms ? (
        <section aria-labelledby="sms-usage-title" className="max-w-xl space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="sms-usage">
          <h2 id="sms-usage-title" className="font-semibold">
            {t.admin.sms.usageTitle}
          </h2>
          <p className="text-xs text-ink-muted">{fmt(t.admin.sms.usageHint, { price: formatINR(sms.pricePaise, locale) })}</p>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-ink-muted">
                <th scope="col" className="py-1 font-medium">
                  {t.admin.sms.month}
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  {t.admin.sms.count}
                </th>
                <th scope="col" className="py-1 text-right font-medium">
                  {t.admin.sms.cost}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sms.months.map((m) => (
                <tr key={m.month} data-month={m.month}>
                  <td className="py-1.5">{monthName.format(new Date(`${m.month}-01T00:00:00Z`))}</td>
                  <td className="py-1.5 text-right tabular-nums">{m.sent}</td>
                  <td className="py-1.5 text-right tabular-nums">{formatINR(m.costPaise, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {/* Alerts on this device (P6-T03, 09 §4): bookings that need staff, locked start codes. */}
      {pushKey && board ? (
        <div className="max-w-xl">
          <PushSettings publicKey={pushKey} app="customer" userId={session.actor.userId} appName={t.common.appName} t={t.push} intro={d.alertsIntro} />
        </div>
      ) : null}
    </div>
  );
}

type Board = Awaited<ReturnType<typeof getAdminDashboard>>;

/** Today's tiles, Needs attention and recent activity (`booking.view`, in the staff member's cities). */
function BookingBoard({
  t,
  locale,
  now,
  board,
  eventLabel,
  leadsDue,
  queue,
}: {
  t: Messages;
  locale: Locale;
  now: Date;
  board: Board;
  eventLabel: (e: Board["recentEvents"][number]) => string;
  /** Leads that are new or past their follow-up time (AC-T23); 0 without `lead.view`. */
  leadsDue: number;
  /** The dispatch queue's counts (AC-T04) for `booking.assign`; null otherwise. */
  queue: DispatchCounts | null;
}) {
  const { today, kpis, stalePending, stalePendingCount, recentEvents, partnerApplications, maxAttempts } = board;
  const d = t.admin.dash;
  return (
    <>
      {/* 03 §5 admin:ops — polling instead of WebSockets. */}
      <AutoRefresh everyMs={15_000} />
      <div>
        <h1 className="text-2xl font-bold">{t.admin.dashboard}</h1>
        <p className="text-sm text-ink-muted">{fmt(d.todayLabel, { date: formatDayIST(today, locale) })}</p>
      </div>

        <section aria-label={d.kpisLabel} className="space-y-2">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Tile testId="kpi-total" label={d.kpiTotal} value={String(kpis.total)} Icon={ListChecks} tone="bg-navy-50 text-navy-700" />
            <Tile testId="kpi-pending" label={d.kpiPending} value={String(kpis.pending)} Icon={Clock} tone="bg-amber-100 text-amber-800" />
            <Tile testId="kpi-in-progress" label={d.kpiInProgress} value={String(kpis.inProgress)} Icon={Wrench} tone="bg-blue-50 text-blue-600" />
            <Tile testId="kpi-completed" label={d.kpiCompleted} value={String(kpis.completed)} Icon={CheckCircle2} tone="bg-green-50 text-green-700" />
            <Tile testId="kpi-cancelled" label={d.kpiCancelled} value={String(kpis.cancelled)} Icon={XCircle} tone="bg-slate-100 text-ink-muted" />
            <Tile testId="kpi-revenue" label={d.kpiRevenue} value="—" Icon={IndianRupee} tone="bg-orange-50 text-orange-700" note={d.revenueSoon} />
          </div>
          <p className="text-xs text-ink-muted">{d.kpiNote}</p>
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="attention-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <div>
              <h2 id="attention-title" className="flex items-center gap-2 font-semibold">
                <AlertTriangle aria-hidden="true" className="size-4 text-amber-800" />
                {d.attentionTitle}
                {stalePendingCount > 0 ? (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800 tabular-nums" data-testid="stale-count">
                    {stalePendingCount}
                  </span>
                ) : null}
              </h2>
              <p className="text-xs text-ink-muted">{fmt(d.attentionHint, { minutes: STALE_PENDING_MINUTES })}</p>
            </div>
            {partnerApplications > 0 ? (
              <Link
                href={`/${locale}/admin/partners`}
                className="flex items-center gap-3 rounded-md bg-amber-100 p-3 text-sm font-semibold text-amber-800 hover:brightness-95"
                data-testid="attention-applications"
              >
                <UserPlus aria-hidden="true" className="size-5 shrink-0" />
                <span className="flex-1">{partnerApplications === 1 ? d.applicationsOne : fmt(d.applicationsMany, { n: partnerApplications })}</span>
                <span className="inline-flex items-center gap-0.5">
                  {d.applicationsReview}
                  <ChevronRight aria-hidden="true" className="size-4" />
                </span>
              </Link>
            ) : null}
            {queue ? (
              <Link
                href={`/${locale}/admin/dispatch`}
                className="flex items-center gap-3 rounded-md bg-navy-50 p-3 text-sm font-semibold text-navy-700 hover:bg-navy-100"
                data-testid="attention-dispatch"
              >
                <TrafficCone aria-hidden="true" className="size-5 shrink-0" />
                <span className="flex-1">
                  {d.dispatchTitle}
                  <span className="block text-xs font-medium tabular-nums" data-testid="dispatch-counts">
                    {fmt(d.dispatchCounts, { unassigned: queue.unassigned, offering: queue.offering, atRisk: queue.atRisk })}
                  </span>
                </span>
                <span className="inline-flex items-center gap-0.5">
                  {d.dispatchOpen}
                  <ChevronRight aria-hidden="true" className="size-4" />
                </span>
              </Link>
            ) : null}
            {leadsDue > 0 ? (
              <Link
                href={`/${locale}/admin/leads?due=1`}
                className="flex items-center gap-3 rounded-md bg-blue-50 p-3 text-sm font-semibold text-blue-600 hover:brightness-95"
                data-testid="attention-leads"
              >
                <Inbox aria-hidden="true" className="size-5 shrink-0" />
                <span className="flex-1">{leadsDue === 1 ? d.leadsOne : fmt(d.leadsMany, { n: leadsDue })}</span>
                <span className="inline-flex items-center gap-0.5">
                  {d.leadsOpen}
                  <ChevronRight aria-hidden="true" className="size-4" />
                </span>
              </Link>
            ) : null}
            {stalePending.length === 0 ? (
              <p className="text-sm text-ink-muted">
                {fmt(partnerApplications > 0 || leadsDue > 0 ? d.attentionNoStale : d.attentionEmpty, { minutes: STALE_PENDING_MINUTES })}
              </p>
            ) : (
              <ul className="divide-y divide-border" data-testid="stale-pending">
                {stalePending.map((b) => (
                  <li key={b.id}>
                    <Link
                      href={`/${locale}/admin/bookings/${b.id}`}
                      className="-mx-2 flex items-start justify-between gap-3 rounded-md px-2 py-2 text-sm hover:bg-navy-50"
                      data-testid="stale-booking"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-navy-700 tabular-nums">{b.code}</p>
                        <p className="truncate text-ink-muted">
                          {locale === "hi" ? b.category.nameHi : b.category.nameEn} · {b.customerName ?? "—"} · {b.city}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {formatDayIST(b.scheduledDate, locale)} · {t.slots[b.timeSlot]}
                        </p>
                        <p
                          data-testid="stale-reason"
                          className={cn("text-xs font-semibold", b.reason === "no_pin" || b.reason === "exhausted" ? "text-red-600" : "text-ink-muted")}
                        >
                          {fmt(d.reasons[b.reason], { n: b.dispatchAttempts, max: maxAttempts })}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                        {fmt(d.waiting, { duration: waitedFor(now.getTime() - b.createdAt.getTime(), d) })}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="activity-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
            <h2 id="activity-title" className="flex items-center gap-2 font-semibold">
              <Activity aria-hidden="true" className="size-4 text-navy-700" />
              {d.activityTitle}
            </h2>
            {recentEvents.length === 0 ? (
              <p className="text-sm text-ink-muted">{d.activityEmpty}</p>
            ) : (
              <ol className="divide-y divide-border" data-testid="recent-activity">
                {recentEvents.map((e) => (
                  <li key={e.id} className="flex items-baseline gap-3 py-2 text-sm">
                    <time dateTime={e.createdAt.toISOString()} className="w-16 shrink-0 text-xs text-ink-muted tabular-nums">
                      {formatTimeIST(e.createdAt, locale)}
                    </time>
                    <span className="min-w-0 flex-1">
                      <span className="font-semibold tabular-nums">{e.code}</span> · {eventLabel(e)}
                      <span className="text-ink-muted"> · {d.actors[e.actorType]}</span>
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
    </>
  );
}

/** Roles without bookings (content, field): the heading and where their work is (AC-T03 adds widgets). */
function LimitedBoard({ t }: { t: Messages }) {
  return (
    <div className="space-y-2" data-testid="dashboard-limited">
      <h1 className="text-2xl font-bold">{t.admin.dashboard}</h1>
      <p className="max-w-xl text-sm text-ink-muted">{t.admin.access.limited}</p>
    </div>
  );
}
