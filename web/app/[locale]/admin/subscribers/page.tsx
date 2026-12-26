import type { Metadata } from "next";
import Link from "next/link";
import { Search } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { hasPermission } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import { listSubscribersForAdmin, type AdminSubscriberRow } from "@/lib/data/admin-leads";
import { pickQuery, queryHref, subscriberFilters, SUBSCRIBER_QUERY_KEYS, type SubscriberQueryKey } from "@/lib/admin/lead-filters";
import { subscriberChannels } from "@/lib/db/schema/enums";
import { exportSubscribersAction, unsubscribeAction } from "@/lib/actions/admin-leads";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { Button } from "@/components/ui/button";
import { DataTable, Pagination, type Column } from "@/components/admin/kit/data-table";
import { FilterChips, type FilterChip } from "@/components/admin/kit/filter-chips";
import { ExportMenu } from "@/components/admin/kit/export-menu";
import { UnsubscribeButton } from "@/components/admin/lead-actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.sub.title} · ${t.admin.title}` };
}

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";

/**
 * Marketing subscribers (AC-T23, 09 §6.7b): who opted in, on which channels, when and where;
 * Unsubscribe when the person asks; CSV export of the filtered rows (`subscriber.export`).
 */
export default async function AdminSubscribersPage({ searchParams }: PageProps<"/[locale]/admin/subscribers">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("subscriber.manage", locale);
  const actor = session.actor;
  const query = pickQuery(SUBSCRIBER_QUERY_KEYS, raw);
  const filters = subscriberFilters(query, Number(raw.page) || 1);
  const { items, total, page, pageSize } = await listSubscribersForAdmin(actor, filters);
  const s = t.admin.sub;
  const k = t.admin.kit;
  const base = `/${locale}/admin/subscribers`;
  const href = (changes: Partial<Record<SubscriberQueryKey | "page", string | undefined>>) => queryHref(SUBSCRIBER_QUERY_KEYS, base, query, changes);

  const chipValues: Partial<Record<SubscriberQueryKey, [string, string | undefined]>> = {
    q: [s.search, query.q],
    channel: [s.channel, filters.channel && s.channels[filters.channel]],
    status: [s.status, filters.status && s.statuses[filters.status]],
  };
  const chips: FilterChip[] = Object.entries(chipValues).flatMap(([key, [label, value] = ["", undefined]]) =>
    value ? [{ key, label, value, removeHref: href({ [key]: undefined }) }] : [],
  );

  const columns: Column<AdminSubscriberRow>[] = [
    { key: "phone", header: s.colPhone, locked: true, cell: (r) => <span className="tabular-nums">{r.phone ?? "—"}</span> },
    { key: "email", header: s.colEmail, cell: (r) => r.email ?? "—" },
    { key: "channels", header: s.colChannels, cell: (r) => r.channels.map((c) => s.channels[c]).join(", ") },
    { key: "source", header: s.colSource, cell: (r) => (Object.hasOwn(t.admin.ld.sources, r.source) ? t.admin.ld.sources[r.source as keyof typeof t.admin.ld.sources] : r.source) },
    { key: "consent", header: s.colConsent, className: "whitespace-nowrap", cell: (r) => formatDateTimeIST(r.consentAt, locale) },
    {
      key: "status",
      header: s.colStatus,
      cell: (r) =>
        r.unsubscribedAt ? (
          <span className="text-xs text-ink-muted">{fmt(s.unsubscribedOn, { date: formatDateTimeIST(r.unsubscribedAt, locale) })}</span>
        ) : (
          <span className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700">{s.statuses.subscribed}</span>
            <UnsubscribeButton subscriberId={r.id} label={fmt(s.unsubscribeLabel, { who: r.phone ? maskPhone(r.phone) : (r.email ?? "") })} action={unsubscribeAction} t={s} te={t.errors} />
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Export sits in the header (as on Payouts), so it needs no row of its own under the filters. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72 space-y-1">
          <h1 className="text-2xl font-bold">{s.title}</h1>
          <p className="text-sm text-ink-muted">{s.intro}</p>
        </div>
        {hasPermission(actor, "subscriber.export") ? <ExportMenu action={exportSubscribersAction} query={query} labels={k} /> : null}
      </div>

      <form method="get" action={base} aria-label={s.filtersLabel} className="grid grid-cols-1 gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 sm:grid-cols-2 lg:grid-cols-5">
        <label className="space-y-1 text-sm font-medium lg:col-span-2">
          <span>{s.search}</span>
          <span className="relative block">
            <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-5 text-ink-subtle" />
            <input type="search" name="q" defaultValue={query.q} placeholder={s.searchPlaceholder} data-admin-search className={`${inputClass} pl-10`} />
          </span>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{s.channel}</span>
          <select name="channel" defaultValue={filters.channel ?? ""} className={inputClass}>
            <option value="">{s.any}</option>
            {subscriberChannels.map((c) => (
              <option key={c} value={c}>
                {s.channels[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{s.status}</span>
          <select name="status" defaultValue={filters.status ?? ""} className={inputClass}>
            <option value="">{s.any}</option>
            <option value="subscribed">{s.statuses.subscribed}</option>
            <option value="unsubscribed">{s.statuses.unsubscribed}</option>
          </select>
        </label>
        <div className="flex items-end gap-2">
          <Link href={base} className="inline-flex h-11 items-center px-4 text-sm font-semibold text-navy-700 hover:underline">
            {s.clear}
          </Link>
          <Button type="submit">{s.apply}</Button>
        </div>
      </form>

      <FilterChips chips={chips} clearHref={base} labels={k} />

      {items.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted">{s.empty}</p>
      ) : (
        <DataTable id="subscribers" label={s.title} columns={columns} rows={items} rowKey={(r) => r.id} labels={k} testId="admin-subscribers" />
      )}

      <Pagination page={page} pageSize={pageSize} total={total} href={(n) => href({ page: String(n) })} label={s.title} labels={t.admin.bk} testId="admin-subscribers-count" />
    </div>
  );
}
