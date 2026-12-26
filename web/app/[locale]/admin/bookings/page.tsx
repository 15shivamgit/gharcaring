import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission, seesFullPhones } from "@/lib/auth/permissions";
import { Can } from "@/components/admin/can";
import { maskPhone } from "@/lib/auth/phone";
import { listBookingCitiesForAdmin, listBookingsForAdmin, type AdminBookingRow } from "@/lib/data/bookings";
import { listAllCategories } from "@/lib/data/catalog";
import { bookingFilters, bookingQuery, queryHref, type BookingQueryKey } from "@/lib/admin/booking-filters";
import { exportBookingsAction } from "@/lib/actions/admin-exports";
import { revealBookingPhoneAction } from "@/lib/actions/admin-pii";
import { bookingSources, bookingStatuses } from "@/lib/db/schema/enums";
import { formatDayIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { StatusChip } from "@/components/shared/status-chip";
import { Button, buttonVariants } from "@/components/ui/button";
import { DataTable, Pagination, type Column } from "@/components/admin/kit/data-table";
import { FilterChips, type FilterChip } from "@/components/admin/kit/filter-chips";
import { ColumnChooser } from "@/components/admin/kit/column-chooser";
import { SavedViews } from "@/components/admin/kit/saved-views";
import { ExportMenu } from "@/components/admin/kit/export-menu";
import { PiiReveal } from "@/components/admin/kit/pii-reveal";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.bk.title} · ${t.admin.title}` };
}

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";

/**
 * Staff bookings table (P2-T10, rebuilt on the admin kit in AC-T02; 09 §5, §6.1). Everything is in
 * the URL: the GET filter form, chips, header sorting, saved views and the export all read it.
 * 25 rows per page, newest first by default.
 */
export default async function AdminBookingsPage({ searchParams }: PageProps<"/[locale]/admin/bookings">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("booking.view", locale);
  const actor = session.actor;
  const query = bookingQuery(raw);
  const filters = bookingFilters(query, Number(raw.page) || 1);
  const [{ items, total, page, pageSize }, cities, categories] = await Promise.all([
    listBookingsForAdmin(actor, filters),
    listBookingCitiesForAdmin(actor),
    listAllCategories(actor),
  ]);
  const b = t.admin.bk;
  const k = t.admin.kit;
  const base = `/${locale}/admin/bookings`;
  const fullPhones = seesFullPhones(actor);
  const href = (changes: Partial<Record<BookingQueryKey | "page", string | undefined>>) => queryHref(base, query, changes);

  // One chip per active filter (the sort is not a filter).
  const category = categories.find((c) => c.id === query.service);
  const chipValues: Partial<Record<BookingQueryKey, [string, string | undefined]>> = {
    q: [b.search, query.q],
    status: [b.status, filters.status && t.status[filters.status]],
    city: [b.city, query.city],
    service: [b.service, category ? (locale === "hi" ? category.nameHi : category.nameEn) : query.service],
    source: [b.source, filters.source && b.sources[filters.source]],
    from: [b.from, query.from && formatDayIST(query.from, locale)],
    to: [b.to, query.to && formatDayIST(query.to, locale)],
    customer: [b.customerChip, query.customer && (items[0]?.customerId === query.customer ? (items[0].customerName ?? maskPhone(items[0].customerPhone)) : "—")],
  };
  const chips: FilterChip[] = Object.entries(chipValues).flatMap(([key, [label, value] = ["", undefined]]) =>
    value ? [{ key, label, value, removeHref: href({ [key]: undefined }) }] : [],
  );
  const sortKey = filters.sort ?? "newest";
  const sortDir = filters.dir ?? "desc";
  const viewQuery = queryHref("", query).replace(/^\?/, "");

  const columns: Column<AdminBookingRow>[] = [
    { key: "code", header: b.colCode, cell: (r) => r.code, sort: "newest", locked: true },
    {
      key: "customer",
      header: b.colCustomer,
      cell: (r) => (
        <>
          <span className="block font-medium">{r.customerName ?? "—"}</span>
          {fullPhones ? (
            <span className="block max-w-48 truncate text-xs text-ink-muted tabular-nums">{r.customerPhone}</span>
          ) : (
            <PiiReveal masked={maskPhone(r.customerPhone)} target={r.id} action={revealBookingPhoneAction} labels={k} />
          )}
        </>
      ),
    },
    {
      key: "service",
      header: b.colService,
      cell: (r) => (
        <>
          <span className="block">{locale === "hi" ? r.category.nameHi : r.category.nameEn}</span>
          <span className="text-xs text-ink-muted">{r.city}</span>
        </>
      ),
    },
    {
      key: "when",
      header: b.colWhen,
      sort: "when",
      className: "whitespace-nowrap",
      cell: (r) => (
        <>
          <span className="block">{formatDayIST(r.scheduledDate, locale)}</span>
          <span className="text-xs text-ink-muted">{t.slots[r.timeSlot]}</span>
        </>
      ),
    },
    { key: "status", header: b.colStatus, cell: (r) => <StatusChip status={r.status} label={t.status[r.status]} /> },
    {
      key: "mechanic",
      header: b.colMechanic,
      cell: (r) => (r.mechanicId ? (r.mechanicName ?? "—") : <span className="text-ink-muted">{b.unassigned}</span>),
    },
    { key: "source", header: b.colSource, cell: (r) => b.sources[r.source] },
    { key: "amount", header: b.colAmount, sort: "amount", align: "right", cell: (r) => formatINR(r.totalDuePaise, locale) },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-bold">{b.title}</h1>
        <div className="flex flex-wrap items-start gap-2">
          {hasPermission(actor, "booking.export") ? <ExportMenu action={exportBookingsAction} query={query} labels={k} /> : null}
          <Can permission="booking.create_assisted">
            <Link href={`${base}/new`} className={buttonVariants({ size: "sm" })}>
              <Plus aria-hidden="true" />
              {b.newBooking}
            </Link>
          </Can>
        </div>
      </div>

      <form method="get" action={base} aria-label={b.filtersLabel} className="grid grid-cols-2 gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:grid-cols-6">
        {/* Kept through the form: the sort and a customer picked in the command palette. */}
        {(["customer", "sort", "dir"] as const).map((key) => (query[key] ? <input key={key} type="hidden" name={key} value={query[key]} /> : null))}
        <label className="col-span-2 min-w-0 space-y-1 text-sm font-medium">
          <span>{b.search}</span>
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-5 text-ink-muted" />
            <input type="search" name="q" defaultValue={query.q} placeholder={b.searchPlaceholder} data-admin-search className={`${inputClass} pl-10`} />
          </span>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{b.status}</span>
          <select name="status" defaultValue={filters.status ?? ""} className={inputClass}>
            <option value="">{b.any}</option>
            {bookingStatuses.map((s) => (
              <option key={s} value={s}>
                {t.status[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{b.city}</span>
          <select name="city" defaultValue={query.city ?? ""} className={inputClass}>
            <option value="">{b.any}</option>
            {cities.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium lg:col-span-2">
          <span>{b.service}</span>
          <select name="service" defaultValue={query.service ?? ""} className={inputClass}>
            <option value="">{b.any}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {locale === "hi" ? c.nameHi : c.nameEn}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{b.source}</span>
          <select name="source" defaultValue={filters.source ?? ""} className={inputClass}>
            <option value="">{b.any}</option>
            {bookingSources.map((src) => (
              <option key={src} value={src}>
                {b.sources[src]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{b.from}</span>
          <input type="date" name="from" defaultValue={query.from} className={inputClass} />
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{b.to}</span>
          <input type="date" name="to" defaultValue={query.to} className={inputClass} />
        </label>
        <div className="col-span-2 flex items-end gap-2 lg:col-span-3 lg:justify-end">
          <Link href={base} className="inline-flex h-11 items-center px-4 text-sm font-semibold text-navy-700 hover:underline">
            {b.clear}
          </Link>
          <Button type="submit">{b.apply}</Button>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterChips chips={chips} clearHref={base} labels={k} />
        <div className="ml-auto flex flex-wrap gap-2">
          <SavedViews tableId="bookings" base={base} query={viewQuery} labels={k} />
          <ColumnChooser tableId="bookings" columns={columns.filter((c) => !c.locked).map((c) => ({ key: c.key, label: c.header }))} labels={k} />
        </div>
      </div>

      {items.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted">{b.empty}</p>
      ) : (
        <DataTable
          id="bookings"
          label={b.title}
          columns={columns}
          rows={items}
          rowKey={(r) => r.id}
          rowHref={(r) => `${base}/${r.id}`}
          sort={{ key: sortKey, dir: sortDir }}
          sortHref={(key, dir) => href({ sort: key === "newest" && dir === "desc" ? undefined : key, dir: key === "newest" && dir === "desc" ? undefined : dir, page: undefined })}
          labels={k}
          testId="admin-bookings"
        />
      )}

      <Pagination page={page} pageSize={pageSize} total={total} href={(n) => href({ page: String(n) })} label={b.title} labels={b} testId="admin-bookings-count" />
    </div>
  );
}
