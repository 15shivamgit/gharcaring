import "server-only";
import { eq } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { uuidv7 } from "@/lib/db/ids";
import { privacyRequests, profiles } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { privacyDueAt } from "@/lib/admin/privacy";
import { privacyOptionalNote, privacyRequestInput, privacyResolutionInput } from "@/lib/validation/privacy";
import { softDeleteAccount } from "./account-deletion";
import { writeAudit } from "./audit";

/*
 * DPDP privacy requests (AC-T16, 09 §6.8), `privacy.requests` (super admin). Each change and its
 * audit row commit together; a request that is done or rejected can't change again.
 *   createPrivacyRequest   log a request that came by phone, WhatsApp, email, in person or letter
 *   completePrivacyRequest mark an export or a correction done (a correction needs the note)
 *   rejectPrivacyRequest   any type, with the reason
 *   deleteForPrivacyRequest the account's soft delete (as in the app) + the request done, together
 */

function parse<T>(result: { success: true; data: T } | { success: false; error: { message: string } }): T {
  if (!result.success) throw new AppError("VALIDATION", result.error.message);
  return result.data;
}

function allow(actor: Actor) {
  if (!hasPermission(actor, "privacy.requests")) throw new AppError("FORBIDDEN");
}

export async function createPrivacyRequest(actor: Actor, userId: string, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<string> {
  allow(actor);
  const data = parse(privacyRequestInput.safeParse(input));
  const id = uuidv7();
  await requireDb().transaction(async (tx) => {
    const [person] = await tx.select({ role: profiles.role }).from(profiles).where(eq(profiles.id, userId));
    if (!person || person.role === "admin") throw new AppError("NOT_FOUND");
    await tx.insert(privacyRequests).values({ id, userId, ...data, dueAt: privacyDueAt(now), createdBy: actor.userId, createdAt: now, updatedAt: now });
    await writeAudit(tx, actor, { action: "privacy.request_create", targetTable: "privacy_requests", targetId: id, payload: { userId, type: data.type, channel: data.channel } });
  });
  return id;
}

/** The open request, locked; anything else → NOT_FOUND / REQUEST_CLOSED. */
async function openRequest(tx: Tx, id: string) {
  const [row] = await tx.select().from(privacyRequests).where(eq(privacyRequests.id, id)).for("update");
  if (!row) throw new AppError("NOT_FOUND");
  if (row.status !== "open") throw new AppError("REQUEST_CLOSED");
  return row;
}

async function close(tx: Tx, actor: Actor, id: string, status: "done" | "rejected", resolution: string, now: Date) {
  await tx.update(privacyRequests).set({ status, resolution, handledBy: actor.userId, completedAt: now, updatedAt: now }).where(eq(privacyRequests.id, id));
}

export async function completePrivacyRequest(actor: Actor, id: string, note: unknown, { now = new Date() }: { now?: Date } = {}): Promise<void> {
  allow(actor);
  await requireDb().transaction(async (tx) => {
    const row = await openRequest(tx, id);
    // A deletion is completed by deleting the account (deleteForPrivacyRequest), never by a note.
    if (row.type === "delete") throw new AppError("NOT_ALLOWED");
    const text = parse((row.type === "correct" ? privacyResolutionInput : privacyOptionalNote).safeParse(note));
    await close(tx, actor, id, "done", text, now);
    await writeAudit(tx, actor, { action: "privacy.request_done", targetTable: "privacy_requests", targetId: id, payload: { type: row.type } });
  });
}

export async function rejectPrivacyRequest(actor: Actor, id: string, reason: unknown, { now = new Date() }: { now?: Date } = {}): Promise<void> {
  allow(actor);
  const text = parse(privacyResolutionInput.safeParse(reason));
  await requireDb().transaction(async (tx) => {
    const row = await openRequest(tx, id);
    await close(tx, actor, id, "rejected", text, now);
    await writeAudit(tx, actor, { action: "privacy.request_reject", targetTable: "privacy_requests", targetId: id, payload: { type: row.type } });
  });
}

/**
 * Staff delete the account of a deletion request: the app's soft delete (blocked by an unfinished
 * booking or an open partner balance), and the request done, in one transaction.
 */
export async function deleteForPrivacyRequest(actor: Actor, id: string, note: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ eraseOn: Date }> {
  allow(actor);
  const extra = parse(privacyOptionalNote.safeParse(note));
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const row = await openRequest(tx, id);
      if (row.type !== "delete") throw new AppError("NOT_ALLOWED");
      const [person] = await tx.select({ role: profiles.role }).from(profiles).where(eq(profiles.id, row.userId));
      if (person?.role !== "customer" && person?.role !== "mechanic") throw new AppError("NOT_ALLOWED");
      const { eraseOn } = await softDeleteAccount(tx, row.userId, person.role, now);
      // The page shows "Account deleted · erased on …" from the profile; the note is the staff's own.
      await close(tx, actor, id, "done", extra, now);
      await writeAudit(tx, actor, { action: "privacy.account_delete", targetTable: "profiles", targetId: row.userId, payload: { requestId: id, eraseOn: eraseOn.toISOString() } });
      return { eraseOn };
    }),
  );
}
