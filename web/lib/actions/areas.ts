"use server";

import { getActiveSession } from "@/lib/auth/session";
import { isAppError } from "@/lib/errors";
import { notifyAreaInterest } from "@/lib/services/leads";

/*
 * Booking step 2's "Notify me when you launch here" (P4-T05, 03 "Notify me"): the signed-in
 * customer's own address outside our areas becomes an `area_interest` lead.
 */

export type NotifyAreaResult = { ok: true } | { ok: false; code: "UNAUTHENTICATED" | "NOT_FOUND" | "UNAVAILABLE" };

export async function notifyAreaAction(addressId: unknown): Promise<NotifyAreaResult> {
  const session = await getActiveSession();
  if (!session || session.actor.role !== "customer") return { ok: false, code: "UNAUTHENTICATED" };
  if (typeof addressId !== "string") return { ok: false, code: "NOT_FOUND" };
  try {
    await notifyAreaInterest(session.actor, addressId);
    return { ok: true };
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") return { ok: false, code: "NOT_FOUND" };
    console.error("[areas] notify failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "UNAVAILABLE" };
  }
}
