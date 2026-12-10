import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { requireDb, type Tx } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { mechanicActions, mechanics } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { endPauseInput, pauseMechanicInput, warnMechanicInput } from "@/lib/validation/mechanic";
import { isPaused, PAUSE_MS } from "@/lib/partners/performance";
import { formatDateTimeIST } from "@/lib/utils/dates";
import { queueNotifications } from "./notify";
import { withdrawMechanicOffers } from "./dispatch";
import { writeAudit } from "./audit";

/*
 * Partner quality actions (AC-T06, 09 §6.3): a warning the partner sees in the app, a pause from
 * dispatch until a time, ending a pause early. `partner.suspend` in the technician's city (suspend
 * and reinstate stay in `setMechanicStatus`, which writes the same history). Every action is a
 * `mechanic_actions` row plus an audit row, in one transaction; the partner gets a notification.
 */

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", r.error.issues[0]?.message ?? "invalid");
  return r.data;
}

/** The technician's row, locked; another city's technician answers like a missing one. */
async function lockApproved(tx: Tx, actor: Actor, mechanicId: string) {
  const [row] = await tx
    .select({ status: mechanics.status, baseCity: mechanics.baseCity, pausedUntil: mechanics.dispatchPausedUntil })
    .from(mechanics)
    .where(eq(mechanics.id, mechanicId))
    .for("update");
  if (!row || !hasPermission(actor, "partner.suspend", row.baseCity)) throw new AppError("NOT_FOUND");
  if (row.status !== "approved") throw new AppError("NOT_ALLOWED", `status ${row.status}`);
  return row;
}

function guard(actor: Actor, mechanicId: unknown): asserts mechanicId is string {
  if (!hasPermission(actor, "partner.suspend")) throw new AppError("FORBIDDEN");
  if (typeof mechanicId !== "string" || !isUuid(mechanicId)) throw new AppError("NOT_FOUND");
}

/** A warning note; the partner sees it on their home screen until they tap "I understand". */
export async function warnMechanic(actor: Actor, mechanicId: unknown, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ id: string }> {
  guard(actor, mechanicId);
  const { reason } = parse(warnMechanicInput, input);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockApproved(tx, actor, mechanicId);
      const id = uuidv7();
      await tx.insert(mechanicActions).values({ id, mechanicId, type: "warning", reason, createdBy: actor.userId, createdAt: now });
      await writeAudit(tx, actor, { action: "mechanic.warn", targetTable: "mechanics", targetId: mechanicId, payload: { reason } });
      await queueNotifications(tx, [{ userId: mechanicId, type: "quality_warning", params: { reason } }], now);
      return { id };
    }),
  );
}

/**
 * No dispatch offers until `now + length` (a new pause replaces the old end). Offers already on
 * their screen are withdrawn after commit and those bookings move on; assigned jobs stay.
 */
export async function pauseMechanic(actor: Actor, mechanicId: unknown, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ until: Date }> {
  guard(actor, mechanicId);
  const { length, reason } = parse(pauseMechanicInput, input);
  const until = new Date(now.getTime() + PAUSE_MS[length]);
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockApproved(tx, actor, mechanicId);
      await tx.update(mechanics).set({ dispatchPausedUntil: until }).where(eq(mechanics.id, mechanicId));
      await tx.insert(mechanicActions).values({ id: uuidv7(), mechanicId, type: "pause", reason, until, createdBy: actor.userId, createdAt: now });
      await writeAudit(tx, actor, { action: "mechanic.pause", targetTable: "mechanics", targetId: mechanicId, payload: { reason, length, until: until.toISOString() } });
      await queueNotifications(
        tx,
        [{ userId: mechanicId, type: "dispatch_paused", params: { until_en: formatDateTimeIST(until, "en"), until_hi: formatDateTimeIST(until, "hi") } }],
        now,
      );
    }),
  );
  try {
    await withdrawMechanicOffers(mechanicId, { type: "admin", id: actor.userId }, { now });
  } catch (error) {
    // The pause holds anyway: an offer they accept now is refused (respondOffer checks the pause).
    console.error("[quality] withdrawing offers after a pause failed", mechanicId, error instanceof Error ? error.message : error);
  }
  return { until };
}

/** Ends a pause before its time. */
export async function endMechanicPause(actor: Actor, mechanicId: unknown, input: unknown = {}, { now = new Date() }: { now?: Date } = {}): Promise<void> {
  guard(actor, mechanicId);
  const { reason } = parse(endPauseInput, input);
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const row = await lockApproved(tx, actor, mechanicId);
      if (!isPaused(row.pausedUntil, now)) throw new AppError("NOT_ALLOWED", "not paused");
      await tx.update(mechanics).set({ dispatchPausedUntil: null }).where(eq(mechanics.id, mechanicId));
      await tx.insert(mechanicActions).values({ id: uuidv7(), mechanicId, type: "unpause", reason: reason ?? null, createdBy: actor.userId, createdAt: now });
      await writeAudit(tx, actor, { action: "mechanic.unpause", targetTable: "mechanics", targetId: mechanicId, payload: { reason: reason ?? null } });
    }),
  );
}

/** The partner's "I understand" on a warning (their own; a second tap changes nothing). */
export async function acknowledgeWarning(actor: Actor, warningId: unknown, { now = new Date() }: { now?: Date } = {}): Promise<boolean> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  if (typeof warningId !== "string" || !isUuid(warningId)) throw new AppError("NOT_FOUND");
  const result = await requireDb()
    .update(mechanicActions)
    .set({ seenAt: now })
    .where(and(eq(mechanicActions.id, warningId), eq(mechanicActions.mechanicId, actor.userId), eq(mechanicActions.type, "warning"), isNull(mechanicActions.seenAt)));
  return result[0].affectedRows > 0;
}
