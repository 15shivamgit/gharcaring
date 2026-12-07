"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { Bookmark, Trash2 } from "lucide-react";
import { useStored } from "@/lib/admin/use-stored";
import { fmt } from "@/lib/i18n/format";
import { Button } from "@/components/ui/button";

/*
 * Saved views (AC-T02, 09 §5): the current filters under a name, per table, in localStorage
 * (v1: on this device only). A view is just the list's URL query, so opening one is a link.
 */

export const MAX_VIEWS = 20;

type View = { name: string; query: string };

function views(value: unknown): View[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is View => typeof v?.name === "string" && typeof v?.query === "string").slice(0, MAX_VIEWS);
}

export function SavedViews({
  tableId,
  base,
  query,
  labels,
}: {
  tableId: string;
  /** The list's path, e.g. /en/admin/bookings. */
  base: string;
  /** The current filters as a URL query, without `?` and without the page. */
  query: string;
  labels: { views: string; noViews: string; viewName: string; saveView: string; deleteView: string; viewsFull: string };
}) {
  const [saved, setSaved] = useStored(`gc-admin-views:${tableId}`, views);
  const [name, setName] = useState("");
  const inputId = useId();
  const trimmed = name.trim().slice(0, 40);
  const replacing = saved.some((v) => v.name === trimmed);
  const full = saved.length >= MAX_VIEWS && !replacing;

  function save() {
    if (!trimmed || full) return;
    setSaved([...saved.filter((v) => v.name !== trimmed), { name: trimmed, query }]);
    setName("");
  }

  return (
    <details className="relative">
      <summary className="inline-flex h-10 cursor-pointer list-none items-center gap-2 rounded-[10px] border border-border bg-surface px-3 text-sm font-semibold text-navy-700 hover:bg-navy-50">
        <Bookmark aria-hidden="true" className="size-4" />
        {labels.views}
        {saved.length ? <span className="rounded-full bg-navy-100 px-1.5 text-xs tabular-nums">{saved.length}</span> : null}
      </summary>
      <div className="absolute left-0 z-30 mt-2 w-72 space-y-3 rounded-(--radius-lg) border border-border bg-surface p-3 shadow-lg" data-testid="saved-views">
        {saved.length === 0 ? (
          <p className="text-sm text-ink-muted">{labels.noViews}</p>
        ) : (
          <ul className="space-y-1">
            {saved.map((view) => (
              <li key={view.name} className="flex items-center gap-1">
                <Link href={view.query ? `${base}?${view.query}` : base} className="min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-sm font-medium text-navy-700 hover:bg-navy-50">
                  {view.name}
                </Link>
                <button
                  type="button"
                  aria-label={fmt(labels.deleteView, { name: view.name })}
                  onClick={() => setSaved(saved.filter((v) => v.name !== view.name))}
                  className="grid size-8 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="space-y-2 border-t border-border pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <label htmlFor={inputId} className="block text-sm font-semibold">
            {labels.viewName}
          </label>
          <input
            id={inputId}
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
            className="h-10 w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-ink focus:border-navy-700 focus:outline-none"
          />
          {full ? <p className="text-xs text-red-600">{fmt(labels.viewsFull, { max: MAX_VIEWS })}</p> : null}
          <Button type="submit" size="sm" block disabled={!trimmed || full}>
            {labels.saveView}
          </Button>
        </form>
      </div>
    </details>
  );
}
