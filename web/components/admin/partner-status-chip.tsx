import { CheckCircle2, Clock, PauseCircle, PencilLine, XCircle, type LucideIcon } from "lucide-react";
import type { MechanicStatus } from "@/lib/db/schema/enums";
import { cn } from "@/lib/utils/cn";

const STYLE: Record<MechanicStatus, { className: string; Icon: LucideIcon }> = {
  draft: { className: "bg-navy-50 text-ink-muted", Icon: PencilLine },
  pending_review: { className: "bg-amber-100 text-amber-800", Icon: Clock },
  approved: { className: "bg-green-50 text-green-700", Icon: CheckCircle2 },
  rejected: { className: "bg-orange-50 text-orange-700", Icon: XCircle },
  suspended: { className: "bg-red-50 text-red-600", Icon: PauseCircle },
};

/** A partner's application / account status (P3-T05). */
export function PartnerStatusChip({ status, label }: { status: MechanicStatus; label: string }) {
  const { className, Icon } = STYLE[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap", className)}>
      <Icon aria-hidden="true" className="size-3.5" />
      {label}
    </span>
  );
}
