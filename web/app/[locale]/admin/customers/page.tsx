import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { seesFullPhones } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import { listCustomersForAdmin, listCustomerTagsForAdmin, type AdminCustomerRow } from "@/lib/data/admin-customers";
import { customerFilters, customerHref, customerQuery, tagLabel, type CustomerQueryKey } from "@/lib/admin/customer-filters";
import { fmt } from "@/lib/i18n/format";
import { revealCustomerPhoneAction } from "@/lib/actions/admin-customers";
import { formatDateIST } from "@/lib/utils/dates";
import { formatINR } from "@/lib/utils/money";
import { Button } from "@/components/ui/button";
import { DataTable, Pagination, type Column } from "@/components/admin/kit/data-table";
import { FilterChips, type FilterChip } from "@/components/admin/kit/filter-chips";
import { ColumnChooser } from "@/components/admin/kit/column-chooser";
import { SavedViews } from "@/components/admin/kit/saved-views";
import { PiiReveal } from "@/components/admin/kit/pii-reveal";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.cu.title} · ${t.admin.title}` };
}

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";

/**
 * Staff customers table (AC-T05, 09 §6.2) on the admin kit: search, tag and status filters, chips,
 * header sorting, saved views and a column chooser, all in the URL. 25 rows per page.
 */
export default async function AdminCustomersPage({ searchParams }: PageProps<"/[locale]/admin/customers">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("customer.view", locale);
  const actor = session.actor;
  const query = customerQuery(raw);
  const filters = customerFilters(query, Number(raw.page) || 1);
  const [{ items, total, page, pageSize }, tags] = await Promise.all([listCustomersForAdmin(actor, filters), listCustomerTagsForAdmin(actor)]);
  const c = t.admin.cu;
  const k = t.admin.kit;
  const base = `/${locale}/admin/customers`;
  const fullPhones = seesFullPhones(actor);
  const href = (changes: Partial<Record<CustomerQueryKey | "page", string | undefined>>) => customerHref(base, query, changes);

  const chipValues: Partial<Record<CustomerQueryKey, [string, string | undefined]>> = {
    q: [c.search, query.q],
    tag: [c.tag, query.tag && tagLabel(query.tag, c)],
    status: [c.status, filters.status && c.statuses[filters.status]],
  };
  const chips: FilterChip[] = Object.entries(chipValues).flatMap(([key, [label, value] = ["", undefined]]) =>
    value ? [{ key, label, value, removeHref: href({ [key]: undefined }) }] : [],
  );
  const sortKey = filters.sort ?? "newest";
  const sortDir = filters.dir ?? "desc";
  const viewQuery = customerHref("", query).replace(/^\?/, "");

  const columns: Column<AdminCustomerRow>[] = [
    {
      key: "name",
      header: c.colName,
      sort: "newest",
      locked: true,
      cell: (r) => (
        <>
          <span className="block font-medium">{r.name ?? "—"}</span>
          <span className="text-xs whitespace-nowrap text-ink-muted">{fmt(c.joined, { date: formatDateIST(r.createdAt, locale) })}</span>
        </>
      ),
    },
    {
      key: "phone",
      header: c.colPhone,
      cell: (r) =>
        fullPhones ? (
          <span className="tabular-nums">{r.phone}</span>
        ) : (
          <PiiReveal masked={maskPhone(r.phone)} target={r.id} action={revealCustomerPhoneAction} labels={k} />
        ),
    },
    { key: "city", header: c.colCity, cell: (r) => r.city ?? "—" },
    { key: "bookings", header: c.colBookings, sort: "bookings", align: "right", cell: (r) => r.bookings },
    {
      key: "last",
      header: c.colLastBooking,
      sort: "last_booking",
      className: "whitespace-nowrap",
      cell: (r) => (r.lastBookingAt ? formatDateIST(r.lastBookingAt, locale) : <span className="text-ink-muted">—</span>),
    },
    { key: "ltv", header: c.colLtv, sort: "ltv", align: "right", cell: (r) => formatINR(r.lifetimePaise, locale) },
    { key: "rating", header: c.colRating, align: "right", cell: (r) => (r.ratingAvg === null ? "—" : `★ ${r.ratingAvg.toFixed(1)}`) },
    {
      key: "tags",
      header: c.colTags,
      cell: (r) =>
        r.tags.length ? (
          <span className="flex flex-wrap gap-1">
            {r.tags.map((tag) => (
              <span key={tag} className="rounded-full bg-navy-50 px-2 py-0.5 text-xs font-semibold text-navy-700">
                {tagLabel(tag, c)}
              </span>
            ))}
          </span>
        ) : null,
    },
    {
      key: "status",
      header: c.colStatus,
      cell: (r) =>
        r.isBlocked ? (
          <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-600">{c.statuses.blocked}</span>
        ) : (
          <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700">{c.statuses.active}</span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{c.title}</h1>

      <form method="get" action={base} aria-label={c.filtersLabel} className="grid grid-cols-2 gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:grid-cols-5">
        {(["sort", "dir"] as const).map((key) => (query[key] ? <input key={key} type="hidden" name={key} value={query[key]} /> : null))}
        <label className="col-span-2 min-w-0 space-y-1 text-sm font-medium">
          <span>{c.search}</span>
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-5 text-ink-muted" />
            <input type="search" name="q" defaultValue={query.q} placeholder={c.searchPlaceholder} data-admin-search className={`${inputClass} pl-10`} />
          </span>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{c.tag}</span>
          <select name="tag" defaultValue={query.tag ?? ""} className={inputClass}>
            <option value="">{c.any}</option>
            {[...new Set([...tags, ...(query.tag ? [query.tag] : [])])].map((tag) => (
              <option key={tag} value={tag}>
                {tagLabel(tag, c)}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{c.status}</span>
          <select name="status" defaultValue={filters.status ?? ""} className={inputClass}>
            <option value="">{c.any}</option>
            <option value="active">{c.statuses.active}</option>
            <option value="blocked">{c.statuses.blocked}</option>
          </select>
        </label>
        <div className="col-span-2 flex items-end gap-2 lg:col-span-1">
          <Link href={base} className="inline-flex h-11 items-center px-4 text-sm font-semibold text-navy-700 hover:underline">
            {c.clear}
          </Link>
          <Button type="submit">{c.apply}</Button>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterChips chips={chips} clearHref={base} labels={k} />
        <div className="ml-auto flex flex-wrap gap-2">
          <SavedViews tableId="customers" base={base} query={viewQuery} labels={k} />
          <ColumnChooser tableId="customers" columns={columns.filter((col) => !col.locked).map((col) => ({ key: col.key, label: col.header }))} labels={k} />
        </div>
      </div>

      {items.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted">{c.empty}</p>
      ) : (
        <DataTable
          id="customers"
          label={c.title}
          columns={columns}
          rows={items}
          rowKey={(r) => r.id}
          rowHref={(r) => `${base}/${r.id}`}
          sort={{ key: sortKey, dir: sortDir }}
          sortHref={(key, dir) => href({ sort: key === "newest" && dir === "desc" ? undefined : key, dir: key === "newest" && dir === "desc" ? undefined : dir, page: undefined })}
          labels={k}
          testId="admin-customers"
        />
      )}

      <Pagination page={page} pageSize={pageSize} total={total} href={(n) => href({ page: String(n) })} label={c.title} labels={t.admin.bk} testId="admin-customers-count" />
    </div>
  );
}
