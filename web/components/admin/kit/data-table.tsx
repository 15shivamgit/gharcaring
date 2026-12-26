import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { fmt } from "@/lib/i18n/format";
import { cn } from "@/lib/utils/cn";

/*
 * Admin DataTable (AC-T02, 09 §5, ADR-033). A Server Component: sorting is header links, so the
 * URL holds the view. The header sticks while the table scrolls. With `rowHref`, the link column's
 * link is stretched over the row so the whole row opens the detail; anything interactive in a
 * cell must sit above it (`relative z-10`). Each cell has `data-col` for the column chooser.
 */

export type SortDir = "asc" | "desc";

export type Column<Row> = {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** The URL sort key when this column can sort. */
  sort?: string;
  align?: "right";
  className?: string;
  /** Can't be hidden in the column chooser (e.g. the link column). */
  locked?: boolean;
};

export type DataTableLabels = { sortBy: string; sortedAsc: string; sortedDesc: string };

export function DataTable<Row>({
  id,
  label,
  columns,
  rows,
  rowKey,
  rowHref,
  linkColumn,
  sort,
  sortHref,
  labels,
  testId,
}: {
  /** Names the table for its column choices; unique per screen. */
  id: string;
  /** The table's caption, for screen readers. */
  label: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  rowHref?: (row: Row) => string;
  /** The column whose content becomes the row link (default: the first). */
  linkColumn?: string;
  sort?: { key: string; dir: SortDir };
  sortHref?: (key: string, dir: SortDir) => string;
  labels: DataTableLabels;
  testId?: string;
}) {
  const link = linkColumn ?? columns[0]?.key;
  return (
    // Tall enough to fill the screen under the sticky 56 px header once the page scrolls past the
    // title and filters, leaving room for the pagination row (no blank band under a short box).
    <div className="overflow-auto rounded-(--radius-lg) border border-border bg-surface lg:max-h-[calc(100dvh-8rem)]" data-table={id}>
      <table className="w-full min-w-240 text-left text-sm" data-testid={testId}>
        <caption className="sr-only">{label}</caption>
        <thead className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
          <tr>
            {columns.map((column) => {
              const active = sort && column.sort === sort.key ? sort.dir : null;
              const Icon = active === "asc" ? ArrowUp : active === "desc" ? ArrowDown : ArrowUpDown;
              return (
                <th
                  key={column.key}
                  scope="col"
                  data-col={column.key}
                  aria-sort={column.sort ? (active === "asc" ? "ascending" : active === "desc" ? "descending" : "none") : undefined}
                  className={cn("sticky top-0 z-20 border-b border-border bg-navy-50 px-4 py-3", column.align === "right" && "text-right")}
                >
                  {column.sort && sortHref ? (
                    <Link
                      href={sortHref(column.sort, active === "desc" ? "asc" : "desc")}
                      title={fmt(labels.sortBy, { column: column.header })}
                      className={cn("inline-flex items-center gap-1 uppercase hover:text-navy-700", active && "text-navy-700")}
                    >
                      {column.header}
                      <Icon aria-hidden="true" className="size-3.5" />
                      {active ? <span className="sr-only">({active === "asc" ? labels.sortedAsc : labels.sortedDesc})</span> : null}
                    </Link>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => (
            <tr key={rowKey(row)} className={cn("hover:bg-navy-50/60", rowHref && "relative")}>
              {columns.map((column) => (
                <td key={column.key} data-col={column.key} className={cn("px-4 py-3", column.align === "right" && "text-right tabular-nums", column.className)}>
                  {rowHref && column.key === link ? (
                    <Link href={rowHref(row)} className="font-semibold text-navy-700 tabular-nums after:absolute after:inset-0 hover:underline">
                      {column.cell(row)}
                    </Link>
                  ) : (
                    column.cell(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "1–25 of 140" with previous / next links. Nothing when there are no rows. */
export function Pagination({
  page,
  pageSize,
  total,
  href,
  label,
  labels,
  testId,
}: {
  page: number;
  pageSize: number;
  total: number;
  href: (page: number) => string;
  label: string;
  labels: { showing: string; prev: string; next: string };
  testId?: string;
}) {
  if (total === 0) return null;
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);
  return (
    <nav className="flex items-center justify-between gap-3 text-sm" aria-label={label}>
      <span className="text-ink-muted" data-testid={testId}>
        {fmt(labels.showing, { from: Math.min(first, total), to: last, total })}
      </span>
      <span className="flex gap-4 font-semibold">
        {page > 1 ? (
          <Link href={href(page - 1)} className="text-navy-700 hover:underline">
            ← {labels.prev}
          </Link>
        ) : null}
        {last < total ? (
          <Link href={href(page + 1)} className="text-navy-700 hover:underline">
            {labels.next} →
          </Link>
        ) : null}
      </span>
    </nav>
  );
}
