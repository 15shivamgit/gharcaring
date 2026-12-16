import type { ComplaintStatus } from "@/lib/db/schema/enums";
import { cn } from "@/lib/utils/cn";

/** A complaint's status as a coloured chip (P8-T03); colours from the design tokens. */
const TONE: Record<ComplaintStatus, string> = {
  open: "bg-red-50 text-red-600",
  in_progress: "bg-amber-100 text-amber-800",
  resolved: "bg-green-50 text-green-700",
};

export function ComplaintStatusChip({ status, label }: { status: ComplaintStatus; label: string }) {
  return <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap", TONE[status])}>{label}</span>;
}
