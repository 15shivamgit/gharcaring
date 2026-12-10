import "server-only";
import { after } from "next/server";
import { and, asc, eq, gte, lt, lte, ne } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { broadcasts } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { audienceKey, BROADCAST_DAILY_LIMIT, istDay, normalAudience, sendTime } from "@/lib/comms/broadcasts";
import { broadcastInput } from "@/lib/validation/comms";
import { audienceUserIds, checkAudienceScope, mayManage } from "@/lib/data/broadcasts";
import type { VapidKeys } from "@/lib/push/vapid";
import { queueNotifications, sendNotificationPushes, type NotificationDraft } from "./notify";
import { writeAudit } from "./audit";

/*
 * Broadcasts (AC-T08, 09 §6.6): one push + in-app message to customers or partners, now or at a
 * time. `comms.broadcast` (scoped staff: their own cities). At most 2 per audience per India day.
 * The cron `/api/cron/broadcasts` sends the due ones; "Send now" sends right after saving.
 */

const INSERT_CHUNK = 500;
export const PUSH_GROUP = 50;
const PUSH_BUDGET_MS = 60_000;
const DUE_PER_RUN = 5;

type SendDeps = { keys?: VapidKeys | null; fetchImpl?: typeof fetch; now?: Date; budgetMs?: number };

/** Saves a broadcast; one due now is sent at once (in a request: after the response). */
export async function createBroadcast(actor: Actor, input: unknown, deps: SendDeps = {}): Promise<{ id: string; scheduledAt: Date }> {
  const now = deps.now ?? new Date();
  const r = broadcastInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  const v = r.data;
  const audience = normalAudience(v);
  checkAudienceScope(actor, audience);
  const scheduledAt = sendTime(v.sendAt, now);
  if (!scheduledAt) throw new AppError("VALIDATION", "sendAt");
  const key = audienceKey(audience);
  const day = istDay(scheduledAt);
  const id = uuidv7();
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // Locks the day's broadcasts to this audience, so two saves can't both pass the limit.
      const same = await tx
        .select({ id: broadcasts.id })
        .from(broadcasts)
        .where(and(eq(broadcasts.audienceKey, key), gte(broadcasts.scheduledAt, day.start), lt(broadcasts.scheduledAt, day.end), ne(broadcasts.status, "cancelled")))
        .for("update");
      if (same.length >= BROADCAST_DAILY_LIMIT) throw new AppError("BROADCAST_LIMIT");
      await tx.insert(broadcasts).values({
        id,
        audience,
        audienceKey: key,
        channel: "push",
        titleEn: v.titleEn,
        titleHi: v.titleHi,
        bodyEn: v.bodyEn,
        bodyHi: v.bodyHi,
        link: v.link || null,
        scheduledAt,
        createdBy: actor.userId,
        createdAt: now,
      });
      await writeAudit(tx, actor, {
        action: "broadcast.create",
        targetTable: "broadcasts",
        targetId: id,
        payload: { audience, scheduledAt: scheduledAt.toISOString(), titleEn: v.titleEn },
      });
    }),
  );
  if (scheduledAt.getTime() <= now.getTime()) await soon(() => sendBroadcast(id, deps).then(() => undefined));
  return { id, scheduledAt };
}

/** In a request: once the response has gone (Next `after`). Elsewhere (cron, tests): now. */
async function soon(work: () => Promise<void>): Promise<void> {
  try {
    after(work);
    return;
  } catch {
    // outside a request scope
  }
  await work();
}

/** A scheduled broadcast can be cancelled until it is sent. */
export async function cancelBroadcast(actor: Actor, id: unknown, { now = new Date() }: { now?: Date } = {}): Promise<void> {
  if (typeof id !== "string") throw new AppError("NOT_FOUND");
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx.select({ status: broadcasts.status, audience: broadcasts.audience }).from(broadcasts).where(eq(broadcasts.id, id)).for("update");
      if (!row || !mayManage(actor, row.audience)) throw new AppError("NOT_FOUND");
      if (row.status !== "scheduled") throw new AppError("NOT_ALLOWED", `status ${row.status}`);
      await tx.update(broadcasts).set({ status: "cancelled", cancelledBy: actor.userId }).where(eq(broadcasts.id, id));
      await writeAudit(tx, actor, { action: "broadcast.cancel", targetTable: "broadcasts", targetId: id, payload: { at: now.toISOString() } });
    }),
  );
}

/**
 * Sends one due broadcast: one transaction locks it, writes the in-app rows and marks it `sent`
 * (a failure rolls back: it stays `scheduled` for the next run). The push goes after commit, in
 * groups of 50 until the budget runs out; `send-pending-push` sends the rest.
 * Answers the recipients, or null when it wasn't due (sent, cancelled, later, or another run has it).
 */
export async function sendBroadcast(id: string, deps: SendDeps = {}): Promise<number | null> {
  const now = deps.now ?? new Date();
  const started = Date.now();
  const ids = await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [b] = await tx
        .select()
        .from(broadcasts)
        .where(and(eq(broadcasts.id, id), eq(broadcasts.status, "scheduled"), lte(broadcasts.scheduledAt, now)))
        .for("update");
      if (!b) return null;
      const type = b.audience.to === "customers" ? "broadcast_customer" : "broadcast_partner";
      const params = { title_en: b.titleEn, title_hi: b.titleHi, body_en: b.bodyEn, body_hi: b.bodyHi, ...(b.link ? { link: b.link } : {}) };
      const users = await audienceUserIds(tx, b.audience);
      const out: string[] = [];
      for (let i = 0; i < users.length; i += INSERT_CHUNK) {
        const drafts: NotificationDraft[] = users.slice(i, i + INSERT_CHUNK).map((userId) => ({ userId, type, params }));
        out.push(...(await queueNotifications(tx, drafts, now, { pushAfterCommit: false })));
      }
      await tx.update(broadcasts).set({ status: "sent", sentAt: now, recipientsCount: users.length }).where(eq(broadcasts.id, id));
      return out;
    }),
  );
  if (ids === null) return null;
  const budget = deps.budgetMs ?? PUSH_BUDGET_MS;
  for (let i = 0; i < ids.length && Date.now() - started < budget; i += PUSH_GROUP) {
    await sendNotificationPushes(ids.slice(i, i + PUSH_GROUP), { keys: deps.keys, fetchImpl: deps.fetchImpl, now });
  }
  return ids.length;
}

/** Cron `broadcasts` (every minute): the due ones, oldest first, up to 5, sharing a 60 s push budget. */
export async function runDueBroadcasts(deps: SendDeps = {}): Promise<{ sent: number; recipients: number }> {
  const now = deps.now ?? new Date();
  const due = await requireDb()
    .select({ id: broadcasts.id })
    .from(broadcasts)
    .where(and(eq(broadcasts.status, "scheduled"), lte(broadcasts.scheduledAt, now)))
    .orderBy(asc(broadcasts.scheduledAt))
    .limit(DUE_PER_RUN);
  const out = { sent: 0, recipients: 0 };
  const started = Date.now();
  for (const { id } of due) {
    const left = (deps.budgetMs ?? PUSH_BUDGET_MS) - (Date.now() - started);
    try {
      const n = await sendBroadcast(id, { ...deps, now, budgetMs: Math.max(0, left) });
      if (n !== null) {
        out.sent += 1;
        out.recipients += n;
      }
    } catch (error) {
      console.error("[broadcast] sending failed, will retry", id, error instanceof Error ? error.message : error);
    }
  }
  return out;
}
