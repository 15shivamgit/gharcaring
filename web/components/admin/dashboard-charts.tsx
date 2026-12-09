import { projectPoints, sparklinePath, type MapPoint } from "@/lib/admin/dashboard-widgets";
import { cn } from "@/lib/utils/cn";

/*
 * The dashboard's small charts (AC-T03, 09 §4): inline SVG and CSS only — no chart library and no
 * client JS. Each has a text alternative; the numbers are also printed next to them.
 */

/** A line through `values` (oldest first). `label` reads the values out for screen readers. */
export function Sparkline({ values, label, className }: { values: readonly number[]; label: string; className?: string }) {
  const width = 100;
  const height = 24;
  return (
    <svg viewBox={`-2 -2 ${width + 4} ${height + 4}`} preserveAspectRatio="none" role="img" aria-label={label} className={cn("h-6 w-full", className)} data-testid="sparkline">
      <path d={sparklinePath(values, width, height)} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const DOT = { online: "fill-green-600", job: "fill-blue-600" } as const;

/** Technicians as dots, placed relative to each other (no tiles). `empty` shows when there are none. */
export function MiniMap({ dots, label, empty }: { dots: readonly MapPoint<"online" | "job">[]; label: string; empty: string }) {
  if (dots.length === 0) return <p className="rounded-md bg-navy-50 p-3 text-sm text-ink-muted">{empty}</p>;
  const width = 240;
  const height = 120;
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className="h-32 w-full rounded-md bg-navy-50" data-testid="mini-map">
      {projectPoints(dots, width, height, 12).map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={5} className={cn(DOT[p.kind], "stroke-surface")} strokeWidth={1.5} data-kind={p.kind} />
      ))}
    </svg>
  );
}

/** Horizontal bars with the number printed; the longest row fills the width. */
export function BarList({ rows, testId }: { rows: readonly { key: string; label: string; n: number }[]; testId?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul className="space-y-1.5" data-testid={testId}>
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[minmax(0,8rem)_1fr_2.5rem] items-center gap-2 text-sm" data-row={r.key}>
          <span className="truncate">{r.label}</span>
          <span className="h-2.5 rounded-full bg-navy-50" aria-hidden="true">
            <span className="block h-full rounded-full bg-navy-700" style={{ width: `${Math.round((r.n / max) * 100)}%` }} />
          </span>
          <span className="text-right font-semibold tabular-nums">{r.n}</span>
        </li>
      ))}
    </ul>
  );
}
