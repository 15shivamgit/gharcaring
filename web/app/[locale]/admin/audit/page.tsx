import type { Metadata } from "next";
import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requirePermission } from "@/lib/auth/guards";
import { staffOf } from "@/lib/auth/permissions";
import { listAuditLog, type AuditRow } from "@/lib/data/admin-audit";
import { AUDIT_PAGE_SIZE, auditDetails, auditHref, parseAuditFilters } from "@/lib/admin/audit";
import { exportAuditLogAction } from "@/lib/actions/admin-system";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { fmt } from "@/lib/i18n/format";
import { Button } from "@/components/ui/button";
import { DataTable, Pagination, type Column } from "@/components/admin/kit/data-table";
import { ExportMenu } from "@/components/admin/kit/export-menu";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: `${t.admin.au.title} · ${t.admin.title}` };
}

const inputClass =
  "h-11 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700";

/** Where a target links to, for the records that have an admin page. */
function targetHref(base: string, table: string, id: string | null): string | null {
  if (!id) return null;
  if (table === "bookings") return `${base}/bookings/${id}`;
  if (table === "mechanics") return `${base}/partners/${id}`;
  if (table === "profiles") return null; // a customer or a partner: the id alone doesn't say which page
  if (table === "privacy_requests") return `${base}/privacy/${id}`;
  return null;
}

/**
 * Audit log (AC-T16, 09 §6.8): every staff change, newest first, 50 a page; filters in the URL;
 * Details show the changed fields of a before / after payload. CSV for super admins.
 */
export default async function AdminAuditPage({ searchParams }: PageProps<"/[locale]/admin/audit">) {
  const [raw, t, locale] = await Promise.all([searchParams, getDictionary(), getLocale()]);
  const session = await requirePermission("audit.view", locale);
  const filters = parseAuditFilters(raw);
  const data = await listAuditLog(session.actor, filters);
  const a = t.admin.au;
  const base = `/${locale}/admin`;
  const here = `${base}/audit`;
  const staff = staffOf(session.actor);
  const scoped = staff !== null && staff.role !== "super_admin" && staff.cities.length > 0;
  const { page: _page, ...shown } = filters;

  const columns: Column<AuditRow>[] = [
    { key: "when", header: a.colWhen, locked: true, className: "whitespace-nowrap align-top", cell: (r) => formatDateTimeIST(r.createdAt, locale) },
    { key: "staff", header: a.colStaff, className: "align-top", cell: (r) => r.staffName || "—" },
    { key: "action", header: a.colAction, className: "align-top", cell: (r) => <code className="text-xs">{r.action}</code> },
    {
      key: "target",
      header: a.colTarget,
      className: "align-top",
      cell: (r) => {
        const href = targetHref(base, r.targetTable, r.targetId);
        const text = r.targetId ? `${r.targetTable} · ${r.targetId.slice(0, 8)}` : r.targetTable;
        return href ? (
          <Link href={href} className="text-xs font-semibold text-navy-700 hover:underline">
            {text}
          </Link>
        ) : (
          <span className="text-xs text-ink-muted">{text}</span>
        );
      },
    },
    { key: "details", header: a.colDetails, className: "align-top", cell: (r) => <Details row={r} a={a} /> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{a.title}</h1>
          <p className="text-sm text-ink-muted">{a.intro}</p>
          {scoped ? <p className="text-sm text-ink-muted">{a.scopeNote}</p> : null}
        </div>
        {staff?.role === "super_admin" ? (
          <ExportMenu
            action={exportAuditLogAction}
            query={shown}
            labels={{ exportCsv: a.exportCsv, exporting: a.exporting, exported: a.exported, exportCapped: a.exportCapped, exportFailed: a.exportFailed }}
          />
        ) : null}
      </div>

      <form method="get" action={here} aria-label={a.filters} className="grid grid-cols-2 gap-3 rounded-(--radius-lg) border border-border bg-surface p-4 lg:grid-cols-3">
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{a.staff}</span>
          <select name="staff" defaultValue={filters.staff ?? ""} className={inputClass}>
            <option value="">{a.any}</option>
            {data.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name || s.id.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{a.action}</span>
          <select name="action" defaultValue={filters.action ?? ""} className={inputClass}>
            <option value="">{a.any}</option>
            {data.actions.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{a.target}</span>
          <select name="table" defaultValue={filters.table ?? ""} className={inputClass}>
            <option value="">{a.any}</option>
            {data.tables.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-sm font-medium">
          <span>{a.targetId}</span>
          <input name="target" defaultValue={filters.target ?? ""} maxLength={36} className={inputClass} />
        </label>
        <div className="col-span-2 grid min-w-0 grid-cols-2 gap-3 lg:col-span-1">
          <label className="min-w-0 space-y-1 text-sm font-medium">
            <span>{a.from}</span>
            <input type="date" name="from" defaultValue={filters.from ?? ""} className={inputClass} />
          </label>
          <label className="min-w-0 space-y-1 text-sm font-medium">
            <span>{a.to}</span>
            <input type="date" name="to" defaultValue={filters.to ?? ""} className={inputClass} />
          </label>
        </div>
        <div className="col-span-2 flex items-end gap-2 lg:col-span-1 lg:justify-end">
          <Link href={here} className="inline-flex h-11 items-center px-4 text-sm font-semibold text-navy-700 hover:underline">
            {a.clear}
          </Link>
          <Button type="submit">{a.apply}</Button>
        </div>
      </form>

      {data.rows.length === 0 ? (
        <p className="rounded-(--radius-lg) border border-dashed border-border bg-surface p-6 text-center text-ink-muted" data-testid="audit-empty">
          {a.empty}
        </p>
      ) : (
        <DataTable id="audit" label={a.title} columns={columns} rows={data.rows} rowKey={(r) => String(r.id)} labels={t.admin.kit} testId="audit-log" />
      )}

      <Pagination
        page={data.page}
        pageSize={AUDIT_PAGE_SIZE}
        total={data.total}
        href={(n) => auditHref(here, { ...filters, page: n })}
        label={a.title}
        labels={t.admin.bk}
        testId="audit-count"
      />
      <p className="sr-only">{fmt(a.count, { n: data.total })}</p>
    </div>
  );
}

/** The changed fields of a before / after payload, or its fields; a native disclosure, no JS. */
function Details({ row, a }: { row: AuditRow; a: { details: string; noDetails: string; changed: string; before: string; after: string; fields: string } }) {
  const { changes, fields } = auditDetails(row.payload);
  if (changes.length === 0 && fields.length === 0) return <span className="text-xs text-ink-muted">{a.noDetails}</span>;
  return (
    <details className="max-w-md text-xs" data-testid="audit-details">
      <summary className="cursor-pointer font-semibold text-navy-700">{a.details}</summary>
      {changes.length > 0 ? (
        <table className="mt-2 w-full border-collapse">
          <caption className="sr-only">{a.changed}</caption>
          <thead>
            <tr className="text-left text-ink-muted">
              <th scope="col" className="pr-2 font-medium">
                {a.changed}
              </th>
              <th scope="col" className="pr-2 font-medium">
                {a.before}
              </th>
              <th scope="col" className="font-medium">
                {a.after}
              </th>
            </tr>
          </thead>
          <tbody>
            {changes.map((c) => (
              <tr key={c.path} className="border-t border-border align-top" data-testid="audit-change">
                <th scope="row" className="py-1 pr-2 font-mono font-normal">
                  {c.path}
                </th>
                <td className="py-1 pr-2 break-all text-red-600">{c.before}</td>
                <td className="py-1 break-all text-green-700">{c.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {fields.length > 0 ? (
        <dl className="mt-2 space-y-1" aria-label={a.fields}>
          {fields.map((f) => (
            <div key={f.path} className="flex gap-2">
              <dt className="font-mono text-ink-muted">{f.path}</dt>
              <dd className="break-all">{f.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </details>
  );
}
