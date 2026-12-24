import type { CustomerPlanView } from "@/lib/plans/purchase";
import { cn } from "@/lib/utils/cn";

const STYLE: Record<CustomerPlanView, string> = {
  active: "bg-green-50 text-green-700",
  ended: "bg-navy-50 text-ink-muted",
  pending: "bg-orange-50 text-orange-700",
  cancelled: "bg-navy-50 text-ink-muted",
  refund_due: "bg-orange-50 text-orange-700",
};

/** A bought plan's state (P9-T08): Active, Ended, Payment not finished, Cancelled, Refund due. */
export function PlanStateChip({ view, label }: { view: CustomerPlanView; label: string }) {
  return (
    <span className={cn("inline-flex rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap", STYLE[view])} data-plan-state={view}>
      {label}
    </span>
  );
}
