import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listComplaintsForAdmin, type AdminComplaintRow } from "@/lib/data/complaints";
import { complaintFilters, COMPLAINT_QUERY_KEYS, type ComplaintQueryKey } from "@/lib/admin/complaint-filters";
import { pickQuery, queryHref } from "@/lib/admin/lead-filters";
import { complaintCategories, complaintStatuses } from "@/lib/db/schema/enums";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { Button } from "@/components/ui/button";
import { DataTable, Pagination, type Column } from "@/components/admin/kit/data-table";
import { FilterChips, type FilterChip } from "@/components/admin/kit/filter-chips";
import { ComplaintStatusChip } from "@/components/admin/complaint-status-chip";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.cp.title} · ${t.admin.title}` };
}

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";

/**
 * Complaints (P8-T03, 06 §15): the open and in-progress ones by default, newest first; filters for
 * status, category and "only mine", and `customer` / `mechanic` from the people's admin pages.
 */
export default async function AdminComplaintsPage({ searchParams }: PageProps<"/[locale]/admin/complaints">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("complaint.manage", locale);
  const query = pickQuery(COMPLAINT_QUERY_KEYS, raw);
  const filters = complaintFilters(query, Number(raw.page) || 1);
  const { items, total, page, pageSize } = await listComplaintsForAdmin(session.actor, filters);
  const c = t.admin.cp;
  const k = t.admin.kit;
  const base = `/${locale}/admin/complaints`;
  const href = (changes: Partial<Record<ComplaintQueryKey | "page", string | undefined>>) => queryHref(COMPLAINT_QUERY_KEYS, base, query, changes);

  const chipValues: Partial<Record<ComplaintQueryKey, [string, string | undefined]>> = {
    status: [c.status, query.status === "all" ? c.any : filters.status && filters.status !== "active" ? c.statuses[filters.status] : undefined],
    category: [c.category, filters.category && c.categories[filters.category]],
    mine: [c.mine, filters.mine ? c.mine : undefined],
    customer: [c.person, filters.customerId ? c.forCustomer : undefined],
    mechanic: [c.person, filters.mechanicId ? c.forTechnician : undefined],
  };
  const chips: FilterChip[] = Object.entries(chipValues).flatMap(([key, [label, value] = ["", undefined]]) =>
    value ? [{ key, label, value, removeHref: href({ [key]: undefined }) }] : [],
  );

  const columns: Column<AdminComplaintRow>[] = [
    { key: "raised", header: c.colRaised, locked: true, className: "whitespace-nowrap", cell: (r) => formatDateTimeIST(r.createdAt, locale) },
    { key: "booking", header: c.colBooking, locked: true, cell: (r) => <span className="font-medium tabular-nums">{r.bookingCode}</span> },
    { key: "category", header: c.colCategory, cell: (r) => c.categories[r.category] },
    { key: "customer", header: c.colCustomer, cell: (r) => r.customerName ?? "—" },
    { key: "technician", header: c.colTechnician, cell: (r) => r.technicianName ?? "—" },
    { key: "city", header: c.colCity, cell: (r) => r.city ?? "—" },
    { key: "status", header: c.colStatus, cell: (r) => <ComplaintStatusChip status={r.status} label={c.statuses[r.status]} /> },
    { key: "assignee", header: c.colAssignee, cell: (r) => r.assigneeName ?? <span className="text-ink-muted">{c.unassigned}</span> },
  ];

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{c.title}</h1>

      <form method="get" action={base} aria-label={c.filtersLabel} className="grid grid-cols-2 gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:grid-cols-4">
        {(["customer", "mechanic"] as const).map((key) => (query[key] ? <input key={key} type="hidden" name={key} value={query[key]} /> : null))}
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{c.status}</span>
          <select name="status" defaultValue={query.status === "all" ? "all" : filters.status === "active" ? "" : (filters.status ?? "")} className={inputClass}>
            <option value="">{c.statusActive}</option>
            <option value="all">{c.any}</option>
            {complaintStatuses.map((status) => (
              <option key={status} value={status}>
                {c.statuses[status]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{c.category}</span>
          <select name="category" defaultValue={filters.category ?? ""} className={inputClass}>
            <option value="">{c.any}</option>
            {complaintCategories.map((category) => (
              <option key={category} value={category}>
                {c.categories[category]}
              </option>
            ))}
          </select>
        </label>
        {/* Phones: "Only mine" and Clear / Apply share one full row; on lg they are two grid cells. */}
        <div className="col-span-2 flex flex-wrap items-end justify-between gap-2 lg:contents">
          <div className="flex min-w-0 flex-col justify-end">
            <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
              <input type="checkbox" name="mine" value="1" defaultChecked={filters.mine} className="size-5 accent-navy-700" />
              {c.mine}
            </label>
          </div>
          <div className="flex items-end gap-2 lg:justify-end">
            <Link href={base} className="inline-flex h-11 items-center px-4 text-sm font-semibold text-navy-700 hover:underline">
              {c.clear}
            </Link>
            <Button type="submit">{c.apply}</Button>
          </div>
        </div>
      </form>

      <FilterChips chips={chips} clearHref={base} labels={k} />

      {items.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted" data-testid="admin-complaints-empty">
          {c.empty}
        </p>
      ) : (
        <DataTable
          id="complaints"
          label={c.title}
          columns={columns}
          rows={items}
          rowKey={(r) => r.id}
          rowHref={(r) => `${base}/${r.id}`}
          linkColumn="booking"
          labels={k}
          testId="admin-complaints"
        />
      )}

      <Pagination page={page} pageSize={pageSize} total={total} href={(n) => href({ page: String(n) })} label={c.title} labels={t.admin.bk} testId="admin-complaints-count" />
    </div>
  );
}
