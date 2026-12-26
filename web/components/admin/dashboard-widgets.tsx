import type { ReactNode } from "react";
import Link from "next/link";
import { CalendarDays, Globe, IndianRupee, MapPin, PieChart, Plus, TrafficCone, UserPlus, Users, type LucideIcon } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import { topWithOther } from "@/lib/admin/dashboard-widgets";
import type { getCollectionsToday, getFieldAgentBoard, getPartnersNow, getTodayBreakdown, getWeeklyTrends } from "@/lib/data/admin-dashboard-widgets";
import { buttonVariants } from "@/components/ui/button";
import { BarList, MiniMap, Sparkline } from "./dashboard-charts";
import { PartnerStatusChip } from "./partner-status-chip";

/*
 * Dashboard v2 cards (AC-T03, 09 §4). Server components: the page fetches, these draw.
 */

type D = Messages["admin"]["dash"];

export function Card({ id, title, Icon, testId, children }: { id: string; title: string; Icon: LucideIcon; testId: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4" data-testid={testId}>
      <h2 id={id} className="flex items-center gap-2 font-semibold">
        <Icon aria-hidden="true" className="size-4 text-navy-700" />
        {title}
      </h2>
      {children}
    </section>
  );
}

/** `?city=` as a plain GET form (no JS). */
export function CityFilter({ cities, current, d }: { cities: readonly string[]; current: string | null; d: D }) {
  return (
    <form method="get" className="flex items-end gap-2" data-testid="city-filter">
      <label className="space-y-1 text-sm font-medium">
        <span className="block text-ink-muted">{d.cityLabel}</span>
        <select name="city" defaultValue={current ?? ""} className="h-10 rounded-md border border-border bg-surface px-2 text-sm">
          <option value="">{d.allCities}</option>
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className={buttonVariants({ variant: "outline", size: "sm" })}>
        {d.cityApply}
      </button>
    </form>
  );
}

/** New booking, Dispatch queue, Onboard partner — the ones this role may use. */
export function QuickActions({ locale, d, can }: { locale: Locale; d: D; can: { newBooking: boolean; dispatch: boolean; onboard: boolean } }) {
  const base = `/${locale}/admin`;
  const links = [
    can.newBooking && { href: `${base}/bookings/new`, label: d.quickNew, Icon: Plus, primary: true },
    can.dispatch && { href: `${base}/dispatch`, label: d.quickDispatch, Icon: TrafficCone, primary: false },
    can.onboard && { href: `${base}/partners/new`, label: d.quickOnboard, Icon: UserPlus, primary: false },
  ].filter((l) => l !== false);
  if (links.length === 0) return null;
  return (
    <nav aria-label={d.quickTitle} className="flex flex-wrap gap-2" data-testid="quick-actions">
      {links.map(({ href, label, Icon, primary }) => (
        <Link key={href} href={href} className={buttonVariants({ variant: primary ? "primary" : "outline", size: "sm" })}>
          <Icon aria-hidden="true" />
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function PartnersNowCard({ data, d, locale }: { data: Awaited<ReturnType<typeof getPartnersNow>>; d: D; locale: Locale }) {
  const online = data.dots.filter((p) => p.kind === "online").length;
  const stats = [
    { key: "online", label: d.partnersOnline, n: data.online, dot: "bg-green-600" },
    { key: "job", label: d.partnersOnJob, n: data.onJob, dot: "bg-blue-600" },
    { key: "offline", label: d.partnersOffline, n: data.offline, dot: "bg-border" },
  ];
  return (
    <Card id="partners-now-title" title={d.partnersTitle} Icon={Users} testId="partners-now">
      <dl className="grid grid-cols-3 gap-2">
        {stats.map((s) => (
          <div key={s.key} className="rounded-md bg-navy-50 p-2" data-stat={s.key}>
            <dt className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span aria-hidden="true" className={`size-2 rounded-full ${s.dot}`} />
              {s.label}
            </dt>
            <dd className="text-xl font-bold tabular-nums">{s.n}</dd>
          </div>
        ))}
      </dl>
      <MiniMap dots={data.dots} empty={d.mapEmpty} label={fmt(d.mapLabel, { online, job: data.dots.length - online })} />
      {data.dots.length > 0 ? <p className="text-xs text-ink-muted">{d.mapNote}</p> : null}
      <Link href={`/${locale}/admin/dispatch`} className="inline-flex items-center gap-1 text-sm font-semibold text-navy-700 hover:underline">
        <MapPin aria-hidden="true" className="size-4" />
        {d.quickDispatch}
      </Link>
    </Card>
  );
}

export function TodayBreakdownCard({ data, d, locale }: { data: Awaited<ReturnType<typeof getTodayBreakdown>>; d: D; locale: Locale }) {
  const services = topWithOther(data.byService, 6);
  const serviceRows = services.rows.map((r) => ({ key: r.id, label: locale === "hi" ? r.nameHi : r.nameEn, n: r.n }));
  if (services.other !== null) serviceRows.push({ key: "other", label: d.other, n: services.other });
  const cityRows = [...data.byCity].sort((a, b) => b.n - a.n).map((r) => ({ key: r.city, label: r.city, n: r.n }));
  return (
    <Card id="today-breakdown-title" title={d.todayByService} Icon={PieChart} testId="today-breakdown">
      {serviceRows.length === 0 ? (
        <p className="text-sm text-ink-muted">{d.nothingToday}</p>
      ) : (
        <>
          <BarList rows={serviceRows} testId="today-by-service" />
          <h3 className="pt-1 text-sm font-semibold">{d.todayByCity}</h3>
          <BarList rows={cityRows} testId="today-by-city" />
        </>
      )}
    </Card>
  );
}

export function WeeklyCard({ data, d, locale }: { data: Awaited<ReturnType<typeof getWeeklyTrends>>; d: D; locale: Locale }) {
  const from = formatDayIST(data.days[0]!, locale);
  const to = formatDayIST(data.days.at(-1)!, locale);
  const facts = [
    { key: "rating", label: d.weekRating, value: data.rating === null ? d.none : `★ ${data.rating.toFixed(1)}`, hint: fmt(d.weekRatingCount, { n: data.ratingCount }) },
    { key: "on-time", label: d.weekOnTime, value: data.onTimePercent === null ? d.none : `${data.onTimePercent}%`, hint: fmt(d.weekOnTimeHint, { n: data.arrivals }) },
    { key: "assign", label: d.weekAssign, value: data.avgAssignMinutes === null ? d.none : fmt(d.minutes, { n: data.avgAssignMinutes }), hint: d.weekAssignHint },
  ];
  return (
    <Card id="week-title" title={d.weekTitle} Icon={CalendarDays} testId="weekly">
      <div className="flex items-end gap-3">
        <div className="shrink-0">
          <p className="text-xs text-ink-muted">{d.weekBookings}</p>
          <p className="text-2xl font-bold tabular-nums" data-testid="week-total">
            {data.total}
          </p>
        </div>
        <Sparkline values={data.counts} label={fmt(d.weekSpark, { from, to, values: data.counts.join(", ") })} className="text-navy-700" />
      </div>
      {/* Sized by the card, not the screen: in a narrow side column each fact is a row (label and
          hint left, value right); from 28rem of card width the three sit side by side as tiles. */}
      <div className="@container">
        <dl className="grid grid-cols-1 gap-2 @md:grid-cols-3">
          {facts.map((f) => (
            <div key={f.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md bg-navy-50 p-2 @md:block" data-fact={f.key}>
              <dt className="text-xs text-ink-muted">{f.label}</dt>
              <dd className="col-start-2 row-span-2 row-start-1 text-lg font-bold tabular-nums">{f.value}</dd>
              <dd className="text-xs text-ink-muted">{f.hint}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

export function FieldAgentCard({ data, t, locale }: { data: Awaited<ReturnType<typeof getFieldAgentBoard>>; t: Messages; locale: Locale }) {
  const d = t.admin.dash;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card id="field-title" title={d.fieldTitle} Icon={UserPlus} testId="field-onboardings">
        <p className="text-xs text-ink-muted">{fmt(d.fieldSince, { date: formatDayIST(data.weekStart, locale) })}</p>
        <p className="text-3xl font-bold tabular-nums" data-testid="field-count">
          {data.onboardedCount}
        </p>
        {data.onboarded.length === 0 ? (
          <p className="text-sm text-ink-muted">{d.fieldEmpty}</p>
        ) : (
          <ul className="divide-y divide-border">
            {data.onboarded.map((m) => (
              <li key={m.id}>
                <Link href={`/${locale}/admin/partners/${m.id}`} className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm hover:bg-navy-50">
                  <span className="truncate font-medium">{m.name ?? "—"}</span>
                  <PartnerStatusChip status={m.status} label={t.admin.pt.statuses[m.status]} />
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Link href={`/${locale}/admin/partners/new`} className={buttonVariants({ size: "sm" })}>
          <Plus aria-hidden="true" />
          {d.fieldOnboard}
        </Link>
      </Card>
      <Card id="docs-title" title={t.admin.pt.tabs.pending_review} Icon={Users} testId="field-documents">
        <p className="text-sm" data-testid="pending-documents">
          {data.pendingDocuments === 0 ? d.docsNone : data.pendingDocuments === 1 ? d.docsOne : fmt(d.docsMany, { n: data.pendingDocuments })}
        </p>
        {data.pendingDocuments > 0 ? (
          <Link href={`/${locale}/admin/partners`} className="inline-flex text-sm font-semibold text-navy-700 hover:underline">
            {d.docsOpen}
          </Link>
        ) : null}
      </Card>
    </div>
  );
}

export function FinanceCard({
  data,
  payoutsDue = null,
  payments = null,
  t,
  locale,
}: {
  data: Awaited<ReturnType<typeof getCollectionsToday>>;
  /** Partners GharCare owes at this week's cut-off (P7-T06); null without `payout.manage`. */
  payoutsDue?: { partners: number; paise: number } | null;
  /** AC-T15: bookings whose online payment needs a follow-up, and refunds still on their way. */
  payments?: { followUps: number; refundsPending: number } | null;
  t: Messages;
  locale: Locale;
}) {
  const d = t.admin.dash;
  const total = data.reduce((s, r) => s + r.paise, 0);
  return (
    <Card id="finance-title" title={d.financeTitle} Icon={IndianRupee} testId="finance">
      {data.length === 0 ? (
        <p className="text-sm text-ink-muted">{d.financeEmpty}</p>
      ) : (
        <table className="w-full text-sm">
          <tbody className="divide-y divide-border">
            {data.map((r) => (
              <tr key={r.method} data-method={r.method}>
                <th scope="row" className="py-1.5 text-left font-medium">
                  {t.admin.cu.methods[r.method]}
                </th>
                <td className="py-1.5 text-right text-ink-muted">{fmt(d.financeCount, { n: r.n })}</td>
                <td className="py-1.5 text-right font-semibold tabular-nums">{formatINR(r.paise, locale)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="py-1.5 text-left font-semibold">
                {d.financeTotal}
              </th>
              <td />
              <td className="py-1.5 text-right font-bold tabular-nums" data-testid="finance-total">
                {formatINR(total, locale)}
              </td>
            </tr>
          </tbody>
        </table>
      )}
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {payments ? (
          <div className="rounded-md bg-navy-50 p-2" data-testid="finance-payments">
            <dt className="font-medium">
              <Link href={`/${locale}/admin/payments${payments.followUps > 0 ? "?tab=follow_up" : ""}`} className="text-navy-700 hover:underline">
                {d.paymentsTile}
              </Link>
            </dt>
            <dd className={cn("text-xs", payments.followUps > 0 ? "font-semibold text-amber-800" : "text-ink-muted")}>
              {fmt(d.paymentsTileLine, { followUps: payments.followUps, refunds: payments.refundsPending })}
            </dd>
          </div>
        ) : null}
        {payoutsDue ? (
          <div className="rounded-md bg-navy-50 p-2" data-testid="finance-payouts">
            <dt className="font-medium">
              <Link href={`/${locale}/admin/payouts`} className="text-navy-700 hover:underline">
                {d.payoutsDue}
              </Link>
            </dt>
            <dd className="text-xs text-ink-muted">
              {payoutsDue.partners > 0 ? fmt(t.admin.po.dashDue, { n: payoutsDue.partners, amount: formatINR(payoutsDue.paise, locale) }) : t.admin.po.dashNone}
            </dd>
          </div>
        ) : null}
      </dl>
    </Card>
  );
}

/** Content editor (AC-T24, 09 §7.8): how many pages still have placeholders or token errors. */
export function ContentCard({ d, locale, pagesToFix, banners }: { d: D; locale: Locale; pagesToFix: number; banners: { live: number; scheduled: number } }) {
  return (
    <Card id="content-title" title={d.contentTitle} Icon={Globe} testId="content-card">
      <p className={pagesToFix ? "text-sm font-semibold text-amber-800" : "text-sm text-ink-muted"} data-testid="content-attention">
        {pagesToFix ? fmt(d.contentPagesToFix, { n: pagesToFix }) : d.contentPagesReady}
      </p>
      <p className="text-sm text-ink-muted" data-testid="content-banners">
        {fmt(d.contentBanners, { live: banners.live, scheduled: banners.scheduled })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Link href={`/${locale}/admin/website/pages`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          {d.contentOpenPages}
        </Link>
        <Link href={`/${locale}/admin/website/banners`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          {d.contentOpenBanners}
        </Link>
      </div>
    </Card>
  );
}
