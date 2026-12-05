import { cn } from "@/lib/utils/cn";

const SIZE = 120;
const STROKE = 10;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * The offer timer (guides/03 §9, P4-T08): a ring that empties as the seconds run out, with the
 * number in the middle. Orange while there is time, red in the last 10 seconds. Decorative for
 * screen readers — the caller announces the time left in words.
 */
export function CountdownRing({ seconds, total, unit, className }: { seconds: number; total: number; unit: string; className?: string }) {
  const share = total > 0 ? Math.min(1, Math.max(0, seconds / total)) : 0;
  const urgent = seconds <= 10;
  return (
    <div aria-hidden="true" className={cn("relative grid size-30 place-items-center", className)}>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="absolute inset-0 size-full -rotate-90">
        <circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" strokeWidth={STROKE} className="stroke-navy-100" />
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - share)}
          className={cn("transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none", urgent ? "stroke-red-600" : "stroke-orange-500")}
        />
      </svg>
      <span className="text-center leading-none">
        <span data-testid="offer-seconds" className={cn("block text-3xl font-bold tabular-nums", urgent ? "text-red-600" : "text-ink")}>
          {seconds}
        </span>
        <span className="text-xs text-ink-muted">{unit}</span>
      </span>
    </div>
  );
}
