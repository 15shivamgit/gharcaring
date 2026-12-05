import "server-only";
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { notifications, profiles, pushSubscriptions, type Notification } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { pushSubscriptionInput } from "@/lib/validation/push";

/*
 * Notifications and push subscriptions (03-data-model §3 / §3a): each signed-in user reads and
 * marks their own notifications, and saves or removes their own push subscriptions. Nobody writes
 * notifications here: the server services insert them in the transaction that writes the booking
 * event (P6-T03), and the push sender updates their outbox columns.
 */

/** The notification centre shows the newest this many (P6-T04). */
export const NOTIFICATIONS_LIMIT = 50;
/** Most marked read in one call (a page of the centre, with room). */
export const MARK_READ_MAX = 100;
/** Per user; saving one more drops the least recently saved (bounds the sends per notification). */
export const MAX_PUSH_SUBSCRIPTIONS = 10;

export type NotificationItem = Pick<
  Notification,
  "id" | "type" | "titleKey" | "bodyKey" | "params" | "bookingId" | "readAt" | "createdAt"
>;

/** Own notifications, newest first. */
export async function listOwnNotifications(
  actor: Actor,
  { limit = NOTIFICATIONS_LIMIT }: { limit?: number } = {},
): Promise<NotificationItem[]> {
  return requireDb()
    .select({
      id: notifications.id,
      type: notifications.type,
      titleKey: notifications.titleKey,
      bodyKey: notifications.bodyKey,
      params: notifications.params,
      bookingId: notifications.bookingId,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(eq(notifications.userId, actor.userId))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(Math.min(Math.max(1, Math.trunc(limit)), NOTIFICATIONS_LIMIT));
}

/** The bottom-nav badge (P6-T04). */
export async function countOwnUnread(actor: Actor): Promise<number> {
  const [row] = await requireDb()
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, actor.userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

const markReadIds = z.array(z.string().length(36)).max(MARK_READ_MAX);

/**
 * Marks own unread notifications read: the given ones (others' ids are skipped), or all of them
 * ("Mark all read"). Returns how many changed; already read ones keep their first `read_at`.
 */
export async function markOwnNotificationsRead(actor: Actor, ids?: unknown): Promise<number> {
  let only: string[] | undefined;
  if (ids !== undefined) {
    const parsed = markReadIds.safeParse(ids);
    if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
    if (parsed.data.length === 0) return 0;
    only = parsed.data;
  }
  const [result] = await requireDb()
    .update(notifications)
    .set({ readAt: sql`CURRENT_TIMESTAMP(3)` })
    .where(
      and(
        eq(notifications.userId, actor.userId),
        isNull(notifications.readAt),
        only ? inArray(notifications.id, only) : undefined,
      ),
    );
  return result.affectedRows;
}

/** Trimmed to the column; empty → null. Cut by characters, so an emoji isn't split. */
function cleanUserAgent(userAgent: string | null | undefined): string | null {
  const ua = Array.from(userAgent?.trim() ?? "")
    .slice(0, 255)
    .join("");
  return ua === "" ? null : ua;
}

/**
 * Saves the browser's push subscription for the caller (P6-T02). The same endpoint saved again —
 * by the same user (fresh keys) or by someone who signed in on that phone since — updates the one
 * row. Locks the owner's profile row so parallel saves can't pass the per-user cap.
 */
export async function saveOwnPushSubscription(
  actor: Actor,
  input: unknown,
  { userAgent }: { userAgent?: string | null } = {},
): Promise<void> {
  const parsed = pushSubscriptionInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const { endpoint, keys, app } = parsed.data;
  const row = { userId: actor.userId, p256dh: keys.p256dh, auth: keys.auth, userAgent: cleanUserAgent(userAgent), app };

  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [owner] = await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, actor.userId)).for("update");
      if (!owner) throw new AppError("NOT_FOUND");
      await tx
        .insert(pushSubscriptions)
        .values({ id: uuidv7(), endpoint, ...row })
        .onDuplicateKeyUpdate({ set: { ...row, updatedAt: sql`CURRENT_TIMESTAMP(3)` } });
      const extra = await tx
        .select({ id: pushSubscriptions.id })
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, actor.userId))
        .orderBy(desc(pushSubscriptions.updatedAt), desc(pushSubscriptions.id))
        .limit(MAX_PUSH_SUBSCRIPTIONS * 2)
        .offset(MAX_PUSH_SUBSCRIPTIONS);
      if (extra.length > 0) {
        await tx.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, extra.map((r) => r.id)));
      }
    }),
  );
}

const endpointInput = z.string().min(1).max(1024);

/**
 * Removes the caller's subscription for this endpoint (notifications turned off, P6-T02).
 * Someone else's endpoint is left alone. Returns whether a row went.
 */
export async function deleteOwnPushSubscription(actor: Actor, endpoint: unknown): Promise<boolean> {
  const parsed = endpointInput.safeParse(endpoint);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  const [result] = await requireDb()
    .delete(pushSubscriptions)
    .where(and(eq(pushSubscriptions.userId, actor.userId), eq(pushSubscriptions.endpoint, parsed.data)));
  return result.affectedRows > 0;
}
