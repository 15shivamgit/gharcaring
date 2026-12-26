import "server-only";
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, sql } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookingChatReads, bookingMessages, bookings, mechanics, notifications, profiles, type BookingMessage } from "@/lib/db/schema";
import { AppError, isAppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import {
  CHAT_FIRST_PAGE,
  CHAT_PER_BOOKING,
  CHAT_PER_MINUTE,
  chatFrom,
  chatOpen,
  chatPreview,
  customerMayReadChat,
  technicianMayReadChat,
  type ChatBooking,
} from "@/lib/bookings/chat-rules";
import { CHAT_TYPES } from "@/lib/notifications/catalog";
import type { ChatMessage } from "@/lib/chat/thread";
import { firstName } from "@/lib/tracking/public";
import { chatMessageInput, type ChatMessageInput } from "@/lib/validation/chat";
import { queueChatNotice } from "./notify";

/*
 * In-app chat (P9-T11, 06 §19, ADR-042). One chat per booking between its customer and its current
 * technician; the open page polls `readChat` (GET /api/bookings/[id]/chat).
 *
 *   sendChatMessage  the customer or the technician; booking locked; idempotent per client id
 *   readChat         the messages the caller may read (after an id), and marks them read
 *   chatUnread       the caller's unread count, for the badge (marks nothing)
 */

type Clock = { now?: Date };
/** `clientId` only on my own messages: the panel swaps its "Sending…" bubble for the stored one. */
export type ChatMessageView = ChatMessage;
export type ChatRead = { open: boolean; messages: ChatMessageView[]; readUpTo: string | null };

const bookingColumns = {
  customerId: bookings.customerId,
  mechanicId: bookings.mechanicId,
  status: bookings.status,
  completedAt: bookings.completedAt,
  cancelledAt: bookings.cancelledAt,
};

type Party = { role: "customer" } | { role: "technician" };

/** The caller's place in the chat, or null (not theirs to read: the same answer as a missing booking). */
async function readerOf(
  tx: Tx | ReturnType<typeof requireDb>,
  booking: ChatBooking & { customerId: string },
  bookingId: string,
  userId: string,
  now: Date,
): Promise<Party | null> {
  if (booking.customerId === userId) {
    if (booking.mechanicId !== null) return { role: "customer" };
    const [any] = await tx.select({ id: bookingMessages.id }).from(bookingMessages).where(eq(bookingMessages.bookingId, bookingId)).limit(1);
    return customerMayReadChat(booking, any !== undefined) ? { role: "customer" } : null;
  }
  return technicianMayReadChat(booking, userId, now) ? { role: "technician" } : null;
}

/** The millisecond in a uuidv7 (its first 48 bits). */
function idTime(id: string): number {
  return parseInt(id.replace(/-/g, "").slice(0, 12), 16);
}

function view(m: Pick<BookingMessage, "id" | "senderId" | "senderRole" | "body" | "createdAt" | "clientId">, readerId: string): ChatMessageView {
  const from = chatFrom(m, readerId);
  return { id: m.id, from, text: m.body, sentAt: m.createdAt.toISOString(), ...(from === "me" ? { clientId: m.clientId } : {}) };
}

/** Moves the reader's mark on, never back (two tabs may answer out of order). */
async function markRead(tx: Tx | ReturnType<typeof requireDb>, bookingId: string, userId: string, lastReadId: string, now: Date) {
  await tx
    .insert(bookingChatReads)
    .values({ bookingId, userId, lastReadId, updatedAt: now })
    .onDuplicateKeyUpdate({ set: { lastReadId: sql`GREATEST(${bookingChatReads.lastReadId}, VALUES(${sql.identifier("last_read_id")}))`, updatedAt: now } });
}

/**
 * sendChatMessage(actor, bookingId, { text, clientId }) — 06 §19.1. The same client id from the same
 * sender answers the stored message (a double tap or a retried request).
 */
export async function sendChatMessage(actor: Actor, bookingId: string, input: ChatMessageInput | unknown, { now = new Date() }: Clock = {}): Promise<ChatMessageView> {
  const parsed = chatMessageInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message);
  const { text, clientId } = parsed.data;

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [booking] = await tx.select(bookingColumns).from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking) throw new AppError("NOT_FOUND");
      const role = booking.customerId === actor.userId ? "customer" : booking.mechanicId !== null && booking.mechanicId === actor.userId ? "technician" : null;
      if (!role) throw new AppError("NOT_FOUND");

      const [stored] = await tx
        .select()
        .from(bookingMessages)
        .where(and(eq(bookingMessages.senderId, actor.userId), eq(bookingMessages.clientId, clientId)))
        .limit(1);
      if (stored) {
        if (stored.bookingId !== bookingId) throw new AppError("VALIDATION", "client id used");
        return view(stored, actor.userId);
      }

      if (!chatOpen(booking, now)) throw new AppError("CHAT_CLOSED");
      if (role === "customer") {
        const [me] = await tx.select({ isBlocked: profiles.isBlocked }).from(profiles).where(eq(profiles.id, actor.userId)).limit(1);
        if (!me || me.isBlocked) throw new AppError("FORBIDDEN");
      } else {
        const [me] = await tx.select({ status: mechanics.status }).from(mechanics).where(eq(mechanics.id, actor.userId)).limit(1);
        if (!me || me.status === "suspended") throw new AppError("FORBIDDEN");
      }

      const [recent] = await tx
        .select({ n: count() })
        .from(bookingMessages)
        .where(and(eq(bookingMessages.bookingId, bookingId), eq(bookingMessages.senderId, actor.userId), gte(bookingMessages.createdAt, new Date(now.getTime() - 60_000))));
      if ((recent?.n ?? 0) >= CHAT_PER_MINUTE) throw new AppError("RATE_LIMITED");
      const [all] = await tx.select({ n: count() }).from(bookingMessages).where(eq(bookingMessages.bookingId, bookingId));
      if ((all?.n ?? 0) >= CHAT_PER_BOOKING) throw new AppError("LIMIT_REACHED");
      // Ids must grow within a booking (the poll asks for those after the last one it has): two
      // messages in one millisecond would otherwise sort by their random bits.
      const [last] = await tx.select({ id: bookingMessages.id }).from(bookingMessages).where(eq(bookingMessages.bookingId, bookingId)).orderBy(desc(bookingMessages.id)).limit(1);

      const row = {
        id: uuidv7(Math.max(now.getTime(), last ? idTime(last.id) + 1 : 0)),
        bookingId,
        senderId: actor.userId,
        senderRole: role,
        mechanicId: booking.mechanicId,
        clientId,
        body: text,
        createdAt: now,
      } satisfies typeof bookingMessages.$inferInsert;
      await tx.insert(bookingMessages).values(row);
      await markRead(tx, bookingId, actor.userId, row.id, now);

      // The other party's notice: the sender's first name and the start of the text (06 §19.3).
      const [sender] = await tx.select({ fullName: profiles.fullName }).from(profiles).where(eq(profiles.id, actor.userId)).limit(1);
      const name = firstName(sender?.fullName ?? null);
      await queueChatNotice(
        tx,
        {
          userId: role === "customer" ? booking.mechanicId! : booking.customerId,
          type: role === "customer" ? "job_chat_message" : "chat_message",
          bookingId,
          params: { ...(name ? { name } : {}), text: chatPreview(text) },
        },
        now,
      );
      return view(row, actor.userId);
    }),
  );
}

/**
 * readChat(actor, bookingId, after) — the messages after `after` the caller may read (06 §19.1):
 * all for the customer, the technician's own for them. The first call (no `after`) answers the
 * newest 200. Marks what it answers read, and the caller's chat notifications for the booking.
 */
export async function readChat(actor: Actor, bookingId: string, after: string | null, { now = new Date() }: Clock = {}): Promise<ChatRead> {
  const db = requireDb();
  const [booking] = await db.select(bookingColumns).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!booking) throw new AppError("NOT_FOUND");
  const party = await readerOf(db, booking, bookingId, actor.userId, now);
  if (!party) throw new AppError("NOT_FOUND");

  const mine = party.role === "technician" ? eq(bookingMessages.mechanicId, actor.userId) : undefined;
  const columns = {
    id: bookingMessages.id,
    senderId: bookingMessages.senderId,
    senderRole: bookingMessages.senderRole,
    body: bookingMessages.body,
    createdAt: bookingMessages.createdAt,
    clientId: bookingMessages.clientId,
  };
  const rows = after
    ? await db
        .select(columns)
        .from(bookingMessages)
        .where(and(eq(bookingMessages.bookingId, bookingId), gt(bookingMessages.id, after), mine))
        .orderBy(asc(bookingMessages.id))
        .limit(CHAT_FIRST_PAGE)
    : (
        await db
          .select(columns)
          .from(bookingMessages)
          .where(and(eq(bookingMessages.bookingId, bookingId), mine))
          .orderBy(desc(bookingMessages.id))
          .limit(CHAT_FIRST_PAGE)
      ).reverse();

  const [read] = await db
    .select({ lastReadId: bookingChatReads.lastReadId })
    .from(bookingChatReads)
    .where(and(eq(bookingChatReads.bookingId, bookingId), eq(bookingChatReads.userId, actor.userId)))
    .limit(1);
  const newest = rows.at(-1);
  if (newest && (!read || newest.id > read.lastReadId)) await markRead(db, bookingId, actor.userId, newest.id, now);
  if (after === null || rows.length > 0) {
    await db
      .update(notifications)
      .set({ readAt: now })
      .where(and(eq(notifications.userId, actor.userId), eq(notifications.bookingId, bookingId), inArray(notifications.type, [...CHAT_TYPES]), isNull(notifications.readAt)));
  }

  // A technician reader is the booking's current one (readerOf), so the window alone decides.
  return { open: chatOpen(booking, now), messages: rows.map((m) => view(m, actor.userId)), readUpTo: read?.lastReadId ?? null };
}

/** The caller's unread messages in the booking's chat, and whether it is open (the badge's poll). */
export async function chatUnread(actor: Actor, bookingId: string, { now = new Date() }: Clock = {}): Promise<{ open: boolean; unread: number }> {
  const db = requireDb();
  const [booking] = await db.select(bookingColumns).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!booking) throw new AppError("NOT_FOUND");
  const party = await readerOf(db, booking, bookingId, actor.userId, now);
  if (!party) throw new AppError("NOT_FOUND");
  return { open: chatOpen(booking, now), unread: await unreadCount(bookingId, actor.userId, party.role) };
}

/** Messages from the other side after the reader's mark (a technician: only their own chat). */
export async function unreadCount(bookingId: string, userId: string, role: "customer" | "technician"): Promise<number> {
  const db = requireDb();
  const [row] = await db
    .select({ n: count() })
    .from(bookingMessages)
    .leftJoin(bookingChatReads, and(eq(bookingChatReads.bookingId, bookingMessages.bookingId), eq(bookingChatReads.userId, userId)))
    .where(
      and(
        eq(bookingMessages.bookingId, bookingId),
        sql`${bookingMessages.senderId} <> ${userId}`,
        sql`${bookingMessages.id} > COALESCE(${bookingChatReads.lastReadId}, '')`,
        role === "technician" ? eq(bookingMessages.mechanicId, userId) : undefined,
      ),
    );
  return row?.n ?? 0;
}

/** For the booking / job page: the badge's first value, or null when the caller may not read the chat. */
export async function chatBadge(actor: Actor, bookingId: string, clock: Clock = {}): Promise<{ open: boolean; unread: number } | null> {
  try {
    return await chatUnread(actor, bookingId, clock);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") return null;
    throw error;
  }
}
