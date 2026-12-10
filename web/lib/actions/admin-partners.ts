"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { reviewMechanic, setMechanicStatus } from "@/lib/services/mechanics";
import { endMechanicPause, pauseMechanic, warnMechanic } from "@/lib/services/mechanic-quality";
import { isAppError } from "@/lib/errors";
import type { AdminActionResult } from "@/lib/actions/admin-bookings";
import type { DocumentType } from "@/lib/db/schema/enums";

/*
 * Staff partner actions (P3-T05, FR-D-04). The services check the permission with the partner's
 * city (AC-T01), the status transition and the reason again, and write the audit row in the same
 * transaction. Approving is checked only in the service: a field agent may approve while
 * `field_can_approve` is on, without `partner.approve` (09 §2).
 */

async function run(work: () => Promise<unknown>): Promise<AdminActionResult> {
  try {
    await work();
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

export const approvePartnerAction = adminAction("partner.view", (actor, mechanicId: unknown) => run(() => reviewMechanic(actor, str(mechanicId), { approve: true })));

/** Reject with a reason; `rejectDocs` are the documents the technician must take again. */
export const rejectPartnerAction = adminAction("partner.approve", (actor, mechanicId: unknown, reason: unknown, rejectDocs: unknown) => {
  // The service validates the document types (zod); the cast only satisfies the input type.
  const docs = strings(rejectDocs) as DocumentType[];
  return run(() => reviewMechanic(actor, str(mechanicId), { approve: false, reason: str(reason), rejectDocs: docs }));
});

export const suspendPartnerAction = adminAction("partner.suspend", (actor, mechanicId: unknown, reason: unknown) =>
  run(() => setMechanicStatus(actor, str(mechanicId), "suspended", str(reason))),
);

export const reinstatePartnerAction = adminAction("partner.suspend", (actor, mechanicId: unknown, reason: unknown) =>
  run(() => setMechanicStatus(actor, str(mechanicId), "approved", str(reason) || null)),
);

// ── Quality actions (AC-T06, lib/services/mechanic-quality.ts) ──

export const warnPartnerAction = adminAction("partner.suspend", (actor, mechanicId: unknown, reason: unknown) =>
  run(() => warnMechanic(actor, str(mechanicId), { reason: str(reason) })),
);

export const pausePartnerAction = adminAction("partner.suspend", (actor, mechanicId: unknown, length: unknown, reason: unknown) =>
  run(() => pauseMechanic(actor, str(mechanicId), { length: str(length), reason: str(reason) })),
);

export const endPausePartnerAction = adminAction("partner.suspend", (actor, mechanicId: unknown) => run(() => endMechanicPause(actor, str(mechanicId), {})));
