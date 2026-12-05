"use server";

import { refresh } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { isAdmin, type Actor } from "@/lib/auth/actor";
import { reviewMechanic, setMechanicStatus } from "@/lib/services/mechanics";
import { isAppError } from "@/lib/errors";
import type { AdminActionResult } from "@/lib/actions/admin-bookings";
import type { DocumentType } from "@/lib/db/schema/enums";

/*
 * Staff partner actions (P3-T05, FR-D-04). The services check the role, the status transition
 * and the reason again, and write the audit row in the same transaction.
 */

async function run(work: (actor: Actor) => Promise<unknown>): Promise<AdminActionResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  if (!isAdmin(session.actor)) return { ok: false, code: "FORBIDDEN" };
  try {
    await work(session.actor);
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin] partner action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
  refresh();
  return { ok: true };
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export async function approvePartnerAction(mechanicId: unknown) {
  return run((actor) => reviewMechanic(actor, str(mechanicId), { approve: true }));
}

/** Reject with a reason; `rejectDocs` are the documents the technician must take again. */
export async function rejectPartnerAction(mechanicId: unknown, reason: unknown, rejectDocs: unknown) {
  // The service validates the document types (zod); the cast only satisfies the input type.
  const docs = strings(rejectDocs) as DocumentType[];
  return run((actor) => reviewMechanic(actor, str(mechanicId), { approve: false, reason: str(reason), rejectDocs: docs }));
}

export async function suspendPartnerAction(mechanicId: unknown, reason: unknown) {
  return run((actor) => setMechanicStatus(actor, str(mechanicId), "suspended", str(reason)));
}

export async function reinstatePartnerAction(mechanicId: unknown, reason: unknown) {
  return run((actor) => setMechanicStatus(actor, str(mechanicId), "approved", str(reason) || null));
}
