import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { seesFullPhones } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import { listLeadsForAdmin, type AdminLeadRow } from "@/lib/data/admin-leads";
import { leadFilters, LEAD_QUERY_KEYS, pickQuery, queryHref, type LeadQueryKey } from "@/lib/admin/lead-filters";
import { leadStatuses, leadTypes } from "@/lib/db/schema/enums";
import { revealLeadPhoneAction } from "@/lib/actions/admin-leads";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { Button } from "@/components/ui/button";
import { DataTable, Pagination, type Column } from "@/components/admin/kit/data-table";
import { FilterChips, type FilterChip } from "@/components/admin/kit/filter-chips";
import { ColumnChooser } from "@/components/admin/kit/column-chooser";
import { SavedViews } from "@/components/admin/kit/saved-views";
import { PiiReveal } from "@/components/admin/kit/pii-reveal";
import { LeadStatusChip } from "@/components/admin/lead-status-chip";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.ld.title} · ${t.admin.title}` };
}

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";

/**
 * Leads & enquiries (AC-T23, 09 §6.7b) on the admin kit: search, type / status / assignee filters,
 * "Needs attention", chips, header sorting, saved views and a column chooser, all in the URL.
 */
export default async function AdminLeadsPage({ searchParams }: PageProps<"/[locale]/admin/leads">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("lead.view", locale);
  const actor = session.actor;
  const query = pickQuery(LEAD_QUERY_KEYS, raw);
  const filters = leadFilters(query, Number(raw.page) || 1);
  const { items, total, page, pageSize } = await listLeadsForAdmin(actor, filters);
  const l = t.admin.ld;
  const k = t.admin.kit;
  const base = `/${locale}/admin/leads`;
  const fullPhones = seesFullPhones(actor);
  const href = (changes: Partial<Record<LeadQueryKey | "page", string | undefined>>) => queryHref(LEAD_QUERY_KEYS, base, query, changes);
  const assigneeLabel = filters.assignee === "me" ? l.assigneeMe : filters.assignee === "none" ? l.unassigned : filters.assignee ? l.assigneeSomeone : undefined;

  const chipValues: Partial<Record<LeadQueryKey, [string, string | undefined]>> = {
    q: [l.search, query.q],
    type: [l.type, filters.type && l.types[filters.type]],
    status: [l.status, filters.status && (filters.status === "open" ? l.statusOpen : l.statuses[filters.status])],
    assignee: [l.assignee, assigneeLabel],
    due: [l.due, filters.due ? l.dueYes : undefined],
  };
  const chips: FilterChip[] = Object.entries(chipValues).flatMap(([key, [label, value] = ["", undefined]]) =>
    value ? [{ key, label, value, removeHref: href({ [key]: undefined }) }] : [],
  );
  const sortKey = filters.sort ?? "newest";
  const sortDir = filters.dir ?? (sortKey === "follow_up" ? "asc" : "desc");
  const viewQuery = queryHref(LEAD_QUERY_KEYS, "", query).replace(/^\?/, "");

  const columns: Column<AdminLeadRow>[] = [
    {
      key: "received",
      header: l.colReceived,
      sort: "newest",
      locked: true,
      className: "whitespace-nowrap",
      cell: (r) => formatDateTimeIST(r.createdAt, locale),
    },
    {
      key: "name",
      header: l.colName,
      locked: true,
      cell: (r) => (
        <>
          <span className="block font-medium">{r.name}</span>
          <span className="text-xs text-ink-muted">{l.types[r.type]}</span>
        </>
      ),
    },
    {
      key: "phone",
      header: l.colPhone,
      cell: (r) =>
        fullPhones ? <span className="tabular-nums">{r.phone}</span> : <PiiReveal masked={maskPhone(r.phone)} target={r.id} action={revealLeadPhoneAction} labels={k} />,
    },
    { key: "service", header: l.colService, cell: (r) => (r.serviceEn ? (locale === "hi" ? r.serviceHi : r.serviceEn) : "—") },
    { key: "city", header: l.colCity, cell: (r) => r.city ?? "—" },
    { key: "status", header: l.colStatus, cell: (r) => <LeadStatusChip status={r.status} label={l.statuses[r.status]} /> },
    { key: "assignee", header: l.colAssignee, cell: (r) => r.assigneeName ?? <span className="text-ink-muted">{l.unassigned}</span> },
    {
      key: "follow_up",
      header: l.colFollowUp,
      sort: "follow_up",
      className: "whitespace-nowrap",
      cell: (r) => (r.followUpAt ? formatDateTimeIST(r.followUpAt, locale) : <span className="text-ink-muted">—</span>),
    },
  ];

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">{l.title}</h1>

      <form method="get" action={base} aria-label={l.filtersLabel} className="grid grid-cols-2 gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:grid-cols-6">
        {(["sort", "dir"] as const).map((key) => (query[key] ? <input key={key} type="hidden" name={key} value={query[key]} /> : null))}
        <label className="col-span-2 min-w-0 space-y-1 text-sm font-medium">
          <span>{l.search}</span>
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-5 text-ink-muted" />
            <input type="search" name="q" defaultValue={query.q} placeholder={l.searchPlaceholder} data-admin-search className={`${inputClass} pl-10`} />
          </span>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{l.type}</span>
          <select name="type" defaultValue={filters.type ?? ""} className={inputClass}>
            <option value="">{l.any}</option>
            {leadTypes.map((type) => (
              <option key={type} value={type}>
                {l.types[type]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{l.status}</span>
          <select name="status" defaultValue={filters.status ?? ""} className={inputClass}>
            <option value="">{l.any}</option>
            <option value="open">{l.statusOpen}</option>
            {leadStatuses.map((status) => (
              <option key={status} value={status}>
                {l.statuses[status]}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{l.assignee}</span>
          <select name="assignee" defaultValue={filters.assignee === "me" || filters.assignee === "none" ? filters.assignee : ""} className={inputClass}>
            <option value="">{l.any}</option>
            <option value="me">{l.assigneeMe}</option>
            <option value="none">{l.unassigned}</option>
          </select>
        </label>
        <div className="flex min-w-0 flex-col justify-end gap-2">
          <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
            <input type="checkbox" name="due" value="1" defaultChecked={filters.due} className="size-5 accent-navy-700" />
            {l.dueYes}
          </label>
        </div>
        <div className="col-span-2 flex items-end gap-2 lg:col-span-6 lg:justify-end">
          <Link href={base} className="inline-flex h-11 items-center px-4 text-sm font-semibold text-navy-700 hover:underline">
            {l.clear}
          </Link>
          <Button type="submit">{l.apply}</Button>
        </div>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterChips chips={chips} clearHref={base} labels={k} />
        <div className="ml-auto flex flex-wrap gap-2">
          <SavedViews tableId="leads" base={base} query={viewQuery} labels={k} />
          <ColumnChooser tableId="leads" columns={columns.filter((col) => !col.locked).map((col) => ({ key: col.key, label: col.header }))} labels={k} />
        </div>
      </div>

      {items.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted">{l.empty}</p>
      ) : (
        <DataTable
          id="leads"
          label={l.title}
          columns={columns}
          rows={items}
          rowKey={(r) => r.id}
          rowHref={(r) => `${base}/${r.id}`}
          linkColumn="name"
          sort={{ key: sortKey, dir: sortDir }}
          sortHref={(key, dir) => {
            const isDefault = key === "newest" && dir === "desc";
            return href({ sort: isDefault ? undefined : key, dir: isDefault ? undefined : dir, page: undefined });
          }}
          labels={k}
          testId="admin-leads"
        />
      )}

      <Pagination page={page} pageSize={pageSize} total={total} href={(n) => href({ page: String(n) })} label={l.title} labels={t.admin.bk} testId="admin-leads-count" />
    </div>
  );
}
