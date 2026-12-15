"use server";

import { adminAction } from "@/lib/auth/admin-action";
import { bookingFilters, bookingQuery } from "@/lib/admin/booking-filters";
import { exportBookings } from "@/lib/export/bookings";
import { exportUserData } from "@/lib/export/user-data";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Exports (AC-T02, ADR-033): the file's text comes back to the browser, which saves it. The
 * on-screen filters arrive as the page's URL query.
 */

export type ExportResult = { ok: true; filename: string; csv: string; rows: number; capped: boolean } | { ok: false; code: ErrorCode | "generic" };

export const exportBookingsAction = adminAction("booking.export", async (actor, query: unknown): Promise<ExportResult> => {
  try {
    return { ok: true, ...(await exportBookings(actor, bookingFilters(bookingQuery(query)))) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-exports]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
});

export type UserDataResult = { ok: true; filename: string; json: string } | { ok: false; code: ErrorCode | "generic" };

/** A customer's or partner's data as JSON (DPDP access request, P8-T02); audited `privacy.export`. */
export const exportUserDataAction = adminAction("privacy.requests", async (actor, userId: string): Promise<UserDataResult> => {
  try {
    return { ok: true, ...(await exportUserData(actor, String(userId))) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-exports]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
});
