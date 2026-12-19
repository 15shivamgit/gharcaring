import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { listPrivacyRequests, parsePrivacyFilters } from "@/lib/data/admin-privacy";
import { privacyRequestTypes } from "@/lib/db/schema/enums";
import { PRIVACY_SLA_DAYS } from "@/lib/admin/privacy";
import { formatDateIST } from "@/lib/utils/dates";
import { fmt } from "@/lib/i18n/format";
import { Button } from "@/components/ui/button";
import { DataTable, type Column } from "@/components/admin/kit/data-table";
import { PrivacySlaChip } from "@/components/admin/privacy-sla-chip";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.pr.title} · ${t.admin.title}` };
}

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none";

type Row = Awaited<ReturnType<typeof listPrivacyRequests>>[number];

/**
 * Privacy requests (AC-T16, 09 §6.8): open ones first, the soonest due first, with the SLA chip.
 * Requests are logged from the customer and partner pages.
 */
export default async function AdminPrivacyPage({ searchParams }: PageProps<"/[locale]/admin/privacy">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("privacy.requests", locale);
  const filters = parsePrivacyFilters(raw);
  const rows = await listPrivacyRequests(session.actor, filters);
  const p = t.admin.pr;
  const base = `/${locale}/admin/privacy`;
  const now = new Date();

  const columns: Column<Row>[] = [
    {
      key: "person",
      header: p.colPerson,
      locked: true,
      cell: (r) => (
        <span>
          <span className="font-medium">{r.personName || "—"}</span>
          <span className="block text-xs text-ink-muted">{r.personRole === "mechanic" ? p.rolePartner : p.roleCustomer}</span>
        </span>
      ),
    },
    // Due second: on a phone it shows without scrolling.
    { key: "due", header: p.colDue, cell: (r) => <PrivacySlaChip dueAt={r.dueAt} status={r.status} now={now} locale={locale} t={p} /> },
    { key: "type", header: p.colType, cell: (r) => p.types[r.type] },
    { key: "received", header: p.colReceived, className: "whitespace-nowrap", cell: (r) => formatDateIST(r.createdAt, locale) },
    { key: "status", header: p.colStatus, cell: (r) => p.statuses[r.status] },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold">{p.title}</h1>
        <p className="text-sm text-ink-muted">{fmt(p.intro, { days: PRIVACY_SLA_DAYS })}</p>
      </div>

      <form method="get" action={base} aria-label={p.filters} className="grid gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 sm:grid-cols-3">
        <label className="space-y-1 text-sm font-medium">
          <span>{p.status}</span>
          <select name="status" defaultValue={filters.status} className={inputClass}>
            {(["open", "done", "rejected", "all"] as const).map((s) => (
              <option key={s} value={s}>
                {p.statuses[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          <span>{p.type}</span>
          <select name="type" defaultValue={filters.type ?? ""} className={inputClass}>
            <option value="">{p.any}</option>
            {privacyRequestTypes.map((x) => (
              <option key={x} value={x}>
                {p.types[x]}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end gap-2 sm:justify-end">
          <Link href={base} className="inline-flex h-11 items-center px-4 text-sm font-semibold text-navy-700 hover:underline">
            {p.clear}
          </Link>
          <Button type="submit">{p.apply}</Button>
        </div>
      </form>

      {rows.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-8 text-center text-ink-muted" data-testid="privacy-empty">
          {p.empty}
        </p>
      ) : (
        <DataTable id="privacy" label={p.title} columns={columns} rows={rows} rowKey={(r) => r.id} rowHref={(r) => `${base}/${r.id}`} labels={t.admin.kit} testId="privacy-requests" />
      )}
    </div>
  );
}
