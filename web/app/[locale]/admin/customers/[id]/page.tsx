import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Ban, Phone, Plus } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission, seesFullPhones } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import { getCustomerForAdmin, listCustomerNotes, listCustomerPayments } from "@/lib/data/admin-customers";
import { listAddressesForUser } from "@/lib/data/addresses";
import { listBookingsForAdmin } from "@/lib/data/bookings";
import { addCustomerNoteAction, revealCustomerPhoneAction, setCustomerBlockedAction, setCustomerTagsAction } from "@/lib/actions/admin-customers";
import { isAppError } from "@/lib/errors";
import { countComplaintsFor } from "@/lib/data/complaints";
import { cn } from "@/lib/utils/cn";
import { formatDateIST, formatDateTimeIST, formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { telHref } from "@/lib/support/links";
import { StatusChip } from "@/components/shared/status-chip";
import { buttonVariants } from "@/components/ui/button";
import { PiiReveal } from "@/components/admin/kit/pii-reveal";
import { CustomerBlockButton, CustomerNoteForm, CustomerTags } from "@/components/admin/customer-actions";
import { AccountDeletedNote } from "@/components/admin/account-deleted-note";
import { UserDataExport } from "@/components/admin/user-data-export";
import { PrivacyRequestsPanel } from "@/components/admin/privacy-requests-panel";
import { MessageChoicesNote } from "@/components/admin/message-choices-note";
import { messageChoiceTimes } from "@/lib/data/message-choices";
import { exportUserDataAction } from "@/lib/actions/admin-exports";
import { listPlansForCustomer } from "@/lib/data/plans";
import { getActivePlans } from "@/lib/plans/cached";
import { customerPlanView, planReceiptNo } from "@/lib/plans/purchase";
import { addressLine, planDay, planName } from "@/lib/plans/view";
import { todayIST } from "@/lib/utils/dates";
import { PlanStateChip } from "@/components/plans/plan-state-chip";
import { SellPlanForm } from "@/components/admin/sell-plan-form";
import { sellPlanAction } from "@/lib/actions/admin-plans";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.cu.title} · ${t.admin.title}` };
}

const TABS = ["overview", "bookings", "addresses", "payments", "plans", "notes"] as const;
type Tab = (typeof TABS)[number];

const card = "space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4";

/**
 * A customer's profile for staff (AC-T05, 09 §6.2): header with tags and block / unblock, then
 * tabs in the URL (`?tab=`). Outside the staff member's cities (or not a customer) → 404.
 */
export default async function AdminCustomerPage({ params, searchParams }: PageProps<"/[locale]/admin/customers/[id]">) {
  const [{ id }, raw, t, locale] = await Promise.all([params, searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("customer.view", locale);
  const actor = session.actor;
  const tab: Tab = TABS.find((x) => x === raw.tab) ?? "overview";

  let customer;
  try {
    customer = await getCustomerForAdmin(actor, id);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  }

  const complaintCount = await countComplaintsFor(actor, { customerId: customer.id });
  const c = t.admin.cu;
  const k = t.admin.kit;
  const base = `/${locale}/admin/customers/${id}`;
  const canNote = hasPermission(actor, "customer.note");
  const canBlock = hasPermission(actor, "customer.block");
  const canBook = hasPermission(actor, "booking.create_assisted");
  const canSeeBookings = hasPermission(actor, "booking.view");
  const tabs = TABS.filter((x) => x !== "bookings" || canSeeBookings);

  return (
    <div className="space-y-5">
      <Link href={`/${locale}/admin/customers`} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-navy-700 hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        {c.back}
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold">
            {customer.name ?? "—"}
            {customer.deletedAt ? (
              <span className="rounded-full bg-navy-50 px-2.5 py-0.5 text-sm font-semibold text-navy-700" data-testid="customer-status">
                {customer.anonymisedAt ? t.admin.privacy.erasedChip : t.admin.privacy.deletedChip}
              </span>
            ) : customer.isBlocked ? (
              <span className="rounded-full bg-red-50 px-2.5 py-0.5 text-sm font-semibold text-red-600" data-testid="customer-status">
                {c.statuses.blocked}
              </span>
            ) : (
              <span className="rounded-full bg-green-50 px-2.5 py-0.5 text-sm font-semibold text-green-700" data-testid="customer-status">
                {c.statuses.active}
              </span>
            )}
          </h1>
          <p className="text-sm text-ink-muted">
            {customer.anonymisedAt ? null : seesFullPhones(actor) ? (
              <a href={telHref(customer.phone)} className="inline-flex items-center gap-1 font-semibold text-navy-700 tabular-nums hover:underline">
                <Phone aria-hidden="true" className="size-4" />
                {customer.phone}
              </a>
            ) : (
              <PiiReveal masked={maskPhone(customer.phone)} target={customer.id} action={revealCustomerPhoneAction} labels={k} />
            )}
            {customer.city ? ` · ${customer.city}` : null}
            {complaintCount !== null ? " · " : null}
            {complaintCount !== null ? (
              <Link href={`/${locale}/admin/complaints?status=all&customer=${customer.id}`} className="font-semibold text-navy-700 hover:underline" data-testid="complaints-count-link">
                {fmt(t.admin.cp.countLink, { n: complaintCount })}
              </Link>
            ) : null}
          </p>
        </div>
        {canBook && !customer.isBlocked && !customer.deletedAt ? (
          <Link href={`/${locale}/admin/bookings/new?customer=${customer.id}`} className={buttonVariants({ size: "sm" })}>
            <Plus aria-hidden="true" />
            {c.newBooking}
          </Link>
        ) : null}
      </header>

      <AccountDeletedNote deletedAt={customer.deletedAt} anonymisedAt={customer.anonymisedAt} locale={locale} t={t.admin.privacy} />

      {customer.isBlocked ? (
        <p role="note" className="flex items-start gap-2 rounded-md border border-red-600/30 bg-red-50 p-3 text-sm text-ink" data-testid="customer-blocked">
          <Ban aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-600" />
          {fmt(c.blockedBanner, {
            date: customer.blockedAt ? formatDateTimeIST(customer.blockedAt, locale) : "—",
            name: customer.blockedByName ?? "—",
            reason: customer.blockedReason ?? "—",
          })}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="min-w-0 space-y-5 lg:col-span-2">
          <nav aria-label={c.tabsLabel} className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1">
            {tabs.map((x) => (
              <Link
                key={x}
                href={x === "overview" ? base : `${base}?tab=${x}`}
                aria-current={x === tab ? "page" : undefined}
                className={cn(
                  "-mb-px shrink-0 border-b-2 px-3 py-2.5 text-sm font-semibold",
                  x === tab ? "border-navy-700 text-navy-700" : "border-transparent text-ink-muted hover:text-ink",
                )}
              >
                {c.tabs[x]}
              </Link>
            ))}
          </nav>

          {tab === "overview" ? (
            <section aria-label={c.tabs.overview} className={card}>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3" data-testid="customer-overview">
                {(
                  [
                    [c.ltv, formatINR(customer.lifetimePaise, locale)],
                    [c.bookings, String(customer.bookings)],
                    [c.completed, String(customer.completed)],
                    [c.cancelledByThem, String(customer.cancelledByThem)],
                    [c.rating, customer.ratingAvg === null ? c.noRating : fmt(c.ratingValue, { rating: customer.ratingAvg.toFixed(1), count: customer.ratings })],
                    [c.lastBooking, customer.lastBookingAt ? formatDateIST(customer.lastBookingAt, locale) : "—"],
                    [c.memberSince, formatDateIST(customer.createdAt, locale)],
                    [c.language, c.languages[customer.preferredLocale]],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs font-semibold text-ink-muted">{label}</dt>
                    <dd className="text-lg font-semibold tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {tab === "bookings" && canSeeBookings ? await bookingsPanel() : null}
          {tab === "addresses" ? await addressesPanel() : null}
          {tab === "payments" ? await paymentsPanel() : null}
          {tab === "plans" ? await plansPanel() : null}
          {tab === "notes" ? await notesPanel() : null}
        </div>

        <div className="min-w-0 space-y-5">
          <section aria-labelledby="customer-tags-title" className={card}>
            <h2 id="customer-tags-title" className="font-semibold">
              {c.tagsTitle}
            </h2>
            <CustomerTags customerId={customer.id} tags={customer.tags} canEdit={canNote} action={setCustomerTagsAction} t={c} te={t.errors} />
          </section>
          {canBlock ? (
            <section aria-labelledby="customer-actions-title" className={card}>
              <h2 id="customer-actions-title" className="font-semibold">
                {c.actionsTitle}
              </h2>
              <CustomerBlockButton customerId={customer.id} blocked={customer.isBlocked} action={setCustomerBlockedAction} t={c} te={t.errors} />
            </section>
          ) : null}
        </div>

        {/* Privacy across the full width (it is the longest card): the short choices and export in a narrow
            column, the request log (its fields in one row when there is room) in the wide one. */}
        {hasPermission(actor, "privacy.requests") ? (
          <section aria-labelledby="customer-privacy-title" className={cn(card, "lg:col-span-3")}>
            <h2 id="customer-privacy-title" className="font-semibold">
              {t.admin.privacy.title}
            </h2>
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
              <div className="min-w-0 space-y-3">
                <MessageChoicesNote times={await messageChoiceTimes(customer.id)} partner={false} locale={locale} t={t.admin.privacy} />
                <UserDataExport userId={customer.id} action={exportUserDataAction} t={t.admin.privacy} />
              </div>
              <div className="min-w-0">
                <PrivacyRequestsPanel actor={actor} userId={customer.id} locale={locale} t={t.admin.pr} te={t.errors} />
              </div>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );

  // The tab panels (only the open one is loaded).
  async function bookingsPanel() {
    const { items, total } = await listBookingsForAdmin(actor, { customerId: id, pageSize: 50 });
    return (
      <section aria-label={c.tabs.bookings} className={card}>
        {items.length === 0 ? (
          <p className="text-sm text-ink-muted">{c.noBookings}</p>
        ) : (
          <ul className="divide-y divide-border" data-testid="customer-bookings">
            {items.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span>
                  <Link href={`/${locale}/admin/bookings/${b.id}`} className="font-semibold text-navy-700 tabular-nums hover:underline">
                    {b.code}
                  </Link>
                  <span className="text-ink-muted">
                    {" "}
                    · {locale === "hi" ? b.category.nameHi : b.category.nameEn} · {b.city} · {formatDayIST(b.scheduledDate, locale)}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="tabular-nums">{formatINR(b.totalDuePaise, locale)}</span>
                  <StatusChip status={b.status} label={t.status[b.status]} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {total > 0 ? (
          <Link href={`/${locale}/admin/bookings?customer=${id}`} className="inline-flex text-sm font-semibold text-navy-700 hover:underline">
            {fmt(c.allBookings, { n: total })}
          </Link>
        ) : null}
      </section>
    );
  }

  async function addressesPanel() {
    const list = await listAddressesForUser(actor, id);
    return (
      <section aria-label={c.tabs.addresses} className={card}>
        {list.length === 0 ? (
          <p className="text-sm text-ink-muted">{c.noAddresses}</p>
        ) : (
          <ul className="space-y-3" data-testid="customer-addresses">
            {list.map((a) => (
              <li key={a.id} className="rounded-md border border-border p-3 text-sm">
                <p className="font-semibold">
                  {a.label}
                  {a.isDefault ? <span className="ml-2 rounded-full bg-navy-50 px-2 py-0.5 text-xs text-navy-700">{c.defaultAddress}</span> : null}
                </p>
                <p className="text-ink-muted">{[a.line1, a.landmark, a.area, a.city, a.pincode].filter(Boolean).join(", ")}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  }

  async function paymentsPanel() {
    const list = await listCustomerPayments(actor, id);
    return (
      <section aria-label={c.tabs.payments} className={card}>
        {list.length === 0 ? (
          <p className="text-sm text-ink-muted">{c.noPayments}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-120 text-left text-sm" data-testid="customer-payments">
              <thead className="text-xs text-ink-muted">
                <tr>
                  <th className="py-2 font-semibold">{c.colDate}</th>
                  <th className="py-2 font-semibold">{c.colBooking}</th>
                  <th className="py-2 font-semibold">{c.colMethod}</th>
                  <th className="py-2 font-semibold">{c.colPayStatus}</th>
                  <th className="py-2 text-right font-semibold">{c.colAmount}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 whitespace-nowrap">{formatDateTimeIST(p.createdAt, locale)}</td>
                    <td className="py-2">
                      <Link href={`/${locale}/admin/bookings/${p.bookingId}`} className="font-semibold text-navy-700 tabular-nums hover:underline">
                        {p.code}
                      </Link>
                    </td>
                    <td className="py-2">
                      {c.methods[p.method]} · {c.payees[p.paidTo]}
                    </td>
                    <td className="py-2">{c.payStatuses[p.status]}</td>
                    <td className="py-2 text-right tabular-nums">{formatINR(p.amountPaise, locale)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  }

  // AMC plans (P9-T08, 06 §18.2): what they bought, and Sell a plan by phone.
  async function plansPanel() {
    const pl = c.pl;
    const canSell = hasPermission(actor, "plan.sell") && !customer!.isBlocked && !customer!.deletedAt;
    const [list, onSale, saved] = await Promise.all([
      listPlansForCustomer(actor, id),
      canSell ? getActivePlans() : Promise.resolve([]),
      canSell ? listAddressesForUser(actor, id) : Promise.resolve([]),
    ]);
    // Staff sell only for homes in their own cities (the service checks it again).
    const homes = saved.filter((a) => hasPermission(actor, "plan.sell", a.city));
    const today = todayIST();
    return (
      <>
        {raw.sold === "1" ? (
          <p role="status" className="rounded-md bg-green-50 p-3 text-sm font-semibold text-green-700">
            {pl.sold}
          </p>
        ) : null}
        <section aria-label={c.tabs.plans} className={card}>
          {list.length === 0 ? (
            <p className="text-sm text-ink-muted">{pl.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-150 text-left text-sm" data-testid="customer-plans">
                <thead className="text-xs text-ink-muted">
                  <tr>
                    <th className="py-2 pr-4 font-semibold">{pl.colReceipt}</th>
                    <th className="py-2 pr-4 font-semibold">{pl.colPlan}</th>
                    <th className="py-2 pr-4 font-semibold">{pl.colHome}</th>
                    <th className="py-2 pr-4 font-semibold">{pl.colVisits}</th>
                    <th className="py-2 pr-4 font-semibold">{pl.colValid}</th>
                    <th className="py-2 text-right font-semibold">{pl.colPaid}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {list.map((r) => {
                    const view = customerPlanView(r.plan, today);
                    return (
                      <tr key={r.plan.id} data-customer-plan={r.plan.id}>
                        <td className="py-2 pr-4 font-mono text-xs whitespace-nowrap">{planReceiptNo(r.plan.id)}</td>
                        <td className="py-2 pr-4">
                          <span className="block font-semibold">{planName(r.plan, locale)}</span>
                          <PlanStateChip view={view} label={t.plans.states[view]} />
                        </td>
                        <td className="py-2 pr-4">{r.addressLabel} · {addressLine({ line: r.addressLine, area: r.addressArea, city: r.addressCity })}</td>
                        <td className="py-2 pr-4 tabular-nums">{fmt(pl.visitsUsed, { used: r.plan.visitsUsed, visits: r.plan.visits })}</td>
                        <td className="py-2 pr-4 whitespace-nowrap">{r.plan.endsOn ? planDay(r.plan.endsOn, locale) : "—"}</td>
                        <td className="py-2 text-right">
                          <span className="block tabular-nums">{formatINR(r.plan.pricePaise, locale)}</span>
                          <span className="block text-xs text-ink-muted">
                            {t.plans.methods[r.plan.method]}
                            {r.soldByName ? ` · ${fmt(pl.soldBy, { name: r.soldByName })}` : null}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        {canSell ? (
          <section aria-labelledby="sell-plan-title" className={card}>
            <h2 id="sell-plan-title" className="font-semibold">
              {pl.sellTitle}
            </h2>
            {onSale.length === 0 ? (
              <p className="text-sm text-ink-muted">{pl.noPlans}</p>
            ) : homes.length === 0 ? (
              <p className="text-sm text-ink-muted">{saved.length === 0 ? pl.noAddresses : pl.noHomesHere}</p>
            ) : (
              <SellPlanForm
                customerId={id}
                plans={onSale.map((x) => ({ id: x.id, name: `${planName(x, locale)} · ${formatINR(x.pricePaise, locale)}` }))}
                addresses={homes.map((a) => ({ id: a.id, name: `${a.label} · ${addressLine({ line: a.line1, area: a.area, city: a.city })}` }))}
                action={sellPlanAction}
                done={`${base}?tab=plans&sold=1`}
                t={pl}
                te={t.errors}
              />
            )}
          </section>
        ) : null}
      </>
    );
  }

  async function notesPanel() {
    const notes = await listCustomerNotes(actor, id);
    return (
      <section aria-label={c.tabs.notes} className={card}>
        {canNote ? <CustomerNoteForm customerId={id} action={addCustomerNoteAction} t={c} te={t.errors} /> : null}
        {notes.length === 0 ? (
          <p className="text-sm text-ink-muted">{c.noNotes}</p>
        ) : (
          <ol className="space-y-3" data-testid="customer-notes">
            {notes.map((n) => (
              <li key={n.id} className="border-l-2 border-border pl-3 text-sm">
                <p className="whitespace-pre-line">{n.body}</p>
                <p className="text-xs text-ink-muted">{fmt(c.noteBy, { name: n.authorName ?? "—", when: formatDateTimeIST(n.createdAt, locale) })}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
    );
  }
}
