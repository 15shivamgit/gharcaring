import { z } from "zod";
import { CHAT_TEXT_MAX } from "@/lib/bookings/chat-rules";

/*
 * A chat message (P9-T11, 06 §19.1), checked by lib/services/chat.ts. Plain text: \r\n becomes \n,
 * other control characters go, the ends are trimmed; 1–1000 characters. The client id is the uuid
 * the browser made, so a retried send stores the message once.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

export function cleanChatText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();
}

export const chatMessageInput = z.object({
  text: z
    .string()
    .transform(cleanChatText)
    .pipe(z.string().min(1, "empty").max(CHAT_TEXT_MAX, "tooLong")),
  clientId: z
    .string()
    .regex(UUID)
    .transform((s) => s.toLowerCase()),
});

export type ChatMessageInput = z.infer<typeof chatMessageInput>;

/** The poll's `after`: a message id, or nothing. */
export function parseAfter(value: string | null): string | null {
  return value && UUID.test(value) ? value.toLowerCase() : null;
}
