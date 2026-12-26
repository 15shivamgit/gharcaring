import "server-only";
import { alias } from "drizzle-orm/mysql-core";
import { and, asc, desc, eq, gte, inArray, isNotNull } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { adminAuditLog, bookingMessages, bookings, notifications, profiles, type BookingMessage } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import { istDayStart } from "@/lib/admin/audit";
import { chatPreview } from "@/lib/bookings/chat-rules";
import type { StaffChatMessage } from "@/lib/chat/staff";
import { CHAT_TYPES } from "@/lib/notifications/catalog";
import { todayIST } from "@/lib/utils/dates";
import { chatHideReason } from "@/lib/validation/chat";
import { writeAudit } from "./audit";

/*
 * Staff and a booking's chat (P9-T13, 06 §19.5, ADR-042). They read it, hide a message and close
 * reports; they never write in it.
 *
 *   openBookingChat  `booking.view`: the whole chat
 *   hideChatMessage  `chat.moderate`: the two sides see "Message removed by GharCare"
 *   showChatMessage  `chat.moderate`: puts it back
 *   checkChatReport  `chat.moderate`: closes a report that needs no hiding
 *
 * Each locks the booking first (a send can't slip in between, and changes get growing times) and
 * answers the chat as it is then. Every answer counts as reading it: audited once per person,
 * booking and India day. Audit rows name the message, never its text.
 */

type Clock = { now?: Date };
type Change = (tx: Tx, message: BookingMessage, now: Date) => Promise<void>;

export async function openBookingChat(actor: Actor, bookingId: string, { now = new Date() }: Clock = {}): Promise<StaffChatMessage[]> {
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockForStaff(tx, actor, bookingId, "booking.view");
      return readForStaff(tx, actor, bookingId, now);
    }),
  );
}

/** An open report on it is closed with it: staff have dealt with the message. */
export async function hideChatMessage(actor: Actor, bookingId: string, messageId: string, reason: unknown, clock: Clock = {}): Promise<StaffChatMessage[]> {
  const parsed = chatHideReason.safeParse(reason);
  if (!parsed.success) throw new AppError("VALIDATION", "reason");
  return moderate(actor, bookingId, messageId, clock, async (tx, message, now) => {
    if (message.hiddenAt) return;
    const closes = message.reportedAt && !message.reportCheckedAt;
    await tx
      .update(bookingMessages)
      .set({
        hiddenAt: now,
        hiddenBy: actor.userId,
        hiddenReason: parsed.data,
        changedAt: await nextChange(tx, bookingId, now),
        ...(closes ? { reportCheckedAt: now, reportCheckedBy: actor.userId } : {}),
      })
      .where(eq(bookingMessages.id, message.id));
    await setNoticeText(tx, message, null);
    await audit(tx, actor, "chat.hide", message, { reason: parsed.data });
  });
}

/** The report, if there was one, stays checked. */
export async function showChatMessage(actor: Actor, bookingId: string, messageId: string, clock: Clock = {}): Promise<StaffChatMessage[]> {
  return moderate(actor, bookingId, messageId, clock, async (tx, message, now) => {
    if (!message.hiddenAt) return;
    await tx
      .update(bookingMessages)
      .set({ hiddenAt: null, hiddenBy: null, hiddenReason: null, changedAt: await nextChange(tx, bookingId, now) })
      .where(eq(bookingMessages.id, message.id));
    await setNoticeText(tx, message, chatPreview(message.body));
    await audit(tx, actor, "chat.unhide", message);
  });
}

export async function checkChatReport(actor: Actor, bookingId: string, messageId: string, clock: Clock = {}): Promise<StaffChatMessage[]> {
  return moderate(actor, bookingId, messageId, clock, async (tx, message, now) => {
    if (!message.reportedAt || message.reportCheckedAt) return;
    await tx.update(bookingMessages).set({ reportCheckedAt: now, reportCheckedBy: actor.userId }).where(eq(bookingMessages.id, message.id));
    await audit(tx, actor, "chat.report_check", message, { report: message.reportReason });
  });
}

/** One change to one message (nothing when it was made before), then the chat as staff see it. */
async function moderate(actor: Actor, bookingId: string, messageId: string, { now = new Date() }: Clock, change: Change): Promise<StaffChatMessage[]> {
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockForStaff(tx, actor, bookingId, "chat.moderate");
      const [message] = await tx
        .select()
        .from(bookingMessages)
        .where(and(eq(bookingMessages.id, messageId), eq(bookingMessages.bookingId, bookingId)))
        .for("update");
      // An erased person's message has nothing left to hide or show.
      if (!message || message.deletedAt) throw new AppError("NOT_FOUND");
      await change(tx, message, now);
      return readForStaff(tx, actor, bookingId, now);
    }),
  );
}

async function lockForStaff(tx: Tx, actor: Actor, bookingId: string, permission: Permission): Promise<void> {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
  const [booking] = await tx.select({ city: bookings.city }).from(bookings).where(eq(bookings.id, bookingId)).for("update");
  if (!booking || !hasPermission(actor, permission, booking.city)) throw new AppError("NOT_FOUND"); // another city's: not found (09 §2)
}

/** Now, but after the booking's latest change: an open panel asks for what changed after the last one it saw. */
async function nextChange(tx: Tx, bookingId: string, now: Date): Promise<Date> {
  const [latest] = await tx
    .select({ at: bookingMessages.changedAt })
    .from(bookingMessages)
    .where(and(eq(bookingMessages.bookingId, bookingId), isNotNull(bookingMessages.changedAt)))
    .orderBy(desc(bookingMessages.changedAt))
    .limit(1)
    .for("update");
  return latest?.at ? new Date(Math.max(now.getTime(), latest.at.getTime() + 1)) : now;
}

/**
 * The notification that shows this message to the other side (06 §19.3): null takes its text out
 * and drops a push that hasn't gone; a text puts it back.
 */
async function setNoticeText(tx: Tx, message: BookingMessage, text: string | null): Promise<void> {
  const rows = await tx
    .select({ id: notifications.id, params: notifications.params, pushStatus: notifications.pushStatus })
    .from(notifications)
    .where(and(eq(notifications.bookingId, message.bookingId), inArray(notifications.type, [...CHAT_TYPES])))
    .for("update");
  for (const { id, params, pushStatus } of rows) {
    if (params.messageId !== message.id) continue;
    const { removed: _, ...rest } = params;
    const unsent = pushStatus === "pending" || pushStatus === "failed";
    await tx
      .update(notifications)
      .set({ params: text === null ? { ...rest, text: "", removed: 1 } : { ...rest, text }, ...(text === null && unsent ? { pushStatus: "skipped" as const } : {}) })
      .where(eq(notifications.id, id));
  }
}

function audit(tx: Tx, actor: Actor, action: string, message: BookingMessage, more: Record<string, unknown> = {}): Promise<void> {
  return writeAudit(tx, actor, { action, targetTable: "bookings", targetId: message.bookingId, payload: { messageId: message.id, side: message.senderRole, ...more } });
}

const sender = alias(profiles, "chat_sender");
const hider = alias(profiles, "chat_hider");
const checker = alias(profiles, "chat_checker");

/** Every message (at most 500, 06 §19.1), oldest first; reading it is audited. */
async function readForStaff(tx: Tx, actor: Actor, bookingId: string, now: Date): Promise<StaffChatMessage[]> {
  const [seen] = await tx
    .select({ id: adminAuditLog.id })
    .from(adminAuditLog)
    .where(
      and(
        eq(adminAuditLog.targetTable, "bookings"),
        eq(adminAuditLog.targetId, bookingId),
        eq(adminAuditLog.adminId, actor.userId),
        eq(adminAuditLog.action, "chat.view"),
        gte(adminAuditLog.createdAt, istDayStart(todayIST(now))),
      ),
    )
    .limit(1);
  if (!seen) await writeAudit(tx, actor, { action: "chat.view", targetTable: "bookings", targetId: bookingId });

  const rows = await tx
    .select({ m: bookingMessages, name: sender.fullName, hiddenBy: hider.fullName, checkedBy: checker.fullName })
    .from(bookingMessages)
    .innerJoin(sender, eq(sender.id, bookingMessages.senderId))
    .leftJoin(hider, eq(hider.id, bookingMessages.hiddenBy))
    .leftJoin(checker, eq(checker.id, bookingMessages.reportCheckedBy))
    .where(eq(bookingMessages.bookingId, bookingId))
    .orderBy(asc(bookingMessages.id));
  return rows.map(({ m, name, hiddenBy, checkedBy }) => ({
    id: m.id,
    side: m.senderRole,
    name,
    text: m.body,
    sentAt: m.createdAt.toISOString(),
    ...(m.photoFileId ? { photo: { id: m.photoFileId, width: m.photoWidth ?? 0, height: m.photoHeight ?? 0 } } : {}),
    ...(m.deletedAt ? { deleted: true as const } : {}),
    ...(m.hiddenAt ? { hidden: { at: m.hiddenAt.toISOString(), by: hiddenBy, reason: m.hiddenReason ?? "" } } : {}),
    ...(m.reportedAt && m.reportReason ? { report: { at: m.reportedAt.toISOString(), reason: m.reportReason, checkedAt: m.reportCheckedAt?.toISOString() ?? null, checkedBy } } : {}),
  }));
}
