import Link from "next/link";
import { X } from "lucide-react";
import { fmt } from "@/lib/i18n/format";

/*
 * The active filters as chips (AC-T02, 09 §5): each removes itself through a link, and "Clear all"
 * goes back to the plain list. Nothing is shown without filters.
 */

export type FilterChip = { key: string; label: string; value: string; removeHref: string };

export function FilterChips({
  chips,
  clearHref,
  labels,
}: {
  chips: FilterChip[];
  clearHref: string;
  labels: { activeFilters: string; removeFilter: string; clearAll: string };
}) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="filter-chips">
      <ul aria-label={labels.activeFilters} className="flex flex-wrap gap-2">
        {chips.map((chip) => (
          <li key={chip.key} className="inline-flex items-center gap-1 rounded-full border border-border bg-navy-50 py-1 pr-1 pl-3 text-sm">
            <span>
              <span className="text-ink-muted">{chip.label}:</span> <span className="font-semibold">{chip.value}</span>
            </span>
            <Link
              href={chip.removeHref}
              aria-label={fmt(labels.removeFilter, { label: `${chip.label}: ${chip.value}` })}
              className="grid size-7 place-items-center rounded-full text-ink-muted hover:bg-navy-100 hover:text-ink"
            >
              <X aria-hidden="true" className="size-4" />
            </Link>
          </li>
        ))}
      </ul>
      <Link href={clearHref} className="text-sm font-semibold text-navy-700 hover:underline">
        {labels.clearAll}
      </Link>
    </div>
  );
}
