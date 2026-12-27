"use server";

import { refresh } from "next/cache";
import { getActiveSession } from "@/lib/auth/session";
import { reportChatMessage, sendChatMessage, sendChatPhoto } from "@/lib/services/chat";
import { removeOwnChatBlock, setChatBlock } from "@/lib/services/chat-block";
import type { ChatBlockState, ChatMessage } from "@/lib/chat/thread";
import { AppError, isAppError, type ErrorCode } from "@/lib/errors";

/** `photos`: the refusal was the booking's photo cap (06 §19.4), not the 500-message one. */
export type ChatActionResult = { ok: true; message: ChatMessage } | { ok: false; code: ErrorCode; photos?: true };
export type ChatReportResult = { ok: true } | { ok: false; code: ErrorCode };
export type ChatBlockResult = ({ ok: true } & ChatBlockState) | { ok: false; code: ErrorCode };

function failed(error: unknown): { ok: false; code: ErrorCode; photos?: true } {
  if (isAppError(error)) return { ok: false, code: error.code, ...(error.code === "LIMIT_REACHED" && error.message === "photos" ? { photos: true as const } : {}) };
  console.error("[chat] action failed", error);
  return { ok: false, code: "VALIDATION" };
}

/** Send a chat message (P9-T11, 06 §19.1) as the signed-in customer or technician. */
export async function sendChatMessageAction(bookingId: unknown, input: unknown): Promise<ChatActionResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    const message = await sendChatMessage(session.actor, typeof bookingId === "string" ? bookingId : "", input);
    return { ok: true, message };
  } catch (error) {
    return failed(error);
  }
}

/**
 * Send a chat photo (P9-T12, 06 §19.4): `bookingId`, `clientId`, optional `text` and the `photo`
 * (compressed in the browser). The service checks the bytes again.
 */
export async function sendChatPhotoAction(formData: FormData): Promise<ChatActionResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  const field = (key: string) => {
    const value = formData.get(key);
    return typeof value === "string" ? value : "";
  };
  try {
    const photo = formData.get("photo");
    if (!(photo instanceof Blob)) throw new AppError("VALIDATION", "photo");
    const message = await sendChatPhoto(session.actor, field("bookingId"), { text: field("text"), clientId: field("clientId") }, new Uint8Array(await photo.arrayBuffer()));
    return { ok: true, message };
  } catch (error) {
    return failed(error);
  }
}

/** Block the other person of this booking's chat, or undo it (P9-T14, 06 §19.6): `{ blocked, assignedAt }`. */
export async function setChatBlockAction(bookingId: unknown, input: unknown): Promise<ChatBlockResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    return { ok: true, ...(await setChatBlock(session.actor, typeof bookingId === "string" ? bookingId : "", input)) };
  } catch (error) {
    return failed(error);
  }
}

/** Undo one from the profile's "Blocked in chat" (P9-T14); the page then shows who is left. */
export async function removeChatBlockAction(id: unknown): Promise<ChatReportResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await removeOwnChatBlock(session.actor, id);
  } catch (error) {
    return failed(error);
  }
  refresh();
  return { ok: true };
}

/** Report a message of the other side to staff (P9-T13, 06 §19.5): `{ messageId, reason }`. */
export async function reportChatMessageAction(bookingId: unknown, input: unknown): Promise<ChatReportResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await reportChatMessage(session.actor, typeof bookingId === "string" ? bookingId : "", input);
    return { ok: true };
  } catch (error) {
    return failed(error);
  }
}
