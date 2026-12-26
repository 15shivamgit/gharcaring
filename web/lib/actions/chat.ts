"use server";

import { getActiveSession } from "@/lib/auth/session";
import { sendChatMessage } from "@/lib/services/chat";
import type { ChatMessage } from "@/lib/chat/thread";
import { isAppError, type ErrorCode } from "@/lib/errors";

export type ChatActionResult = { ok: true; message: ChatMessage } | { ok: false; code: ErrorCode };

/** Send a chat message (P9-T11, 06 §19.1) as the signed-in customer or technician. */
export async function sendChatMessageAction(bookingId: unknown, input: unknown): Promise<ChatActionResult> {
  const session = await getActiveSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    const message = await sendChatMessage(session.actor, typeof bookingId === "string" ? bookingId : "", input);
    return { ok: true, message };
  } catch (error) {
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[chat] send failed", error);
    return { ok: false, code: "VALIDATION" };
  }
}
