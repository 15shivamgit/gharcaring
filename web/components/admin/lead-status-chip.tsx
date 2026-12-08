import type { LeadStatus } from "@/lib/db/schema/enums";
import { cn } from "@/lib/utils/cn";

/** A lead's status as a coloured chip (AC-T23); colours from the design tokens. */
const TONE: Record<LeadStatus, string> = {
  new: "bg-blue-50 text-blue-600",
  contacted: "bg-navy-50 text-navy-700",
  follow_up: "bg-amber-50 text-amber-800",
  converted: "bg-green-50 text-green-700",
  closed: "border border-border bg-surface text-ink-muted",
};

export function LeadStatusChip({ status, label }: { status: LeadStatus; label: string }) {
  return <span className={cn("inline-block rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap", TONE[status])}>{label}</span>;
}
