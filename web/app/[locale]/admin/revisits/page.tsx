import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { requirePermission } from "@/lib/auth/guards";
import { listWarrantyRevisits, REVISIT_TABS, revisitTabOf, type AdminRevisitRow } from "@/lib/data/warranty";
import { formatDateTimeIST, formatDayIST } from "@/lib/utils/dates";
import { cn } from "@/lib/utils/cn";
import { DataTable, type Column } from "@/components/admin/kit/data-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.rv.title} · ${t.admin.title}` };
}

/**
 * Warranty re-visits (P8-T13, FR-D-16, 06 §12): the requests waiting for staff (oldest first), and
 * the approved / rejected ones. A row opens the re-visit booking, where staff with
 * `booking.assign` approve or reject it.
 */
export default async function AdminRevisitsPage({ searchParams }: PageProps<"/[locale]/admin/revisits">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("booking.view", locale);
  const tab = revisitTabOf(raw.tab);
  const rows = await listWarrantyRevisits(session.actor, tab);
  const r = t.admin.rv;
  const base = `/${locale}/admin/revisits`;

  const columns: Column<AdminRevisitRow>[] = [
    { key: "requested", header: r.cols.requested, locked: true, className: "whitespace-nowrap", cell: (row) => formatDateTimeIST(row.createdAt, locale) },
    { key: "revisit", header: r.cols.revisit, locked: true, cell: (row) => <span className="font-medium tabular-nums">{row.code}</span> },
    {
      key: "original",
      header: r.cols.original,
      cell: (row) => (
        <>
          <span className="tabular-nums">{row.parent.code}</span>
          <span className="block text-xs text-ink-muted">{fmt(r.technician, { name: row.parent.technician ?? r.noTechnician })}</span>
        </>
      ),
    },
    {
      key: "customer",
      header: r.cols.customer,
      cell: (row) => (
        <>
          {row.customerName ?? "—"}
          <span className="block text-xs text-ink-muted">
            {locale === "hi" ? row.service.nameHi : row.service.nameEn} · {row.city ?? "—"}
          </span>
        </>
      ),
    },
    { key: "when", header: r.cols.when, className: "whitespace-nowrap", cell: (row) => `${formatDayIST(row.scheduledDate, locale)} · ${t.slots[row.timeSlot]}` },
    { key: "note", header: r.cols.note, cell: (row) => <span className="line-clamp-2 max-w-xs">{row.issueNote ?? "—"}</span> },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold">{r.title}</h1>
        <p className="max-w-3xl text-sm text-ink-muted">{r.intro}</p>
      </div>

      <nav aria-label={r.tabsLabel}>
        <ul className="flex flex-wrap gap-2">
          {REVISIT_TABS.map((key) => (
            <li key={key}>
              <Link
                href={key === "waiting" ? base : `${base}?tab=${key}`}
                aria-current={key === tab ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-full border-2 px-4 text-sm font-semibold",
                  key === tab ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink hover:border-navy-700",
                )}
              >
                {r.tabs[key]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {rows.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-8 text-center text-ink-muted" data-testid="admin-revisits-empty">
          {r.empty}
        </p>
      ) : (
        <DataTable
          id="revisits"
          label={r.title}
          columns={columns}
          rows={rows}
          rowKey={(row) => row.id}
          rowHref={(row) => `/${locale}/admin/bookings/${row.id}`}
          linkColumn="revisit"
          labels={t.admin.kit}
          testId="admin-revisits"
        />
      )}
    </div>
  );
}
