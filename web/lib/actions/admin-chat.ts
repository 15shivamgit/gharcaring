"use server";

import { adminAction } from "@/lib/auth/admin-action";
import { checkChatReport, hideChatMessage, openBookingChat, showChatMessage } from "@/lib/services/chat-moderation";
import type { StaffChatMessage } from "@/lib/chat/staff";
import { isAppError, type ErrorCode } from "@/lib/errors";

/*
 * A booking's chat for staff (P9-T13, 06 §19.5): read it, hide a message or show it again, close a
 * report. Each answers the chat as it is then. The services check the permission with the booking's
 * city and write the audit rows.
 */

export type StaffChatResult = { ok: true; messages: StaffChatMessage[] } | { ok: false; code: ErrorCode | "generic" };

const str = (value: unknown) => (typeof value === "string" ? value : "");

async function run(work: () => Promise<StaffChatMessage[]>): Promise<StaffChatResult> {
  try {
    return { ok: true, messages: await work() };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin-chat]", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
}

export const openBookingChatAction = adminAction("booking.view", async (actor, bookingId: unknown) => run(() => openBookingChat(actor, str(bookingId))));

export const hideChatMessageAction = adminAction("chat.moderate", async (actor, bookingId: unknown, messageId: unknown, reason: unknown) =>
  run(() => hideChatMessage(actor, str(bookingId), str(messageId), reason)),
);

export const showChatMessageAction = adminAction("chat.moderate", async (actor, bookingId: unknown, messageId: unknown) => run(() => showChatMessage(actor, str(bookingId), str(messageId))));

export const checkChatReportAction = adminAction("chat.moderate", async (actor, bookingId: unknown, messageId: unknown) => run(() => checkChatReport(actor, str(bookingId), str(messageId))));
