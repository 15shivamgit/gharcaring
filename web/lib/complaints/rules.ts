import { z } from "zod";
import { complaintCategories, type BookingStatus, type ComplaintEventKind, type ComplaintStatus } from "@/lib/db/schema/enums";

/*
 * Complaint rules (P8-T03, 06 §15). Pure: shared by lib/services/complaints.ts, the customer's
 * report screen and the staff screens.
 */

/** A completed booking can be complained about for this long after `completed_at`. */
export const COMPLAINT_WINDOW_DAYS = 7;
export const COMPLAINT_WINDOW_MS = COMPLAINT_WINDOW_DAYS * 24 * 60 * 60_000;
import { COMPLAINT_TEXT_MAX, COMPLAINT_TEXT_MIN, MAX_COMPLAINT_PHOTOS } from "./limits";

export { COMPLAINT_TEXT_MAX, COMPLAINT_TEXT_MIN, MAX_COMPLAINT_PHOTOS };

export type ComplaintBlock = "not_completed" | "window_closed" | "exists";

/** Why this booking can't get a complaint now, or null when it can. */
export function complaintBlock(
  booking: { status: BookingStatus; completedAt: Date | null },
  { exists, now = new Date() }: { exists: boolean; now?: Date },
): ComplaintBlock | null {
  if (booking.status !== "completed") return "not_completed";
  if (exists) return "exists";
  if (!booking.completedAt || now.getTime() - booking.completedAt.getTime() > COMPLAINT_WINDOW_MS) return "window_closed";
  return null;
}

const text = (min: number) => z.string().trim().min(min).max(COMPLAINT_TEXT_MAX);

/** What the customer sends: one category and what happened. */
export const complaintInput = z.object({ category: z.enum(complaintCategories), description: text(COMPLAINT_TEXT_MIN) }).strict();
/** Staff: a resolution note for the customer (10–1000), an internal note or a reopen reason (1–1000). */
export const resolutionInput = text(COMPLAINT_TEXT_MIN);
export const staffNoteInput = text(1);

/** The staff actions and the status each needs and leads to. */
export const COMPLAINT_MOVES = {
  start: { from: ["open"], to: "in_progress", event: "started" },
  resolve: { from: ["open", "in_progress"], to: "resolved", event: "resolved" },
  reopen: { from: ["resolved"], to: "in_progress", event: "reopened" },
} as const satisfies Record<string, { from: readonly ComplaintStatus[]; to: ComplaintStatus; event: ComplaintEventKind }>;
export type ComplaintMove = keyof typeof COMPLAINT_MOVES;

/** Whether `move` is allowed from `status`. */
export function canMove(status: ComplaintStatus, move: ComplaintMove): boolean {
  return (COMPLAINT_MOVES[move].from as readonly ComplaintStatus[]).includes(status);
}

/** "Active" in the staff queue: not resolved yet. */
export const ACTIVE_COMPLAINT_STATUSES = ["open", "in_progress"] as const satisfies readonly ComplaintStatus[];

/** The events the customer sees on their booking (internal notes and reopen reasons stay with staff). */
export const CUSTOMER_EVENTS = ["raised", "started", "resolved"] as const satisfies readonly ComplaintEventKind[];
export function customerSees(event: ComplaintEventKind): boolean {
  return (CUSTOMER_EVENTS as readonly string[]).includes(event);
}
