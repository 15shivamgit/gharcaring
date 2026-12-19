"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { inviteStaff, resetStaffMfa, setStaffActive, updateStaff } from "@/lib/services/staff";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * Staff & roles (AC-T17, 09 §6.8). The services check `staff.manage` again and refuse changes to
 * one's own access and to the last super admin.
 */

export type StaffActionResult = { ok: true; id?: string } | { ok: false; code: ErrorCode | "generic" };

const str = (value: unknown) => (typeof value === "string" ? value : "");

async function run(work: () => Promise<unknown>, id?: (out: unknown) => string | undefined): Promise<StaffActionResult> {
  let created: string | undefined;
  try {
    const out = await work();
    created = id?.(out);
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-staff]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  refresh();
  return created ? { ok: true, id: created } : { ok: true };
}

export const inviteStaffAction = adminAction("staff.manage", async (actor, input: unknown) =>
  run(
    () => inviteStaff(actor, input),
    (out) => (out as { userId: string }).userId,
  ),
);

export const updateStaffAction = adminAction("staff.manage", async (actor, id: unknown, input: unknown) => run(() => updateStaff(actor, str(id), input)));

export const deactivateStaffAction = adminAction("staff.manage", async (actor, id: unknown, reason: unknown) => run(() => setStaffActive(actor, str(id), false, reason)));

export const reactivateStaffAction = adminAction("staff.manage", async (actor, id: unknown) => run(() => setStaffActive(actor, str(id), true)));

export const resetStaffMfaAction = adminAction("staff.manage", async (actor, id: unknown, reason: unknown) => run(() => resetStaffMfa(actor, str(id), reason)));
