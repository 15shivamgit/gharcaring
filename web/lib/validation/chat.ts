import { z } from "zod";
import { CHAT_HIDE_REASON_MAX, CHAT_HIDE_REASON_MIN, CHAT_TEXT_MAX } from "@/lib/bookings/chat-rules";
import { chatReportReasons } from "@/lib/db/schema/enums";

/*
 * A chat message (P9-T11, 06 §19.1), checked by lib/services/chat.ts. Plain text: \r\n becomes \n,
 * other control characters go, the ends are trimmed; 1–1000 characters (0–1000 with a photo, P9-T12).
 * The client id is the uuid the browser made, so a retried send stores the message once.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/g;

export function cleanChatText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(CONTROL, "").trim();
}

const uuid = z
  .string()
  .regex(UUID)
  .transform((s) => s.toLowerCase());

export const chatMessageInput = z.object({
  text: z
    .string()
    .transform(cleanChatText)
    .pipe(z.string().min(1, "empty").max(CHAT_TEXT_MAX, "tooLong")),
  clientId: uuid,
});

export type ChatMessageInput = z.infer<typeof chatMessageInput>;

/** A photo's words are optional (P9-T12, 06 §19.4). */
export const chatPhotoInput = z.object({
  text: z
    .string()
    .transform(cleanChatText)
    .pipe(z.string().max(CHAT_TEXT_MAX, "tooLong")),
  clientId: uuid,
});

export type ChatPhotoInput = z.infer<typeof chatPhotoInput>;

/** A message of the other side and what is wrong with it (P9-T13, 06 §19.5). */
export const chatReportInput = z.object({ messageId: uuid, reason: z.enum(chatReportReasons) });

export type ChatReportInput = z.infer<typeof chatReportInput>;

/** Block the other person or undo it (P9-T14, 06 §19.6). `assignedAt`: the assignment the customer's page shows (ms). */
export const chatBlockInput = z.object({ blocked: z.boolean(), assignedAt: z.number().int().nullable() });

export type ChatBlockInput = z.infer<typeof chatBlockInput>;

/** Why staff hide a message (P9-T13): 5–200 characters once trimmed. */
export const chatHideReason = z.string().transform(cleanChatText).pipe(z.string().min(CHAT_HIDE_REASON_MIN).max(CHAT_HIDE_REASON_MAX));

/** The poll's `after`: a message id, or nothing. */
export function parseAfter(value: string | null): string | null {
  return value && UUID.test(value) ? value.toLowerCase() : null;
}

/** The poll's `since` (P9-T13): the `rev` of the answer before, in ms, or nothing. */
export function parseSince(value: string | null): number | null {
  return value && /^\d{1,15}$/.test(value) ? Number(value) : null;
}
