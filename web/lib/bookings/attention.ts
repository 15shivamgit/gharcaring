import "server-only";
import { and, eq, gte, lt, notExists, or, sql, type SQL } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookingOffers, bookings } from "@/lib/db/schema";
import { REVISIT_FLAG } from "./warranty";

/*
 * Bookings that need staff (P4-T10, 03 §7 `unassigned_alert`, 08 admin dashboard): pending and
 * created more than 10 minutes ago, or pending and dispatch gave up (attempts used, no offer
 * open). Shared by the dashboard (live list) and the alert job (one event per booking).
 * A warranty re-visit waiting for review (P8-T13) isn't one: it has its own queue and badge.
 */

export const STALE_PENDING_MINUTES = 10;

/** Why a booking is waiting for staff, for the dashboard chip and the alert event. */
/** `manual`: auto-dispatch is switched off (AC-T07). */
export type AttentionReason = "no_pin" | "exhausted" | "offering" | "waiting" | "manual";

const openOffer = () => requireDb().select({ one: sql`1` }).from(bookingOffers).where(eq(bookingOffers.openBookingId, bookings.id));

/** Not a warranty re-visit still waiting for staff to approve it (P8-T13, 06 §12). */
export const notAwaitingReview = (): SQL => sql`NOT JSON_CONTAINS(${bookings.flags}, JSON_QUOTE(${REVISIT_FLAG}))`;

/** WHERE clause on `bookings` for "needs staff". */
export function needsStaff(now: Date, maxAttempts: number): SQL {
  const staleBefore = new Date(now.getTime() - STALE_PENDING_MINUTES * 60_000);
  return and(
    eq(bookings.status, "pending"),
    notAwaitingReview(),
    or(lt(bookings.createdAt, staleBefore), and(gte(bookings.dispatchAttempts, maxAttempts), notExists(openOffer()))),
  )!;
}

/** Select this as `hasOpenOffer` next to `lat` and `dispatchAttempts` to work out the reason. */
export const hasOpenOffer = () => sql<number>`EXISTS(${openOffer()})`.mapWith(Number);

export function attentionReason(
  row: { lat: number | null; dispatchAttempts: number; hasOpenOffer: number | boolean },
  maxAttempts: number,
  autoDispatch = true,
): AttentionReason {
  if (row.lat === null) return "no_pin";
  if (row.hasOpenOffer) return "offering";
  if (!autoDispatch) return "manual";
  return row.dispatchAttempts >= maxAttempts ? "exhausted" : "waiting";
}
