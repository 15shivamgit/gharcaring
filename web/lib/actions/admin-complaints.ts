"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { addComplaintNote, moveComplaint } from "@/lib/services/complaints";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Complaints (P8-T03, 06 §15): start, resolve, reopen and internal notes. The services check
 * `complaint.manage` and the complaint's city again, write the timeline and the audit rows.
 */

export type ComplaintStaffResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };

const str = (value: unknown) => (typeof value === "string" ? value : "");

async function run(work: () => Promise<unknown>): Promise<ComplaintStaffResult> {
  try {
    await work();
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-complaints]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  refresh();
  return { ok: true };
}

export const moveComplaintAction = adminAction("complaint.manage", async (actor, complaintId: unknown, move: unknown, note: unknown) => {
  const m = str(move);
  if (m !== "start" && m !== "resolve" && m !== "reopen") return { ok: false, code: "VALIDATION" } satisfies ComplaintStaffResult;
  return run(() => moveComplaint(actor, str(complaintId), m, note));
});

export const complaintNoteAction = adminAction("complaint.manage", async (actor, complaintId: unknown, note: unknown) => run(() => addComplaintNote(actor, str(complaintId), note)));
