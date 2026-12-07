"use client";

import { Columns3 } from "lucide-react";
import { stringList, useStored } from "@/lib/admin/use-stored";

/*
 * Show / hide a DataTable's columns (AC-T02). The choice is kept per table in localStorage and
 * applied with a style rule on `[data-table] [data-col]`, so the server HTML never changes.
 */

const SAFE_KEY = /^[A-Za-z0-9_-]+$/;

export function ColumnChooser({
  tableId,
  columns,
  labels,
}: {
  tableId: string;
  /** The columns that can be hidden. */
  columns: { key: string; label: string }[];
  labels: { columns: string; columnsLabel: string };
}) {
  const [stored, setHidden] = useStored(`gc-admin-cols:${tableId}`, stringList);
  const keys = new Set(columns.map((c) => c.key));
  const hidden = stored.filter((key) => keys.has(key) && SAFE_KEY.test(key));
  const toggle = (key: string, show: boolean) => setHidden(show ? hidden.filter((k) => k !== key) : [...hidden, key]);
  const css = SAFE_KEY.test(tableId) ? hidden.map((key) => `[data-table="${tableId}"] [data-col="${key}"]{display:none}`).join("") : "";

  return (
    <details className="relative">
      <summary className="inline-flex h-10 cursor-pointer list-none items-center gap-2 rounded-[10px] border border-border bg-surface px-3 text-sm font-semibold text-navy-700 hover:bg-navy-50">
        <Columns3 aria-hidden="true" className="size-4" />
        {labels.columns}
        {hidden.length ? <span className="rounded-full bg-navy-100 px-1.5 text-xs tabular-nums">−{hidden.length}</span> : null}
      </summary>
      <fieldset className="absolute right-0 z-30 mt-2 w-56 space-y-1 rounded-(--radius-lg) border border-border bg-surface p-3 shadow-lg">
        <legend className="sr-only">{labels.columnsLabel}</legend>
        {columns.map((column) => (
          <label key={column.key} className="flex items-center gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-navy-50">
            <input
              type="checkbox"
              className="size-4 accent-navy-700"
              checked={!hidden.includes(column.key)}
              onChange={(event) => toggle(column.key, event.target.checked)}
            />
            {column.label}
          </label>
        ))}
      </fieldset>
      {css ? <style>{css}</style> : null}
    </details>
  );
}
