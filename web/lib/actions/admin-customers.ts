"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { addCustomerNote, setCustomerBlocked, setCustomerTags } from "@/lib/services/customers";
import { revealCustomerPhone } from "@/lib/services/pii";
import { isAppError, type ErrorCode } from "@/lib/errors";
import type { RevealResult } from "@/lib/actions/admin-pii";

/*
 * Customers module (AC-T05, 09 §6.2): notes, tags, block / unblock and "Show number". The services
 * check the permission and the staff member's cities again and write the audit rows.
 */

export type CustomerActionResult = { ok: true } | { ok: false; code: ErrorCode | "generic" };

const id = (value: unknown) => (typeof value === "string" ? value : "");

async function run(work: () => Promise<unknown>): Promise<CustomerActionResult> {
  try {
    await work();
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-customers]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  refresh();
  return { ok: true };
}

export const addCustomerNoteAction = adminAction("customer.note", async (actor, customerId: unknown, body: unknown) =>
  run(() => addCustomerNote(actor, id(customerId), body)),
);

export const setCustomerTagsAction = adminAction("customer.note", async (actor, customerId: unknown, tags: unknown) =>
  run(() => setCustomerTags(actor, id(customerId), tags)),
);

export const setCustomerBlockedAction = adminAction("customer.block", async (actor, customerId: unknown, blocked: unknown, reason: unknown) =>
  run(() => setCustomerBlocked(actor, id(customerId), blocked === true, reason)),
);

export const revealCustomerPhoneAction = adminAction("customer.view", async (actor, customerId: unknown): Promise<RevealResult> => {
  try {
    return { ok: true, value: await revealCustomerPhone(actor, id(customerId)) };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-customers] reveal", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
});
