import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { customerNotes, profiles } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { requireCustomerInScope } from "@/lib/data/admin-customers";
import { blockReasonInput, customerNoteInput, customerTagsInput, tagsOf } from "@/lib/validation/customer";
import { writeAudit } from "./audit";

/*
 * Customers CRM-lite changes (AC-T05, 09 §6.2). Each checks the permission and the staff member's
 * cities (requireCustomerInScope), then writes the change and its audit row in one transaction.
 *   addCustomerNote     customer.note   internal note (never edited or deleted)
 *   setCustomerTags     customer.note   replace the tag list
 *   setCustomerBlocked  customer.block  block (createBooking / adminCreateBooking refuse) or unblock
 */

function parse<T>(result: { success: true; data: T } | { success: false; error: { message: string } }): T {
  if (!result.success) throw new AppError("VALIDATION", result.error.message);
  return result.data;
}

export async function addCustomerNote(actor: Actor, customerId: string, body: unknown): Promise<void> {
  await requireCustomerInScope(actor, customerId, "customer.note");
  const text = parse(customerNoteInput.safeParse(body));
  await requireDb().transaction(async (tx) => {
    await tx.insert(customerNotes).values({ id: uuidv7(), customerId, authorId: actor.userId, body: text });
    await writeAudit(tx, actor, { action: "customer.note", targetTable: "profiles", targetId: customerId, payload: { length: text.length } });
  });
}

export async function setCustomerTags(actor: Actor, customerId: string, tags: unknown): Promise<string[]> {
  await requireCustomerInScope(actor, customerId, "customer.note");
  const next = parse(customerTagsInput.safeParse(tags));
  await requireDb().transaction(async (tx) => {
    const [row] = await tx.select({ tags: profiles.tags }).from(profiles).where(eq(profiles.id, customerId)).for("update");
    const before = tagsOf(row?.tags);
    await tx.update(profiles).set({ tags: next.length ? next : null }).where(eq(profiles.id, customerId));
    await writeAudit(tx, actor, { action: "customer.tags", targetTable: "profiles", targetId: customerId, payload: { before, after: next } });
  });
  return next;
}

/** Block or unblock; a reason is required both ways. Same state again changes nothing. */
export async function setCustomerBlocked(actor: Actor, customerId: string, blocked: boolean, reason: unknown): Promise<void> {
  await requireCustomerInScope(actor, customerId, "customer.block");
  const why = parse(blockReasonInput.safeParse(reason));
  await requireDb().transaction(async (tx) => {
    const [row] = await tx.select({ isBlocked: profiles.isBlocked }).from(profiles).where(eq(profiles.id, customerId)).for("update");
    if (row?.isBlocked === blocked) return;
    await tx
      .update(profiles)
      .set(blocked ? { isBlocked: true, blockedReason: why, blockedBy: actor.userId, blockedAt: new Date() } : { isBlocked: false, blockedReason: null, blockedBy: null, blockedAt: null })
      .where(eq(profiles.id, customerId));
    await writeAudit(tx, actor, { action: blocked ? "customer.block" : "customer.unblock", targetTable: "profiles", targetId: customerId, payload: { reason: why } });
  });
}
