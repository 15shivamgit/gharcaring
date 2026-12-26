import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listInvoicesForAdmin, listPaymentFollowUps, listPaymentsForAdmin } from "@/lib/data/admin-payments";
import { exportGstAction, exportPaymentsAction } from "@/lib/actions/admin-payments";
import { PAYMENT_TABS, parseMonth, parsePaymentFilters, parsePaymentTab, paymentsQuery, type PaymentFilters } from "@/lib/payments/admin-filters";
import { paymentMethods, paymentTxnStatuses } from "@/lib/db/schema/enums";
import type { Actor } from "@/lib/auth/actor";
import { formatDateIST, formatDateTimeIST, todayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { ExportMenu } from "@/components/admin/kit/export-menu";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pm.title} · ${t.admin.title}` };
}

const field = "h-10 rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";
const th = "px-4 py-3";
const td = "px-4 py-3 align-top";
const head = "border-b border-border bg-navy-50 text-xs font-semibold tracking-wide text-ink-muted uppercase";

/**
 * Finance views (AC-T15, 09 §6.5): payments found by booking code or Razorpay id, failed-payment
 * follow-up, invoices with re-download, and the payments / GST-month CSVs. `payment.view`, the
 * staff's cities.
 */
export default async function AdminPaymentsPage({ searchParams }: PageProps<"/[locale]/admin/payments">) {
  const [query, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("payment.view", locale);
  const tab = parsePaymentTab(query.tab);
  const p = t.admin.pm;
  const base = `/${locale}/admin/payments`;

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{p.title}</h1>
      <p className="text-sm text-ink-muted">{p.intro}</p>
      <nav aria-label={p.tabsLabel} className="grid max-w-md grid-cols-3 gap-1 rounded-(--radius-lg) bg-navy-50 p-1" data-testid="payments-tabs">
        {PAYMENT_TABS.map((key) => (
          <Link
            key={key}
            href={key === "payments" ? base : `${base}?tab=${key}`}
            aria-current={key === tab ? "page" : undefined}
            className={cn(
              "flex min-h-10 items-center justify-center rounded-[10px] px-2 text-sm font-semibold",
              key === tab ? "bg-surface text-navy-700 shadow-sm dark:bg-navy-100" : "text-ink-muted hover:text-ink",
            )}
          >
            {p.tabs[key]}
          </Link>
        ))}
      </nav>
      {tab === "payments" ? (
        <PaymentsTab actor={session.actor} filters={parsePaymentFilters(query, new Date())} base={base} t={t} locale={locale} />
      ) : tab === "follow_up" ? (
        <FollowUpTab actor={session.actor} t={t} locale={locale} />
      ) : (
        <InvoicesTab
          actor={session.actor}
          month={parseMonth(query.month, new Date())}
          q={typeof query.q === "string" ? query.q.trim().slice(0, 60) : ""}
          base={base}
          t={t}
          locale={locale}
        />
      )}
    </div>
  );
}

function exportLabels(p: Messages["admin"]["pm"], exportCsv: string) {
  return { exportCsv, exporting: p.exporting, exported: p.exported, exportCapped: p.exportCapped, exportFailed: p.exportFailed };
}

function Empty({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted" data-testid={testId}>
      {children}
    </p>
  );
}

async function PaymentsTab({ actor, filters, base, t, locale }: { actor: Actor; filters: PaymentFilters; base: string; t: Messages; locale: Locale }) {
  const { rows, more, totals } = await listPaymentsForAdmin(actor, filters);
  const p = t.admin.pm;
  const pay = t.admin.bk.pay;
  const money = (paise: number) => formatINR(paise, locale);
  const today = todayIST(new Date());
  return (
    <>
      {/* The filters take the whole row on phones (Download CSV wraps below); beside it from md. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <form method="get" action={base} aria-label={p.filtersLabel} className="flex grow basis-full flex-wrap items-end gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 md:basis-0" data-testid="payments-filters">
          <label className="min-w-40 flex-1 space-y-1 text-xs font-medium text-ink-muted">
            <span className="block">{p.search}</span>
            <input type="search" name="q" defaultValue={filters.q} placeholder={p.searchPlaceholder} className={cn(field, "w-full")} />
          </label>
          <label className="grow space-y-1 text-xs font-medium text-ink-muted sm:grow-0">
            <span className="block">{p.method}</span>
            <select name="method" defaultValue={filters.method ?? ""} className={cn(field, "w-full")}>
              <option value="">{p.all}</option>
              {paymentMethods.map((m) => (
                <option key={m} value={m}>
                  {pay.methods[m]}
                </option>
              ))}
            </select>
          </label>
          <label className="grow space-y-1 text-xs font-medium text-ink-muted sm:grow-0">
            <span className="block">{p.status}</span>
            <select name="status" defaultValue={filters.status ?? ""} className={cn(field, "w-full")}>
              <option value="">{p.all}</option>
              {paymentTxnStatuses.map((s) => (
                <option key={s} value={s}>
                  {pay.statuses[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="grow space-y-1 text-xs font-medium text-ink-muted sm:grow-0">
            <span className="block">{p.from}</span>
            <input type="date" name="from" defaultValue={filters.from} max={today} className={cn(field, "w-full")} />
          </label>
          <label className="grow space-y-1 text-xs font-medium text-ink-muted sm:grow-0">
            <span className="block">{p.to}</span>
            <input type="date" name="to" defaultValue={filters.to} max={today} className={cn(field, "w-full")} />
          </label>
          <Button type="submit" size="sm" variant="outline" className="h-10 grow sm:grow-0">
            {p.apply}
          </Button>
        </form>
        <ExportMenu action={exportPaymentsAction} query={paymentsQuery(filters)} labels={exportLabels(p, p.exportCsv)} />
      </div>
      {filters.q ? <p className="text-sm text-ink-muted">{p.searchAnyDate}</p> : null}

      <p className="flex flex-wrap gap-x-6 gap-y-1 font-semibold" data-testid="payments-totals">
        {fmt(p.totals, { n: totals.count, received: money(totals.receivedPaise), refunded: money(totals.refundedPaise) })}
      </p>

      {rows.length === 0 ? (
        <Empty testId="payments-empty">{filters.q ? fmt(p.notFound, { q: filters.q }) : p.empty}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full min-w-240 text-left text-sm" data-testid="payments-table">
            <thead className={head}>
              <tr>
                <th scope="col" className={th}>{p.colWhen}</th>
                <th scope="col" className={th}>{p.colBooking}</th>
                <th scope="col" className={th}>{p.colMethod}</th>
                <th scope="col" className={th}>{p.colStatus}</th>
                <th scope="col" className={cn(th, "text-right")}>{p.colAmount}</th>
                <th scope="col" className={th}>{p.colRazorpay}</th>
                <th scope="col" className={th}>{p.colInvoice}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id} data-testid="payment-row" data-status={r.status}>
                  <td className={cn(td, "whitespace-nowrap")}>{formatDateTimeIST(r.capturedAt ?? r.createdAt, locale)}</td>
                  <td className={td}>
                    <Link href={`/${locale}/admin/bookings/${r.bookingId}`} className="font-mono font-semibold whitespace-nowrap text-navy-700 hover:underline">
                      {r.bookingCode}
                    </Link>
                    {r.city ? <span className="block text-xs text-ink-muted">{r.city}</span> : null}
                  </td>
                  <td className={td}>
                    <span className="font-medium">{pay.methods[r.method]}</span>
                    <span className="block text-xs text-ink-muted">{pay.payees[r.paidTo]}</span>
                  </td>
                  <td className={td}>
                    <span className={cn("font-medium", r.status === "failed" ? "text-red-600" : r.status === "captured" ? "text-green-700" : "")}>{pay.statuses[r.status]}</span>
                    {r.refundedPaise > 0 && r.status !== "refunded" ? (
                      <span className="block text-xs font-medium text-orange-700">{fmt(pay.refunded, { amount: money(r.refundedPaise) })}</span>
                    ) : null}
                    {r.canRefund ? (
                      <Link href={`/${locale}/admin/bookings/${r.bookingId}#admin-payments`} className="block text-xs font-semibold text-navy-700 underline" data-testid="payment-refund">
                        {p.refund}
                      </Link>
                    ) : null}
                  </td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{money(r.amountPaise)}</td>
                  <td className={cn(td, "font-mono text-xs")}>
                    {r.razorpayPaymentId || r.razorpayOrderId ? (
                      <>
                        {r.razorpayPaymentId ? <span className="block">{r.razorpayPaymentId}</span> : null}
                        {r.razorpayOrderId ? <span className="block text-ink-muted">{r.razorpayOrderId}</span> : null}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={cn(td, "text-xs")}>
                    {r.invoiceNumber ? (
                      <a href={`/api/bookings/${r.bookingId}/invoice?lang=${locale}`} target="_blank" rel="noopener" className="font-mono text-navy-700 underline">
                        {r.invoiceNumber}
                      </a>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more ? (
        <p className="text-sm text-ink-muted" data-testid="payments-more">
          {fmt(p.more, { n: rows.length })}
        </p>
      ) : null}
    </>
  );
}

async function FollowUpTab({ actor, t, locale }: { actor: Actor; t: Messages; locale: Locale }) {
  const rows = await listPaymentFollowUps(actor);
  const p = t.admin.pm;
  const pay = t.admin.bk.pay;
  return (
    <>
      <p className="text-sm text-ink-muted">{p.followUpIntro}</p>
      {rows.length === 0 ? (
        <Empty testId="follow-up-empty">{p.followUpEmpty}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full min-w-200 text-left text-sm" data-testid="follow-up-table">
            <thead className={head}>
              <tr>
                <th scope="col" className={th}>{p.colBooking}</th>
                <th scope="col" className={th}>{p.colCustomer}</th>
                <th scope="col" className={cn(th, "text-right")}>{p.colAmount}</th>
                <th scope="col" className={th}>{p.colLastTry}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.bookingId} data-testid="follow-up-row">
                  <td className={td}>
                    <Link href={`/${locale}/admin/bookings/${r.bookingId}`} className="font-mono font-semibold whitespace-nowrap text-navy-700 hover:underline">
                      {r.bookingCode}
                    </Link>
                    {r.city ? <span className="block text-xs text-ink-muted">{r.city}</span> : null}
                  </td>
                  <td className={td}>
                    <span className="block font-medium">{r.customerName ?? p.noName}</span>
                    {r.phone ? (
                      r.fullPhone ? (
                        <a href={`tel:${r.phone}`} className="text-xs text-navy-700 underline">
                          {fmt(p.call, { phone: r.phone })}
                        </a>
                      ) : (
                        <span className="text-xs text-ink-muted">{r.phone}</span>
                      )
                    ) : null}
                  </td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{formatINR(r.amountPaise, locale)}</td>
                  <td className={td}>
                    <span className={cn("font-medium", r.lastStatus === "failed" ? "text-red-600" : "text-amber-800")}>
                      {r.lastStatus === "failed" ? pay.statuses.failed : p.dropped}
                    </span>
                    <span className="block text-xs text-ink-muted">
                      {formatDateTimeIST(r.lastAt, locale)} · {fmt(p.attempts, { n: r.attempts })}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

async function InvoicesTab({ actor, month, q, base, t, locale }: { actor: Actor; month: string; q: string; base: string; t: Messages; locale: Locale }) {
  const { rows, more } = await listInvoicesForAdmin(actor, { month, q });
  const p = t.admin.pm;
  const thisMonth = todayIST(new Date()).slice(0, 7);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <form method="get" action={base} aria-label={p.invoiceFiltersLabel} className="flex grow basis-full flex-wrap items-end gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 md:basis-0" data-testid="invoices-filters">
          <input type="hidden" name="tab" value="invoices" />
          <label className="space-y-1 text-xs font-medium text-ink-muted">
            <span className="block">{p.month}</span>
            <input type="month" name="month" defaultValue={month} max={thisMonth} className={field} />
          </label>
          <label className="min-w-56 flex-1 space-y-1 text-xs font-medium text-ink-muted">
            <span className="block">{p.search}</span>
            <input type="search" name="q" defaultValue={q} placeholder={p.invoiceSearchPlaceholder} className={cn(field, "w-full")} />
          </label>
          <Button type="submit" size="sm" variant="outline" className="h-10">
            {p.apply}
          </Button>
        </form>
        <ExportMenu action={exportGstAction} query={{ month }} labels={exportLabels(p, fmt(p.exportGst, { month: monthLabel(month, locale) }))} />
      </div>
      <p className="text-xs text-ink-muted">{p.gstNote}</p>
      {q ? <p className="text-sm text-ink-muted">{p.searchAnyDate}</p> : null}
      {rows.length === 0 ? (
        <Empty testId="invoices-empty">{q ? fmt(p.notFound, { q }) : fmt(p.invoicesEmpty, { month: monthLabel(month, locale) })}</Empty>
      ) : (
        <div className="overflow-x-auto rounded-(--radius-lg) border border-border bg-surface">
          <table className="w-full min-w-180 text-left text-sm" data-testid="invoices-table">
            <thead className={head}>
              <tr>
                <th scope="col" className={th}>{p.colInvoice}</th>
                <th scope="col" className={th}>{p.colDate}</th>
                <th scope="col" className={th}>{p.colBooking}</th>
                <th scope="col" className={cn(th, "text-right")}>{p.colAmount}</th>
                <th scope="col" className={th}>{p.colPdf}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id} data-testid="invoice-row">
                  <td className={cn(td, "font-mono")}>{r.number}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{formatDateIST(r.issuedAt, locale)}</td>
                  <td className={td}>
                    <Link href={`/${locale}/admin/bookings/${r.bookingId}`} className="font-mono font-semibold whitespace-nowrap text-navy-700 hover:underline">
                      {r.bookingCode}
                    </Link>
                  </td>
                  <td className={cn(td, "text-right font-semibold tabular-nums")}>{formatINR(r.amountPaise, locale)}</td>
                  <td className={cn(td, "space-x-3 whitespace-nowrap")}>
                    <a href={`/api/bookings/${r.bookingId}/invoice?lang=en`} target="_blank" rel="noopener" className="text-navy-700 underline">
                      {p.pdfEn}
                    </a>
                    <a href={`/api/bookings/${r.bookingId}/invoice?lang=hi`} target="_blank" rel="noopener" className="text-navy-700 underline" lang="hi">
                      {p.pdfHi}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {more ? <p className="text-sm text-ink-muted">{fmt(p.more, { n: rows.length })}</p> : null}
    </>
  );
}

/** "December 2026" / "दिसंबर 2026". */
function monthLabel(month: string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
}
