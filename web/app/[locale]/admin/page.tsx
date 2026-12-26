import type { ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AlertTriangle, Ban, CheckCircle2, ChevronRight, Clock, FileLock, Flag, Gauge, IndianRupee, Activity, Inbox, KeyRound, ListChecks, MessageSquareWarning, ReceiptText, TrafficCone, UserPlus, Wrench, XCircle, type LucideIcon } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { cityScope, hasPermission, staffOf, type Permission } from "@/lib/auth/permissions";
import { getAdminDashboard, STALE_PENDING_MINUTES } from "@/lib/data/admin-dashboard";
import { getCollectionsToday, getFieldAgentBoard, getPartnersNow, getRevenue, getTodayBreakdown, getWeeklyTrends } from "@/lib/data/admin-dashboard-widgets";
import { countLeadsNeedingAttention } from "@/lib/data/admin-leads";
import { countOpenComplaints } from "@/lib/data/complaints";
import { countPrivacyDueSoon } from "@/lib/data/admin-privacy";
import { countRedIntegrations } from "@/lib/data/admin-health";
import { countPartnersBelowThresholds } from "@/lib/data/mechanic-performance";
import { countDispatchQueue, type DispatchCounts } from "@/lib/data/admin-dispatch";
import { listActiveAreas } from "@/lib/data/areas";
import { listPayoutsDue } from "@/lib/data/payouts";
import { financeCounts } from "@/lib/data/admin-payments";
import { defaultUntil } from "@/lib/payouts/rules";
import { dashboardWidgets, pickCity, trend, type DashboardWidget } from "@/lib/admin/dashboard-widgets";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { formatDayIST, formatTimeIST, todayIST } from "@/lib/utils/dates";
import { waitedFor } from "@/lib/utils/durations";
import { cn } from "@/lib/utils/cn";
import { AutoRefresh } from "@/components/shared/auto-refresh";
import { PushSettings } from "@/components/push/push-settings";
import { vapidPublicKey } from "@/lib/push/vapid";
import { getSmsUsage } from "@/lib/data/sms";
import { formatINR } from "@/lib/utils/money";
import { Sparkline } from "@/components/admin/dashboard-charts";
import { pagesAttention, pagesNeedingAttention } from "@/lib/cms/attention";
import { bannerCounts } from "@/lib/data/banners";
import { CityFilter, ContentCard, FieldAgentCard, FinanceCard, PartnersNowCard, QuickActions, TodayBreakdownCard, WeeklyCard } from "@/components/admin/dashboard-widgets";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.dashboard} · ${t.admin.title}` };
}

function Tile({ label, value, Icon, tone, testId, note, children }: { label: string; value: string; Icon: LucideIcon; tone: string; testId: string; note?: string; children?: ReactNode }) {
  return (
    <div className="min-w-40 shrink-0 snap-start space-y-1 rounded-(--radius-lg) border border-border bg-surface p-4 md:min-w-0" data-testid={testId}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-ink-muted">{label}</span>
        <span className={cn("grid size-8 place-items-center rounded-full", tone)}>
          <Icon aria-hidden="true" className="size-4" />
        </span>
      </div>
      <p className="text-3xl font-bold tabular-nums" data-value>
        {value}
      </p>
      {note ? (
        <p className="text-xs text-ink-muted" data-testid="tile-note">
          {note}
        </p>
      ) : null}
      {children}
    </div>
  );
}

/**
 * Admin dashboard (P2-T09; v2 AC-T03, 09 §4): the widgets of the staff member's role — today's
 * tiles against the same weekday last week, revenue, Needs attention, Partners now, today by
 * service / city, this week, the field agent's onboardings, finance's collections, the content
 * editor's pointer — with a city filter. Re-renders every 15 s while visible (polling, no sockets).
 */
export default async function AdminDashboardPage({ searchParams }: PageProps<"/[locale]/admin">) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requirePermission("dashboard.view", locale);
  const query = await searchParams;
  const denied = query.denied === "1";
  const { actor } = session;
  const now = new Date();
  const widgets = dashboardWidgets(staffOf(actor)?.role);
  const can = (permission: Permission) => hasPermission(actor, permission);
  const show = (widget: DashboardWidget, permission: Permission) => widgets.has(widget) && can(permission);
  const cityChoices = cityScope(actor) ?? [...new Set((await listActiveAreas()).map((a) => a.city))].sort();
  const city = pickCity(query.city, cityChoices);
  const opts = { now, city };

  const [board, revenue, partners, breakdown, weekly, field, collections, sms, leadsDue, queue, qualityFlagged, payoutsDue, financePayments, complaintsOpen, privacyDue, healthRed] = await Promise.all([
    show("kpis", "booking.view") || show("attention", "booking.view") ? getAdminDashboard(actor, opts) : null,
    show("revenue", "payment.view") ? getRevenue(actor, opts) : null,
    show("partnersNow", "booking.assign") ? getPartnersNow(actor, opts) : null,
    show("todayBreakdown", "booking.view") ? getTodayBreakdown(actor, opts) : null,
    show("weekly", "booking.view") ? getWeeklyTrends(actor, opts) : null,
    show("fieldAgent", "partner.onboard_assisted") ? getFieldAgentBoard(actor, { now }) : null,
    show("finance", "payment.view") ? getCollectionsToday(actor, opts) : null,
    can("payment.view") ? getSmsUsage(actor, { now }) : null,
    widgets.has("attention") ? countLeadsNeedingAttention(actor, now) : 0,
    show("attention", "booking.assign") ? countDispatchQueue(actor, now) : null,
    show("attention", "partner.view") ? countPartnersBelowThresholds(actor, opts) : 0,
    // P7-T06: who GharCare owes at this week's payout cut-off (not filtered by the city picker).
    show("finance", "payment.view") && can("payout.manage") ? listPayoutsDue(actor, { until: defaultUntil(now), tab: "pay" }).then((r) => r.toPay) : null,
    // AC-T15: payments to follow up and refunds on their way (the staff's cities).
    show("finance", "payment.view") ? financeCounts(actor, { now }) : null,
    // P8-T03: open complaints in the staff member's cities.
    widgets.has("attention") ? countOpenComplaints(actor) : 0,
    // AC-T16: privacy requests due within 7 days or overdue; red lines on Integrations health.
    widgets.has("attention") ? countPrivacyDueSoon(actor, { now }) : 0,
    widgets.has("attention") ? countRedIntegrations(actor, { now }) : 0,
  ]);
  // AC-T24: pages with placeholders or token errors (the public-launch gate wants zero).
  const pagesToFix = show("content", "cms.edit") ? pagesNeedingAttention(await pagesAttention(actor)) : 0;
  // AC-T13: banners live now and starting later.
  const banners = show("content", "cms.edit") ? await bannerCounts(actor, now) : { live: 0, scheduled: 0 };
  const monthName = new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  const d = t.admin.dash;
  const pushKey = vapidPublicKey();
  const cityWidgets = board || revenue || partners || breakdown || weekly || collections;
  // This week sits under Partners now / Today in the side column when there is one (ops leads).
  const weeklyInSide = Boolean(weekly && board && widgets.has("attention") && (partners || breakdown));
  // Finance, content, SMS use and alerts (each only when this staff member sees it).
  const extras =
    collections || widgets.has("content") || sms || (pushKey && board) ? (
      <>
        {collections ? (
          <div>
            <FinanceCard data={collections} payoutsDue={payoutsDue} payments={financePayments} t={t} locale={locale} />
          </div>
        ) : null}
        {widgets.has("content") ? (
          <div>
            <ContentCard d={d} locale={locale} pagesToFix={pagesToFix} banners={banners} />
          </div>
        ) : null}

        {/* SMS sent per month and what it costs (P6-T10, 09 §4). */}
        {sms ? (
          <section aria-labelledby="sms-usage-title" className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="sms-usage">
            <h2 id="sms-usage-title" className="font-semibold">
              {t.admin.sms.usageTitle}
            </h2>
            <p className="text-xs text-ink-muted">{fmt(t.admin.sms.usageHint, { price: formatINR(sms.pricePaise, locale), whatsappPrice: formatINR(sms.whatsappPricePaise, locale) })}</p>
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
                    {t.admin.sms.whatsappCount}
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
                    <td className="py-1.5 text-right tabular-nums">{m.whatsapp}</td>
                    <td className="py-1.5 text-right tabular-nums">{formatINR(m.costPaise, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : null}

        {/* Alerts on this device (P6-T03, 09 §4): bookings that need staff, locked start codes. */}
        {pushKey && board ? (
          <div>
            <PushSettings publicKey={pushKey} app="customer" userId={session.actor.userId} appName={t.common.appName} t={t.push} intro={d.alertsIntro} />
          </div>
        ) : null}
      </>
    ) : null;
  const nothing = !board && !revenue && !partners && !breakdown && !weekly && !field && !collections && !widgets.has("content");

  return (
    <div className="space-y-6">
      {denied ? (
        <p role="status" className="flex items-center gap-2 rounded-md bg-amber-100 p-3 text-sm font-semibold text-amber-800" data-testid="access-denied">
          <Ban aria-hidden="true" className="size-4 shrink-0" />
          {t.admin.access.denied}
        </p>
      ) : null}
      {/* 03 §5 admin:ops — polling instead of WebSockets. */}
      <AutoRefresh everyMs={15_000} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t.admin.dashboard}</h1>
          <p className="text-sm text-ink-muted">
            {fmt(d.todayLabel, { date: formatDayIST(board?.today ?? todayIST(now), locale) })}
            {city ? <span data-testid="city-showing"> · {fmt(d.cityShowing, { city })}</span> : null}
          </p>
        </div>
        {cityWidgets && cityChoices.length > 1 ? <CityFilter cities={cityChoices} current={city} d={d} /> : null}
      </div>
      <QuickActions locale={locale} d={d} can={{ newBooking: can("booking.create_assisted"), dispatch: can("booking.assign"), onboard: can("partner.onboard_assisted") }} />

      {nothing ? <LimitedBoard t={t} /> : null}
      {board && widgets.has("kpis") ? <KpiTiles t={t} locale={locale} board={board} revenue={revenue} /> : null}

      {(board && widgets.has("attention")) || partners || breakdown ? (
        <div className={cn("grid grid-cols-1 items-start gap-6", board && widgets.has("attention") && (partners || breakdown) && "lg:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]")}>
          {board && widgets.has("attention") ? <Attention {...{ t, locale, now, board, leadsDue, queue, qualityFlagged, complaintsOpen, privacyDue, healthRed }} /> : null}
          {partners || breakdown ? (
            <div className="space-y-6">
              {partners ? <PartnersNowCard data={partners} d={d} locale={locale} /> : null}
              {breakdown ? <TodayBreakdownCard data={breakdown} d={d} locale={locale} /> : null}
              {weekly && weeklyInSide ? <WeeklyCard data={weekly} d={d} locale={locale} /> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {field ? <FieldAgentCard data={field} t={t} locale={locale} /> : null}
      {/* With Recent activity: the same split as the block above (activity and This week on the
          left; finance, content, SMS use and alerts stacked on the right), so the column edges line
          up. Without it the rest flow down two columns (CSS columns, so a long card doesn't leave a
          hole beside a short one). */}
      {board || (weekly && !weeklyInSide) || extras ? (
        <div
          className={
            board
              ? cn("grid grid-cols-1 items-start gap-6", extras && "lg:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]")
              : "gap-6 lg:columns-2 *:break-inside-avoid *:not-last:mb-6"
          }
        >
          {board ? (
            <div className="space-y-6">
              <RecentActivity t={t} locale={locale} events={board.recentEvents} />
              {weekly && !weeklyInSide ? <WeeklyCard data={weekly} d={d} locale={locale} /> : null}
            </div>
          ) : weekly && !weeklyInSide ? (
            <WeeklyCard data={weekly} d={d} locale={locale} />
          ) : null}
          {board && extras ? <div className="space-y-6">{extras}</div> : extras}
        </div>
      ) : null}
    </div>
  );
}

type Board = Awaited<ReturnType<typeof getAdminDashboard>>;

/** Today's tiles, each next to the same weekday last week; revenue for `payment.view` (AC-T03). */
function KpiTiles({ t, locale, board, revenue }: { t: Messages; locale: Locale; board: Board; revenue: Awaited<ReturnType<typeof getRevenue>> | null }) {
  const d = t.admin.dash;
  const { kpis, lastWeek } = board;
  const day = new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { weekday: "short", timeZone: "UTC" }).format(new Date(`${board.lastWeekDay}T00:00:00Z`));
  const compare = (now: number, before: number, show: (n: number) => string = String) => {
    const tr = trend(now, before);
    if (tr.kind === "up") return fmt(d.trendUp, { percent: tr.percent, day });
    if (tr.kind === "down") return fmt(d.trendDown, { percent: tr.percent, day });
    if (tr.kind === "same") return fmt(d.trendSame, { day });
    return fmt(d.lastWeekValue, { day, value: show(before) });
  };
  const last = (n: number) => fmt(d.lastWeekValue, { day, value: n });
  return (
    <section aria-label={d.kpisLabel} className="space-y-2">
      {/* On a phone the tiles scroll sideways: focusable, so the arrow keys can scroll it too (P8-T11). */}
      <div tabIndex={0} className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:scroll-px-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 xl:grid-cols-6" data-testid="kpi-tiles">
        <Tile testId="kpi-total" label={d.kpiTotal} value={String(kpis.total)} Icon={ListChecks} tone="bg-navy-50 text-navy-700" note={compare(kpis.total, lastWeek.total)} />
        <Tile testId="kpi-pending" label={d.kpiPending} value={String(kpis.pending)} Icon={Clock} tone="bg-amber-100 text-amber-800" note={last(lastWeek.pending)} />
        <Tile testId="kpi-in-progress" label={d.kpiInProgress} value={String(kpis.inProgress)} Icon={Wrench} tone="bg-blue-50 text-blue-600" note={last(lastWeek.inProgress)} />
        <Tile testId="kpi-completed" label={d.kpiCompleted} value={String(kpis.completed)} Icon={CheckCircle2} tone="bg-green-50 text-green-700" note={last(lastWeek.completed)} />
        <Tile testId="kpi-cancelled" label={d.kpiCancelled} value={String(kpis.cancelled)} Icon={XCircle} tone="bg-navy-50 text-ink-muted" note={last(lastWeek.cancelled)} />
        {revenue ? (
          <Tile
            testId="kpi-revenue"
            label={d.kpiRevenue}
            value={formatINR(revenue.today, locale)}
            Icon={IndianRupee}
            tone="bg-orange-50 text-orange-700"
            note={compare(revenue.today, revenue.lastWeek, (p) => formatINR(p, locale))}
          >
            <Sparkline values={revenue.days} label={fmt(d.revenueWeek, { values: revenue.days.map((p) => formatINR(p, locale)).join(", ") })} className="text-orange-700" />
          </Tile>
        ) : null}
      </div>
      <p className="text-xs text-ink-muted">
        {d.kpiNote}
        {revenue ? ` ${d.revenueNote}.` : null}
      </p>
    </section>
  );
}

/** One alert line linking somewhere (applications, dispatch, leads, late starts). */
function AttentionLink({ href, tone, Icon, testId, children, action }: { href: string; tone: string; Icon: LucideIcon; testId: string; children: ReactNode; action: string }) {
  return (
    <Link href={href} className={cn("flex items-center gap-3 rounded-md p-3 text-sm font-semibold hover:brightness-95", tone)} data-testid={testId}>
      <Icon aria-hidden="true" className="size-5 shrink-0" />
      <span className="flex-1">{children}</span>
      <span className="inline-flex items-center gap-0.5">
        {action}
        <ChevronRight aria-hidden="true" className="size-4" />
      </span>
    </Link>
  );
}

/** A titled list of bookings (start code locked, estimate above the rate card, reported chat messages). */
function BookingAlerts({
  t,
  locale,
  title,
  hint,
  Icon,
  testId,
  rows,
  count = rows.length,
  hash = "",
}: {
  t: Messages;
  locale: Locale;
  title: string;
  hint: string;
  Icon: LucideIcon;
  testId: string;
  rows: Board["outOfRange"];
  /** The number in the chip when it isn't the bookings' (reported messages). */
  count?: number;
  /** The part of the booking page to open at. */
  hash?: string;
}) {
  if (rows.length === 0) return null;
  return (
    <div className="space-y-1 rounded-md border border-red-600/30 p-3" data-testid={testId}>
      <p className="flex items-center gap-2 text-sm font-semibold text-red-600">
        <Icon aria-hidden="true" className="size-4" />
        {title}
        <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs tabular-nums">{count}</span>
      </p>
      <p className="text-xs text-ink-muted">{hint}</p>
      <ul className="divide-y divide-border">
        {rows.map((b) => (
          <li key={b.id}>
            <Link href={`/${locale}/admin/bookings/${b.id}${hash}`} className="-mx-2 block rounded-md px-2 py-1.5 text-sm hover:bg-navy-50" data-booking={b.id}>
              <span className="font-semibold text-navy-700 tabular-nums">{b.code}</span>
              <span className="text-ink-muted">
                {" "}
                · {locale === "hi" ? b.category.nameHi : b.category.nameEn} · {b.customerName ?? "—"} · {b.city} · {t.slots[b.timeSlot]}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Needs attention (ops roles): bookings that need staff, locked start codes, estimates above the rate card, reported chat messages (P9-T13), late starts, applications, technicians below quality thresholds (AC-T06), leads. */
function Attention({
  t,
  locale,
  now,
  board,
  leadsDue,
  queue,
  qualityFlagged,
  complaintsOpen,
  privacyDue,
  healthRed,
}: {
  t: Messages;
  locale: Locale;
  now: Date;
  board: Board;
  leadsDue: number;
  queue: DispatchCounts | null;
  qualityFlagged: number;
  complaintsOpen: number;
  privacyDue: number;
  healthRed: number;
}) {
  const { stalePending, stalePendingCount, partnerApplications, maxAttempts, otpLocked, outOfRange, reportedChats, reportedChatMessages } = board;
  const d = t.admin.dash;
  const others = partnerApplications > 0 || leadsDue > 0 || complaintsOpen > 0 || privacyDue > 0 || healthRed > 0 || qualityFlagged > 0 || otpLocked.length > 0 || outOfRange.length > 0 || reportedChats.length > 0 || (queue?.atRisk ?? 0) > 0;
  return (
    <section aria-labelledby="attention-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid="attention">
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
      <BookingAlerts t={t} locale={locale} title={d.otpLockedTitle} hint={d.otpLockedHint} Icon={KeyRound} testId="attention-otp-locked" rows={otpLocked} />
      <BookingAlerts t={t} locale={locale} title={d.outOfRangeTitle} hint={d.outOfRangeHint} Icon={ReceiptText} testId="attention-out-of-range" rows={outOfRange} />
      <BookingAlerts t={t} locale={locale} title={d.reportedChatsTitle} hint={d.reportedChatsHint} Icon={Flag} testId="attention-reported-chats" rows={reportedChats} count={reportedChatMessages} hash="#chat" />
      {partnerApplications > 0 ? (
        <AttentionLink href={`/${locale}/admin/partners`} tone="bg-amber-100 text-amber-800" Icon={UserPlus} testId="attention-applications" action={d.applicationsReview}>
          {partnerApplications === 1 ? d.applicationsOne : fmt(d.applicationsMany, { n: partnerApplications })}
        </AttentionLink>
      ) : null}
      {queue ? (
        <AttentionLink href={`/${locale}/admin/dispatch`} tone="bg-navy-50 text-navy-700" Icon={TrafficCone} testId="attention-dispatch" action={d.dispatchOpen}>
          {d.dispatchTitle}
          <span className="block text-xs font-medium tabular-nums" data-testid="dispatch-counts">
            {fmt(d.dispatchCounts, { unassigned: queue.unassigned, offering: queue.offering, atRisk: queue.atRisk })}
          </span>
        </AttentionLink>
      ) : null}
      {queue && queue.atRisk > 0 ? (
        <AttentionLink href={`/${locale}/admin/dispatch`} tone="bg-red-50 text-red-600" Icon={Clock} testId="attention-late" action={d.dispatchOpen}>
          {queue.atRisk === 1 ? d.lateOne : fmt(d.lateMany, { n: queue.atRisk })}
        </AttentionLink>
      ) : null}
      {qualityFlagged > 0 ? (
        <AttentionLink href={`/${locale}/admin/quality?flagged=1`} tone="bg-red-50 text-red-600" Icon={Gauge} testId="attention-quality" action={d.qualityOpen}>
          {qualityFlagged === 1 ? d.qualityOne : fmt(d.qualityMany, { n: qualityFlagged })}
        </AttentionLink>
      ) : null}
      {complaintsOpen > 0 ? (
        <AttentionLink href={`/${locale}/admin/complaints?status=open`} tone="bg-red-50 text-red-600" Icon={MessageSquareWarning} testId="attention-complaints" action={d.complaintsOpen}>
          {complaintsOpen === 1 ? d.complaintsOne : fmt(d.complaintsMany, { n: complaintsOpen })}
        </AttentionLink>
      ) : null}
      {healthRed > 0 ? (
        <AttentionLink href={`/${locale}/admin/health`} tone="bg-red-50 text-red-600" Icon={Activity} testId="attention-health" action={d.healthOpen}>
          {healthRed === 1 ? d.healthRedOne : fmt(d.healthRedMany, { n: healthRed })}
        </AttentionLink>
      ) : null}
      {privacyDue > 0 ? (
        <AttentionLink href={`/${locale}/admin/privacy`} tone="bg-amber-100 text-amber-800" Icon={FileLock} testId="attention-privacy" action={d.privacyOpen}>
          {privacyDue === 1 ? d.privacyDueOne : fmt(d.privacyDueMany, { n: privacyDue })}
        </AttentionLink>
      ) : null}
      {leadsDue > 0 ? (
        <AttentionLink href={`/${locale}/admin/leads?due=1`} tone="bg-blue-50 text-blue-600" Icon={Inbox} testId="attention-leads" action={d.leadsOpen}>
          {leadsDue === 1 ? d.leadsOne : fmt(d.leadsMany, { n: leadsDue })}
        </AttentionLink>
      ) : null}
      {stalePending.length === 0 ? (
        <p className="text-sm text-ink-muted">{fmt(others ? d.attentionNoStale : d.attentionEmpty, { minutes: STALE_PENDING_MINUTES })}</p>
      ) : (
        <ul className="divide-y divide-border" data-testid="stale-pending">
          {stalePending.map((b) => (
            <li key={b.id}>
              <Link href={`/${locale}/admin/bookings/${b.id}`} className="-mx-2 flex items-start justify-between gap-3 rounded-md px-2 py-2 text-sm hover:bg-navy-50" data-testid="stale-booking">
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-navy-700 tabular-nums">{b.code}</p>
                  <p className="truncate text-ink-muted">
                    {locale === "hi" ? b.category.nameHi : b.category.nameEn} · {b.customerName ?? "—"} · {b.city}
                  </p>
                  <p className="text-xs text-ink-muted">
                    {formatDayIST(b.scheduledDate, locale)} · {t.slots[b.timeSlot]}
                  </p>
                  <p data-testid="stale-reason" className={cn("text-xs font-semibold", b.reason === "no_pin" || b.reason === "exhausted" ? "text-red-600" : "text-ink-muted")}>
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
  );
}

/** The latest booking events in scope (`booking.view`). */
function RecentActivity({ t, locale, events }: { t: Messages; locale: Locale; events: Board["recentEvents"] }) {
  const d = t.admin.dash;
  const label = (e: Board["recentEvents"][number]) => {
    if (e.event in d.events && e.event !== "status" && e.event !== "other") return d.events[e.event as keyof typeof d.events];
    if (e.toStatus) return fmt(d.events.status, { status: t.status[e.toStatus as BookingStatus] });
    return d.events.other;
  };
  return (
    <section aria-labelledby="activity-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4">
      <h2 id="activity-title" className="flex items-center gap-2 font-semibold">
        <Activity aria-hidden="true" className="size-4 text-navy-700" />
        {d.activityTitle}
      </h2>
      {events.length === 0 ? (
        <p className="text-sm text-ink-muted">{d.activityEmpty}</p>
      ) : (
        <ol className="divide-y divide-border" data-testid="recent-activity">
          {events.map((e) => (
            <li key={e.id} className="flex items-baseline gap-3 py-2 text-sm">
              <time dateTime={e.createdAt.toISOString()} className="w-16 shrink-0 text-xs text-ink-muted tabular-nums">
                {formatTimeIST(e.createdAt, locale)}
              </time>
              <span className="min-w-0 flex-1">
                <span className="font-semibold tabular-nums">{e.code}</span> · {label(e)}
                <span className="text-ink-muted"> · {d.actors[e.actorType]}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** A staff member with no widgets (shouldn't happen with the six roles): the heading and where their work is. */
function LimitedBoard({ t }: { t: Messages }) {
  return (
    <p className="max-w-xl text-sm text-ink-muted" data-testid="dashboard-limited">
      {t.admin.access.limited}
    </p>
  );
}
