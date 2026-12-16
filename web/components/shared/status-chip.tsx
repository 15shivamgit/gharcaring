import {
  Bike,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  Search,
  UserCheck,
  Wrench,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";

export type BookingStatus =
  | "pending"
  | "assigned"
  | "on_the_way"
  | "arrived"
  | "inspecting"
  | "estimate_sent"
  | "in_repair"
  | "completed"
  | "cancelled";

/** Colour + icon per status (guides/03 §2 "Status chip mapping"). */
const STATUS_STYLE: Record<BookingStatus, { className: string; Icon: LucideIcon }> = {
  pending: { className: "bg-amber-100 text-amber-800", Icon: Clock },
  assigned: { className: "bg-blue-50 text-blue-600", Icon: UserCheck },
  on_the_way: { className: "bg-blue-50 text-blue-600", Icon: Bike },
  arrived: { className: "bg-blue-50 text-blue-600", Icon: MapPin },
  inspecting: { className: "bg-blue-50 text-blue-600", Icon: Search },
  estimate_sent: { className: "bg-orange-50 text-orange-700", Icon: FileText },
  in_repair: { className: "bg-blue-50 text-blue-600", Icon: Wrench },
  completed: { className: "bg-green-50 text-green-700", Icon: CheckCircle2 },
  cancelled: { className: "bg-slate-100 text-ink-muted dark:bg-navy-50", Icon: XCircle },
};

export function StatusChip({ status, label }: { status: BookingStatus; label: string }) {
  const { className, Icon } = STATUS_STYLE[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {label}
    </span>
  );
}
