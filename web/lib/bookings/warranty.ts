import type { BookingStatus } from "@/lib/db/schema/enums";

/*
 * Warranty re-visit rules (P8-T13, FR-C-25, 06 §12). Pure: shared by lib/services/warranty.ts,
 * dispatch, the customer's booking screens and the staff screens. No zod here (client forms import
 * the limits): the inputs are in lib/validation/warranty.ts.
 */

/** Set on a re-visit until staff approve or reject it; nothing dispatches it meanwhile. */
export const REVISIT_FLAG = "warranty_review";

export const REVISIT_NOTE_MIN = 10;
export const REVISIT_NOTE_MAX = 500;
export const REVISIT_REASON_MIN = 3;
export const REVISIT_REASON_MAX = 500;

const DAY_MS = 24 * 60 * 60_000;

export type RevisitBlock = "off" | "not_repaired" | "is_revisit" | "window_closed" | "exists";

/** The last moment a re-visit can be asked for, or null when there is no warranty on this booking. */
export function warrantyEndsAt(booking: { completedAt: Date | null }, warrantyDays: number): Date | null {
  if (!booking.completedAt || warrantyDays <= 0) return null;
  return new Date(booking.completedAt.getTime() + warrantyDays * DAY_MS);
}

/**
 * Why this booking can't get a free re-visit now, or null when it can: re-visits on (warranty days
 * > 0), a repair (completed with an approved estimate), not itself a re-visit, inside the window,
 * and no earlier re-visit (`exists`, see `countsAsRevisit`).
 */
export function revisitBlock(
  booking: { status: BookingStatus; completedAt: Date | null; approvedEstimatePaise: number | null; isWarrantyRevisit: boolean },
  { exists, warrantyDays, now = new Date() }: { exists: boolean; warrantyDays: number; now?: Date },
): RevisitBlock | null {
  if (warrantyDays <= 0) return "off";
  if (booking.status !== "completed" || booking.approvedEstimatePaise === null) return "not_repaired";
  if (booking.isWarrantyRevisit) return "is_revisit";
  if (exists) return "exists";
  const ends = warrantyEndsAt(booking, warrantyDays);
  if (!ends || now.getTime() > ends.getTime()) return "window_closed";
  return null;
}

/**
 * Whether an earlier re-visit uses up the warranty: all do, except one the customer withdrew
 * before anyone was assigned (they may ask again). A rejected one counts.
 */
export function countsAsRevisit(r: { status: BookingStatus; cancelledBy: string | null; mechanicId: string | null }): boolean {
  return !(r.status === "cancelled" && r.cancelledBy === "customer" && r.mechanicId === null);
}

/** A re-visit still waiting for staff. */
export function awaitingReview(booking: { flags: readonly string[] }): boolean {
  return booking.flags.includes(REVISIT_FLAG);
}

/** Labour for the same fault is free on a re-visit: only parts may cost money. */
export function chargesLabour(items: readonly { kind: "part" | "labour"; amount_paise: number }[]): boolean {
  return items.some((i) => i.kind === "labour" && i.amount_paise > 0);
}

/** Dispatch on a re-visit: the original technician first when they are among the candidates. */
export function preferOriginal<T extends { mechanicId: string }>(candidates: readonly T[], originalId: string | null): T | undefined {
  return (originalId ? candidates.find((c) => c.mechanicId === originalId) : undefined) ?? candidates[0];
}
