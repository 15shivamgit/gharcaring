"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { estimateRecipients } from "@/lib/data/broadcasts";
import { cancelBroadcast, createBroadcast } from "@/lib/services/broadcasts";
import { resetTemplate, restoreTemplate, saveTemplate, sendTemplateTest, type TemplateTestResult } from "@/lib/services/message-templates";

/*
 * Communication (AC-T08, 09 §6.6): notification templates (`comms.templates`) and broadcasts
 * (`comms.broadcast`). The services check the permission, the type and the cities again and write
 * the audit rows. A refused template names the unknown variables in `detail`.
 */

export type CommsResult = { ok: true } | { ok: false; code: ErrorCode; detail?: string };

async function run(work: () => Promise<unknown>, again = true): Promise<CommsResult> {
  try {
    await work();
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code, ...(error.code === "TEMPLATE_UNKNOWN_VARIABLE" ? { detail: error.message } : {}) };
    console.error("[admin] communication action failed", error);
    return { ok: false, code: "VALIDATION" };
  }
  if (again) refresh();
  return { ok: true };
}

export const saveTemplateAction = adminAction("comms.templates", (actor, type: unknown, input: unknown) => run(() => saveTemplate(actor, type, input)));

export const restoreTemplateAction = adminAction("comms.templates", (actor, type: unknown, versionId: unknown) => run(() => restoreTemplate(actor, type, versionId)));

export const resetTemplateAction = adminAction("comms.templates", (actor, type: unknown) => run(() => resetTemplate(actor, type)));

export const testTemplateAction = adminAction("comms.templates", async (actor, type: unknown, input: unknown): Promise<({ ok: true; result: TemplateTestResult }) | Exclude<CommsResult, { ok: true }>> => {
  let result: TemplateTestResult = "failed";
  const out = await run(async () => {
    result = await sendTemplateTest(actor, type, input);
  }, false);
  return out.ok ? { ok: true, result } : out;
});

export const estimateBroadcastAction = adminAction("comms.broadcast", async (actor, audience: unknown): Promise<{ ok: true; count: number | null } | { ok: false; code: ErrorCode }> => {
  try {
    return { ok: true, count: await estimateRecipients(actor, audience) };
  } catch (error) {
    return { ok: false, code: isAppError(error) ? error.code : "VALIDATION" };
  }
});

export const createBroadcastAction = adminAction("comms.broadcast", (actor, input: unknown) => run(() => createBroadcast(actor, input)));

export const cancelBroadcastAction = adminAction("comms.broadcast", (actor, id: unknown) => run(() => cancelBroadcast(actor, id)));
