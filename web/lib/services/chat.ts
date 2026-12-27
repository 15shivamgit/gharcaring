import "server-only";
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { bookingChatReads, bookingMessages, bookings, files, mechanics, notifications, profiles, type BookingMessage } from "@/lib/db/schema";
import { AppError, isAppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import {
  CHAT_FIRST_PAGE,
  CHAT_PER_BOOKING,
  CHAT_PER_MINUTE,
  CHAT_PHOTOS_PER_BOOKING,
  chatFrom,
  chatOpen,
  chatPreview,
  customerMayReadChat,
  technicianMayReadChat,
  type ChatBooking,
} from "@/lib/bookings/chat-rules";
import { blockedSides } from "@/lib/data/chat-blocks";
import { CHAT_TYPES } from "@/lib/notifications/catalog";
import type { ChatAnswer, ChatMessage, ChatRemoved } from "@/lib/chat/thread";
import { firstName } from "@/lib/tracking/public";
import { chatMessageInput, chatPhotoInput, chatReportInput, type ChatMessageInput, type ChatPhotoInput, type ChatReportInput } from "@/lib/validation/chat";
import { CHAT_PHOTO_MAX_BYTES, CHAT_PHOTO_MIMES, CHAT_PHOTO_SIDE_PX } from "@/lib/files/limits";
import { detectImageMime, EXTENSION, type ImageMime } from "@/lib/files/sniff";
import { imageDimensions } from "@/lib/files/dimensions";
import { removeStoredFile, saveFile } from "@/lib/files/storage";
import { queueChatNotice } from "./notify";

/*
 * In-app chat (P9-T11, 06 §19, ADR-042). One chat per booking between its customer and its current
 * technician; the open page polls `readChat` (GET /api/bookings/[id]/chat).
 *
 *   sendChatMessage    the customer or the technician; booking locked; idempotent per client id
 *   sendChatPhoto      the same with one photo (P9-T12, 06 §19.4), its words optional
 *   readChat           the messages the caller may read (after an id, and those changed since), and marks them read
 *   chatUnread         the caller's unread count, for the badge (marks nothing)
 *   reportChatMessage  the caller tells staff about a message of the other side (P9-T13, 06 §19.5)
 *
 * What staff do with a chat is in ./chat-moderation, what deletes it in ./chat-cleanup, and one side
 * stopping it (P9-T14, 06 §19.6) in ./chat-block.
 */

type Clock = { now?: Date };
/** `clientId` only on my own messages: the panel swaps its "Sending…" bubble for the stored one. */
export type ChatMessageView = ChatMessage;
export type ChatRead = ChatAnswer;

export const chatBookingColumns = {
  customerId: bookings.customerId,
  mechanicId: bookings.mechanicId,
  status: bookings.status,
  completedAt: bookings.completedAt,
  cancelledAt: bookings.cancelledAt,
};

type Reader = "customer" | "technician";
type Conn = Tx | ReturnType<typeof requireDb>;
type Booking = ChatBooking & { customerId: string };

/** A technician reads only the messages sent while they were the booking's; the customer reads all (06 §19.1). */
const readableBy = (reader: Reader, userId: string) => (reader === "technician" ? eq(bookingMessages.mechanicId, userId) : undefined);

async function hasMessages(tx: Conn, bookingId: string, reader: Reader, userId: string): Promise<boolean> {
  const [any] = await tx
    .select({ id: bookingMessages.id })
    .from(bookingMessages)
    .where(and(eq(bookingMessages.bookingId, bookingId), readableBy(reader, userId)))
    .limit(1);
  return any !== undefined;
}

/** The caller's place in the chat, or null (not theirs to read: the same answer as a missing booking). */
export async function readerOf(tx: Conn, booking: Booking, bookingId: string, userId: string, now: Date): Promise<Reader | null> {
  if (booking.customerId === userId) {
    return customerMayReadChat(booking, booking.mechanicId === null && (await hasMessages(tx, bookingId, "customer", userId))) ? "customer" : null;
  }
  return technicianMayReadChat(booking, userId, now) ? "technician" : null;
}

/**
 * The caller's place in the booking's chat and its state, or NOT_FOUND. `inTime`: the window alone
 * (06 §19.1; a technician reader is the booking's current one). `open`: messages can be sent, so
 * neither has blocked the other (P9-T14, 06 §19.6). That the other side blocked is never said.
 */
async function chatFor(actor: Actor, bookingId: string, now: Date) {
  const db = requireDb();
  const [booking] = await db.select(chatBookingColumns).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!booking) throw new AppError("NOT_FOUND");
  const reader = await readerOf(db, booking, bookingId, actor.userId, now);
  if (!reader) throw new AppError("NOT_FOUND");
  const inTime = chatOpen(booking, now);
  const blocked = await blockedSides(db, booking);
  return { reader, inTime, open: inTime && blocked.size === 0, blockedByMe: blocked.has(reader) };
}

/** Messages can be sent now: in time, and neither side blocked the other. */
async function canSend(tx: Conn, booking: Booking, now: Date): Promise<boolean> {
  return chatOpen(booking, now) && (await blockedSides(tx, booking)).size === 0;
}

/** The millisecond in a uuidv7 (its first 48 bits). */
function idTime(id: string): number {
  return parseInt(id.replace(/-/g, "").slice(0, 12), 16);
}

type ViewRow = Pick<BookingMessage, "id" | "senderId" | "senderRole" | "body" | "createdAt" | "clientId" | "photoFileId" | "photoWidth" | "photoHeight"> &
  Partial<Pick<BookingMessage, "hiddenAt" | "deletedAt" | "reportedAt">>;

/** A message as one side sees it: no text or photo once staff hid it or its sender was erased (06 §19.5). */
function view(m: ViewRow, readerId: string): ChatMessageView {
  const from = chatFrom(m, readerId);
  const removed: ChatRemoved | null = m.deletedAt ? "deleted" : m.hiddenAt ? "hidden" : null;
  return {
    id: m.id,
    from,
    text: removed ? "" : m.body,
    sentAt: m.createdAt.toISOString(),
    ...(from === "me" ? { clientId: m.clientId } : {}),
    ...(removed ? { removed } : {}),
    ...(m.photoFileId && !removed ? { photo: { id: m.photoFileId, width: m.photoWidth ?? 0, height: m.photoHeight ?? 0 } } : {}),
    // Only the other side can report a message, so its report is the reader's own.
    ...(from !== "me" && m.reportedAt ? { reported: true as const } : {}),
  };
}

/** Moves the reader's mark on, never back (two tabs may answer out of order). */
async function markRead(tx: Conn, bookingId: string, userId: string, lastReadId: string, now: Date) {
  await tx
    .insert(bookingChatReads)
    .values({ bookingId, userId, lastReadId, updatedAt: now })
    .onDuplicateKeyUpdate({ set: { lastReadId: sql`GREATEST(${bookingChatReads.lastReadId}, VALUES(${sql.identifier("last_read_id")}))`, updatedAt: now } });
}

/** The sender's side, or null: not the booking's customer or current technician. */
function senderRole(booking: { customerId: string; mechanicId: string | null }, userId: string): "customer" | "technician" | null {
  if (booking.customerId === userId) return "customer";
  return booking.mechanicId !== null && booking.mechanicId === userId ? "technician" : null;
}

/** A photo already checked and written to disk, for its `files` row and the message (P9-T12). */
type StoredPhoto = { fileId: string; path: string; mime: ImageMime; sizeBytes: number; width: number; height: number };

/** The sender's message stored earlier under this client id (a retry), refusing one from another booking. */
async function earlier(tx: Conn, actor: Actor, bookingId: string, clientId: string): Promise<ChatMessageView | null> {
  const [stored] = await tx
    .select()
    .from(bookingMessages)
    .where(and(eq(bookingMessages.senderId, actor.userId), eq(bookingMessages.clientId, clientId)))
    .limit(1);
  if (!stored) return null;
  if (stored.bookingId !== bookingId) throw new AppError("VALIDATION", "client id used");
  return view(stored, actor.userId);
}

/**
 * The message in one transaction (06 §19.1): the booking locked, every check, the row (and a photo's
 * `files` row) and the other party's notice. The sender's read mark stays where it is: a message of
 * the other side may have come just before this one, unseen. `reused`: the client id was stored
 * before, and that message is the answer.
 */
async function storeMessage(
  actor: Actor,
  bookingId: string,
  { text, clientId, photo }: { text: string; clientId: string; photo: StoredPhoto | null },
  now: Date,
): Promise<{ message: ChatMessageView; reused: boolean }> {
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [booking] = await tx.select(chatBookingColumns).from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking) throw new AppError("NOT_FOUND");
      const role = senderRole(booking, actor.userId);
      if (!role) throw new AppError("NOT_FOUND");

      const stored = await earlier(tx, actor, bookingId, clientId);
      if (stored) return { message: stored, reused: true };

      if (!(await canSend(tx, booking, now))) throw new AppError("CHAT_CLOSED");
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
      if (photo) {
        const [photos] = await tx
          .select({ n: count() })
          .from(bookingMessages)
          .where(and(eq(bookingMessages.bookingId, bookingId), isNotNull(bookingMessages.photoFileId)));
        if ((photos?.n ?? 0) >= CHAT_PHOTOS_PER_BOOKING) throw new AppError("LIMIT_REACHED", "photos");
      }
      // Ids must grow within a booking (the poll asks for those after the last one it has): two
      // messages in one millisecond would otherwise sort by their random bits.
      const [last] = await tx.select({ id: bookingMessages.id }).from(bookingMessages).where(eq(bookingMessages.bookingId, bookingId)).orderBy(desc(bookingMessages.id)).limit(1);

      if (photo) {
        await tx.insert(files).values({ id: photo.fileId, ownerId: actor.userId, kind: "chat_photo", path: photo.path, mime: photo.mime, sizeBytes: photo.sizeBytes });
      }
      const row = {
        id: uuidv7(Math.max(now.getTime(), last ? idTime(last.id) + 1 : 0)),
        bookingId,
        senderId: actor.userId,
        senderRole: role,
        mechanicId: booking.mechanicId,
        clientId,
        body: text,
        photoFileId: photo?.fileId ?? null,
        photoWidth: photo?.width ?? null,
        photoHeight: photo?.height ?? null,
        createdAt: now,
      } satisfies typeof bookingMessages.$inferInsert;
      await tx.insert(bookingMessages).values(row);

      // The other party's notice: the sender's first name and the start of the text (06 §19.3); a
      // photo without words gets "📷 Photo" from the catalog. With the message's id, so hiding the
      // message takes its text out of the notice too (06 §19.5).
      const [sender] = await tx.select({ fullName: profiles.fullName }).from(profiles).where(eq(profiles.id, actor.userId)).limit(1);
      const name = firstName(sender?.fullName ?? null);
      await queueChatNotice(
        tx,
        {
          userId: role === "customer" ? booking.mechanicId! : booking.customerId,
          type: role === "customer" ? "job_chat_message" : "chat_message",
          bookingId,
          params: { ...(name ? { name } : {}), text: chatPreview(text), messageId: row.id },
        },
        now,
      );
      return { message: view(row, actor.userId), reused: false };
    }),
  );
}

/**
 * sendChatMessage(actor, bookingId, { text, clientId }) — 06 §19.1. The same client id from the same
 * sender answers the stored message (a double tap or a retried request).
 */
export async function sendChatMessage(actor: Actor, bookingId: string, input: ChatMessageInput | unknown, { now = new Date() }: Clock = {}): Promise<ChatMessageView> {
  const parsed = chatMessageInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message);
  return (await storeMessage(actor, bookingId, { ...parsed.data, photo: null }, now)).message;
}

/**
 * sendChatPhoto(actor, bookingId, { text, clientId }, bytes) — 06 §19.4: one photo (compressed in the
 * browser), its words optional. The bytes are checked again; the booking, the party, the client id
 * and that the chat is open before anything is written to disk; then the file, then one transaction. The file is
 * removed again when the transaction fails or the client id was already stored.
 */
export async function sendChatPhoto(actor: Actor, bookingId: string, input: ChatPhotoInput | unknown, bytes: Uint8Array, { now = new Date() }: Clock = {}): Promise<ChatMessageView> {
  const parsed = chatPhotoInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message);
  if (bytes.byteLength === 0) throw new AppError("VALIDATION", "photo");
  if (bytes.byteLength > CHAT_PHOTO_MAX_BYTES) throw new AppError("FILE_TOO_LARGE");
  const mime = detectImageMime(bytes);
  if (!mime || !CHAT_PHOTO_MIMES.includes(mime)) throw new AppError("FILE_TYPE_NOT_ALLOWED");
  // The browser sends ≤ 1600 px; a bigger header would make the other side's phone decode a huge picture.
  const size = imageDimensions(bytes);
  if (!size || size.width > CHAT_PHOTO_SIDE_PX || size.height > CHAT_PHOTO_SIDE_PX) throw new AppError("FILE_TYPE_NOT_ALLOWED");

  const db = requireDb();
  const [booking] = await db.select({ id: bookings.id, ...chatBookingColumns }).from(bookings).where(eq(bookings.id, bookingId)).limit(1);
  if (!booking || !senderRole(booking, actor.userId)) throw new AppError("NOT_FOUND");
  const stored = await earlier(db, actor, booking.id, parsed.data.clientId);
  if (stored) return stored;
  if (!(await canSend(db, booking, now))) throw new AppError("CHAT_CLOSED");

  const fileId = uuidv7();
  // Built only from server values (the booking's stored id), never from the upload.
  const photo: StoredPhoto = { fileId, path: `chat-photos/${booking.id}/${fileId}.${EXTENSION[mime]}`, mime, sizeBytes: bytes.byteLength, ...size };
  await saveFile(photo.path, bytes);
  try {
    const { message, reused } = await storeMessage(actor, booking.id, { ...parsed.data, photo }, now);
    if (reused) await removeStoredFile(photo.path).catch(() => {});
    return message;
  } catch (error) {
    await removeStoredFile(photo.path).catch(() => {});
    throw error;
  }
}

/**
 * readChat(actor, bookingId, after, { since }) — the messages after `after` the caller may read
 * (06 §19.1): all for the customer, the technician's own for them. The first call (no `after`)
 * answers the newest 200. With `since` (the `rev` of the answer before) also the messages hidden,
 * shown again or deleted after it, whatever their id. Marks the new ones read, and the caller's chat
 * notifications for the booking.
 */
export async function readChat(actor: Actor, bookingId: string, after: string | null, { now = new Date(), since = null }: Clock & { since?: number | null } = {}): Promise<ChatRead> {
  const { reader, open, blockedByMe } = await chatFor(actor, bookingId, now);
  const db = requireDb();
  const theirs = and(eq(bookingMessages.bookingId, bookingId), readableBy(reader, actor.userId));

  // The chat's latest change, read before the messages: one made meanwhile comes with the next poll.
  const [latest] = await db
    .select({ at: bookingMessages.changedAt })
    .from(bookingMessages)
    .where(and(eq(bookingMessages.bookingId, bookingId), isNotNull(bookingMessages.changedAt)))
    .orderBy(desc(bookingMessages.changedAt))
    .limit(1);
  const rev = latest?.at?.getTime() ?? 0;

  const columns = {
    id: bookingMessages.id,
    senderId: bookingMessages.senderId,
    senderRole: bookingMessages.senderRole,
    body: bookingMessages.body,
    createdAt: bookingMessages.createdAt,
    clientId: bookingMessages.clientId,
    photoFileId: bookingMessages.photoFileId,
    photoWidth: bookingMessages.photoWidth,
    photoHeight: bookingMessages.photoHeight,
    hiddenAt: bookingMessages.hiddenAt,
    deletedAt: bookingMessages.deletedAt,
    reportedAt: bookingMessages.reportedAt,
  };
  const rows = after
    ? await db
        .select(columns)
        .from(bookingMessages)
        .where(and(theirs, gt(bookingMessages.id, after)))
        .orderBy(asc(bookingMessages.id))
        .limit(CHAT_FIRST_PAGE)
    : (await db.select(columns).from(bookingMessages).where(theirs).orderBy(desc(bookingMessages.id)).limit(CHAT_FIRST_PAGE)).reverse();
  const changed = since !== null && rev > since ? await db.select(columns).from(bookingMessages).where(and(theirs, gt(bookingMessages.changedAt, new Date(since)))) : [];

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

  // Each message once, in order; the changed ones were read last, so theirs is the newer copy.
  const answer = [...new Map([...rows, ...changed].map((m) => [m.id, m])).values()].sort((a, b) => (a.id < b.id ? -1 : 1));
  return { open, rev, messages: answer.map((m) => view(m, actor.userId)), readUpTo: read?.lastReadId ?? null, ...(blockedByMe ? { blockedByMe } : {}) };
}

/** The caller's unread messages in the booking's chat, and whether it is open (the badge's poll). */
export async function chatUnread(actor: Actor, bookingId: string, { now = new Date() }: Clock = {}): Promise<{ open: boolean; unread: number }> {
  const { reader, open } = await chatFor(actor, bookingId, now);
  return { open, unread: await unreadCount(bookingId, actor.userId, reader) };
}

/** Messages from the other side after the reader's mark (a technician: only their own chat); removed ones don't count. */
async function unreadCount(bookingId: string, userId: string, reader: Reader): Promise<number> {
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
        isNull(bookingMessages.hiddenAt),
        isNull(bookingMessages.deletedAt),
        readableBy(reader, userId),
      ),
    );
  return row?.n ?? 0;
}

/**
 * For the booking / job page: the badge's first value, or null for no Chat button — the caller may
 * not read the chat, or it is closed with nothing to read (never used, or cleaned up; 06 §19.2). While
 * the caller's own block is what keeps it closed the button stays: it is undone there (06 §19.6).
 */
export async function chatBadge(actor: Actor, bookingId: string, { now = new Date() }: Clock = {}): Promise<{ open: boolean; unread: number } | null> {
  try {
    const { reader, open, inTime, blockedByMe } = await chatFor(actor, bookingId, now);
    if (!open && !(inTime && blockedByMe) && !(await hasMessages(requireDb(), bookingId, reader, actor.userId))) return null;
    return { open, unread: await unreadCount(bookingId, actor.userId, reader) };
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") return null;
    throw error;
  }
}

/**
 * reportChatMessage(actor, bookingId, { messageId, reason }) — 06 §19.5: whoever may read a message
 * of the other side can report it to staff, also once the chat is closed. Their own message, a
 * removed one or one they can't read is NOT_FOUND. A second report changes nothing.
 */
export async function reportChatMessage(actor: Actor, bookingId: string, input: ChatReportInput | unknown, { now = new Date() }: Clock = {}): Promise<void> {
  const parsed = chatReportInput.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.issues[0]?.message);
  const { messageId, reason } = parsed.data;
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // Locked, so staff can't hide it meanwhile.
      const [booking] = await tx.select(chatBookingColumns).from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking) throw new AppError("NOT_FOUND");
      const reader = await readerOf(tx, booking, bookingId, actor.userId, now);
      if (!reader) throw new AppError("NOT_FOUND");
      const [message] = await tx
        .select({ senderId: bookingMessages.senderId, hiddenAt: bookingMessages.hiddenAt, deletedAt: bookingMessages.deletedAt, reportedAt: bookingMessages.reportedAt })
        .from(bookingMessages)
        .where(and(eq(bookingMessages.id, messageId), eq(bookingMessages.bookingId, bookingId), readableBy(reader, actor.userId)))
        .limit(1);
      if (!message || message.senderId === actor.userId || message.hiddenAt || message.deletedAt) throw new AppError("NOT_FOUND");
      if (message.reportedAt) return;
      await tx.update(bookingMessages).set({ reportedAt: now, reportReason: reason }).where(eq(bookingMessages.id, messageId));
    }),
  );
}
