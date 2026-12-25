import type { ActorType, BookingStatus, ServiceKind } from "@/lib/db/schema/enums";

/*
 * Booking state machine (06-module-booking §1–§2). Services call assertTransition before every
 * status change; anything not listed here is rejected with INVALID_TRANSITION.
 */

export const FINAL_STATUSES: readonly BookingStatus[] = ["completed", "cancelled"];

const NON_FINAL: BookingStatus[] = [
  "pending",
  "assigned",
  "on_the_way",
  "arrived",
  "inspecting",
  "estimate_sent",
  "in_repair",
];

/** from → allowed next statuses. */
export const TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  pending: ["assigned", "cancelled"],
  assigned: ["pending", "on_the_way", "cancelled"],
  on_the_way: ["arrived", "cancelled"],
  arrived: ["inspecting", "cancelled"],
  // inspecting → completed: only a plan visit with nothing to repair (finishPlanVisit, P9-T09, 06 §18.3).
  inspecting: ["estimate_sent", "completed", "cancelled"],
  estimate_sent: ["in_repair", "completed", "inspecting", "cancelled"],
  in_repair: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export function canTransition(from: BookingStatus, to: BookingStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isFinal(status: BookingStatus): boolean {
  return FINAL_STATUSES.includes(status);
}

/** Who may cancel from which status (§7): customers until the job starts, staff any non-final. */
export function canCancel(status: BookingStatus, by: ActorType): boolean {
  if (by === "admin") return NON_FINAL.includes(status);
  if (by === "customer") return ["pending", "assigned", "on_the_way", "arrived"].includes(status);
  return false;
}

/**
 * Customer late-cancel fee applies once the technician is on the way (§7). Staff cancels are free,
 * and so is cancelling a scrap pickup (§16).
 */
export function cancellationFeeFor(status: BookingStatus, by: ActorType, lateFeePaise: number, kind: ServiceKind = "repair"): number {
  if (kind === "scrap") return 0;
  return by === "customer" && (status === "on_the_way" || status === "arrived") ? lateFeePaise : 0;
}

/**
 * A cancelled booking's late-cancel fee is paid online on that booking (06 §7, P7-T08): a fee,
 * not carried to a later booking, while `late_cancel_fee_next_booking` is off.
 */
export function feePayableOnline(
  booking: { status: BookingStatus; cancellationFeePaise: number; feeCarriedTo: string | { id: string } | null },
  carryToNext: boolean,
): boolean {
  return booking.status === "cancelled" && booking.cancellationFeePaise > 0 && booking.feeCarriedTo === null && !carryToNext;
}

/** Date/slot can change only before the technician sets off (06 §2, 03 §4). */
export function canReschedule(status: BookingStatus): boolean {
  return status === "pending" || status === "assigned";
}
