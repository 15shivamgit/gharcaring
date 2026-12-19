"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { parseAuditFilters } from "@/lib/admin/audit";
import { exportAuditLog } from "@/lib/export/audit";
import { completePrivacyRequest, createPrivacyRequest, deleteForPrivacyRequest, rejectPrivacyRequest } from "@/lib/services/privacy-requests";
import { isAppError, type ErrorCode } from "@/lib/errors";
import type { ExportResult } from "@/lib/actions/admin-exports";

/*
 * System pages (AC-T16, 09 §6.8): privacy requests and the audit log CSV. The services and readers
 * check the permission again (privacy.requests; the CSV is super admin only).
 */

export type PrivacyActionResult = { ok: true; id?: string } | { ok: false; code: ErrorCode | "generic" };

const str = (value: unknown) => (typeof value === "string" ? value : "");

async function run(work: () => Promise<string | void | object>): Promise<PrivacyActionResult> {
  let id: string | undefined;
  try {
    const out = await work();
    if (typeof out === "string") id = out;
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-system]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  refresh();
  return id ? { ok: true, id } : { ok: true };
}

export const createPrivacyRequestAction = adminAction("privacy.requests", async (actor, userId: unknown, input: unknown) => run(() => createPrivacyRequest(actor, str(userId), input)));

export const completePrivacyRequestAction = adminAction("privacy.requests", async (actor, id: unknown, note: unknown) => run(() => completePrivacyRequest(actor, str(id), note)));

export const rejectPrivacyRequestAction = adminAction("privacy.requests", async (actor, id: unknown, reason: unknown) => run(() => rejectPrivacyRequest(actor, str(id), reason)));

export const deleteForPrivacyRequestAction = adminAction("privacy.requests", async (actor, id: unknown, note: unknown) => run(() => deleteForPrivacyRequest(actor, str(id), note)));

export const exportAuditLogAction = adminAction("audit.view", async (actor, query: unknown): Promise<ExportResult> => {
  try {
    const q = typeof query === "object" && query !== null ? (query as Record<string, unknown>) : {};
    return { ok: true, ...(await exportAuditLog(actor, parseAuditFilters(q))) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-system]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
});
