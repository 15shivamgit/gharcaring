"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { addLeadNote, assignLead, setLeadFollowUp, setLeadStatus, unsubscribe } from "@/lib/services/leads";
import { revealLeadPhone } from "@/lib/services/pii";
import { exportSubscribers } from "@/lib/export/subscribers";
import { pickQuery, subscriberFilters, SUBSCRIBER_QUERY_KEYS } from "@/lib/admin/lead-filters";
import { isAppError, type ErrorCode } from "@/lib/errors";
import type { RevealResult } from "@/lib/actions/admin-pii";
import type { ExportResult } from "@/lib/actions/admin-exports";

/*
 * Leads & subscribers (AC-T23, 09 §6.7b): assign, status, follow-up, notes, "Show number",
 * unsubscribe and the subscribers CSV. The services check the permission and the lead's city
 * again and write the audit rows.
 */

export type LeadActionResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };

const str = (value: unknown) => (typeof value === "string" ? value : "");

async function run(work: () => Promise<unknown>): Promise<LeadActionResult> {
  try {
    await work();
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-leads]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  refresh();
  return { ok: true };
}

export const assignLeadAction = adminAction("lead.manage", async (actor, leadId: unknown, assigneeId: unknown) =>
  run(() => assignLead(actor, str(leadId), str(assigneeId) || null)),
);

export const leadStatusAction = adminAction("lead.manage", async (actor, leadId: unknown, to: unknown, reason: unknown) =>
  run(() => setLeadStatus(actor, str(leadId), to, reason)),
);

export const leadFollowUpAction = adminAction("lead.manage", async (actor, leadId: unknown, at: unknown) =>
  run(() => setLeadFollowUp(actor, str(leadId), at)),
);

export const leadNoteAction = adminAction("lead.manage", async (actor, leadId: unknown, body: unknown) => run(() => addLeadNote(actor, str(leadId), body)));

export const revealLeadPhoneAction = adminAction("lead.view", async (actor, leadId: unknown): Promise<RevealResult> => {
  try {
    return { ok: true, value: await revealLeadPhone(actor, str(leadId)) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-leads] reveal", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
});

export const unsubscribeAction = adminAction("subscriber.manage", async (actor, subscriberId: unknown) => run(() => unsubscribe(actor, str(subscriberId))));

export const exportSubscribersAction = adminAction("subscriber.export", async (actor, query: unknown): Promise<ExportResult> => {
  try {
    return { ok: true, ...(await exportSubscribers(actor, subscriberFilters(pickQuery(SUBSCRIBER_QUERY_KEYS, query)))) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-leads] export", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
});
