import "server-only";
import { and, asc, eq, exists, gt, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { bookingChatReads, bookingMessages, bookings, files, notifications } from "@/lib/db/schema";
import { CHAT_KEEP_MS } from "@/lib/bookings/chat-rules";
import { removeStoredDir } from "@/lib/files/storage";
import { CHAT_TYPES } from "@/lib/notifications/catalog";

/*
 * What takes a chat away for good (P9-T13, 06 §19.5, guides/05 §5.1 and §6).
 *
 *   cleanUpChats       cron chat-cleanup, daily: chats of bookings that ended 180 days ago or more
 *   eraseChatMessages  an erased account's messages, in the account deletion's transaction
 */

const PAGE = 200;
export const CHAT_CLEANUP_BUDGET_MS = 60_000;

type Options = { now?: Date; budgetMs?: number; clock?: () => number };
export type ChatCleanup = { bookings: number; messages: number; photos: number };

/**
 * One booking after the other, for up to `budgetMs`. One that fails is logged and left for the next
 * run while the others go on; the job then ends with its error, so Integrations health shows it.
 */
export async function cleanUpChats({ now = new Date(), budgetMs = CHAT_CLEANUP_BUDGET_MS, clock = Date.now }: Options = {}): Promise<ChatCleanup> {
  const db = requireDb();
  const cutoff = new Date(now.getTime() - CHAT_KEEP_MS);
  const ended = or(and(eq(bookings.status, "completed"), lte(bookings.completedAt, cutoff)), and(eq(bookings.status, "cancelled"), lte(bookings.cancelledAt, cutoff)));
  const chat = db.select({ one: sql`1` }).from(bookingMessages).where(eq(bookingMessages.bookingId, bookings.id));
  const stopAt = clock() + budgetMs;
  const done: ChatCleanup = { bookings: 0, messages: 0, photos: 0 };
  const errors: unknown[] = [];
  let after: string | null = null;
  let more = true;
  while (more) {
    const due: { id: string }[] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(ended, after ? gt(bookings.id, after) : undefined, exists(chat)))
      .orderBy(asc(bookings.id))
      .limit(PAGE);
    more = due.length === PAGE;
    for (const { id } of due) {
      if (clock() >= stopAt) {
        more = false;
        break;
      }
      after = id;
      try {
        const gone = await deleteChat(id);
        done.bookings += 1;
        done.messages += gone.messages;
        done.photos += gone.photos;
      } catch (error) {
        console.error("[chat-cleanup] booking failed", id, error instanceof Error ? error.message : error);
        errors.push(error);
      }
    }
  }
  if (errors.length > 0) throw errors[0];
  return done;
}

async function deleteChat(bookingId: string): Promise<{ messages: number; photos: number }> {
  // The pictures first: if this stops half-way, the rows are still there and the next run comes back.
  await removeStoredDir(`chat-photos/${bookingId}`);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await tx.select({ id: bookings.id }).from(bookings).where(eq(bookings.id, bookingId)).for("update");
      const rows = await tx.select({ photo: bookingMessages.photoFileId }).from(bookingMessages).where(eq(bookingMessages.bookingId, bookingId));
      const photos = rows.flatMap((r) => (r.photo ? [r.photo] : []));
      await tx.delete(bookingMessages).where(eq(bookingMessages.bookingId, bookingId));
      if (photos.length > 0) await tx.delete(files).where(inArray(files.id, photos));
      await tx.delete(bookingChatReads).where(eq(bookingChatReads.bookingId, bookingId));
      await deleteNotices(tx, [bookingId]);
      return { messages: rows.length, photos: photos.length };
    }),
  );
}

/** The chat notifications of these bookings: they quote the messages. */
async function deleteNotices(tx: Tx, bookingIds: string[]): Promise<void> {
  await tx.delete(notifications).where(and(inArray(notifications.bookingId, bookingIds), inArray(notifications.type, [...CHAT_TYPES])));
}

/**
 * Everything the person wrote in any chat goes; the rows stay ("Message deleted") so the other
 * side's chat still makes sense. Why staff hid one goes too, it may describe the person. The photos'
 * `files` rows and the files themselves go with the account's others (lib/services/account-deletion.ts).
 */
export async function eraseChatMessages(tx: Tx, userId: string, now: Date): Promise<void> {
  const theirs = await tx.selectDistinct({ id: bookingMessages.bookingId }).from(bookingMessages).where(eq(bookingMessages.senderId, userId));
  for (let i = 0; i < theirs.length; i += PAGE) {
    await deleteNotices(
      tx,
      theirs.slice(i, i + PAGE).map((b) => b.id),
    );
  }
  await tx
    .update(bookingMessages)
    .set({ body: "", photoFileId: null, photoWidth: null, photoHeight: null, hiddenAt: null, hiddenBy: null, hiddenReason: null, deletedAt: now, changedAt: now })
    .where(and(eq(bookingMessages.senderId, userId), isNull(bookingMessages.deletedAt)));
  await tx.delete(bookingChatReads).where(eq(bookingChatReads.userId, userId));
}
