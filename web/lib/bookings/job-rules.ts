import type { BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import { slotStart } from "./slots";

/*
 * Rules of the visit shared by the job services (lib/services/jobs.ts) and the partner screens
 * (06-module-booking §2, §5; NFR-S-05). Pure, so the UI shows exactly what the server allows.
 */

/** "Start journey" opens this long before the slot starts (06 §2). */
export const JOURNEY_LEAD_MS = 2 * 60 * 60 * 1000;
/** Farther than this from the pin when arriving → `location_mismatch` (06 §2, §5). */
export const ARRIVAL_RADIUS_M = 300;
/** Wrong start codes allowed before the code locks (06 §5). */
export const MAX_OTP_ATTEMPTS = 5;
/** NFR-S-05: the two parties see each other's number until this long after completion. */
export const CUSTOMER_PHONE_AFTER_DONE_MS = 24 * 60 * 60 * 1000;
/** Q19 (ADR-036): the technician sees a finished job's street line and pin this long after it ended. */
export const STREET_AFTER_DONE_MS = 7 * 24 * 60 * 60 * 1000;

// Estimate limits (06 §6) — checked by lib/validation/job.ts and shown by the builder.
export const ESTIMATE_MAX_ITEMS = 20;
export const ESTIMATE_ITEM_NAME_MAX = 80;
/** ₹50,000 per line (06 §2). */
export const ESTIMATE_ITEM_MAX_PAISE = 5_000_000;
export const ESTIMATE_NOTE_MAX = 500;
export const REJECT_REASON_MAX = 500;

const ON_JOB: readonly BookingStatus[] = ["assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"];

/** When the mechanic may tap "Start journey" for this date + slot. */
export function journeyOpensAt(date: string, slot: TimeSlot): Date {
  return new Date(slotStart(date, slot).getTime() - JOURNEY_LEAD_MS);
}

/**
 * NFR-S-05: the customer's number for the mechanic, and the mechanic's number for the customer —
 * from `assigned` until 24 h after `completed`; never for cancelled jobs.
 */
export function phonesVisible(status: BookingStatus, completedAt: Date | null, now: Date = new Date()): boolean {
  if (ON_JOB.includes(status)) return true;
  return status === "completed" && completedAt !== null && now.getTime() - completedAt.getTime() < CUSTOMER_PHONE_AFTER_DONE_MS;
}

/**
 * Q19 (ADR-036): the technician's view of the customer's street line, landmark and map pin —
 * while the job is on, and for 7 days after it was completed or cancelled. After that their job
 * history keeps only the area, city and PIN.
 */
export function streetVisible(
  job: { status: BookingStatus; completedAt: Date | null; cancelledAt: Date | null },
  now: Date = new Date(),
): boolean {
  if (ON_JOB.includes(job.status)) return true;
  const endedAt = job.status === "completed" ? job.completedAt : job.status === "cancelled" ? job.cancelledAt : null;
  return endedAt !== null && now.getTime() - endedAt.getTime() < STREET_AFTER_DONE_MS;
}

/** The address the technician may see now: past the window, no street line or landmark. */
export function addressForTechnician<A extends { line1: string; landmark: string | null }>(address: A, visible: boolean): A {
  return visible ? address : { ...address, line1: "", landmark: null };
}
