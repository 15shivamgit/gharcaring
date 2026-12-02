import { cn } from "@/lib/utils/cn";

export function PriceRow({
  label,
  amount,
  emphasis = false,
}: {
  label: string;
  /** Already formatted, e.g. formatINR(19900) */
  amount: string;
  emphasis?: boolean;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", emphasis && "font-bold")}>
      <span className={emphasis ? "text-ink" : "text-ink-muted"}>{label}</span>
      <span className="tabular-nums">{amount}</span>
    </div>
  );
}
