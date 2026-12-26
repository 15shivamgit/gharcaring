import type { ChatReportReason, ChatSender } from "@/lib/db/schema/enums";
import type { ChatPhoto } from "./thread";

/*
 * A booking's chat as staff see it (P9-T13, 06 §19.5): both names, hidden messages with their text,
 * who did what. Types and pure helpers, shared by lib/services/chat-moderation.ts and the Chat card.
 */

export type StaffChatMessage = {
  id: string;
  side: ChatSender;
  /** The sender's full name ("Deleted user" once erased). */
  name: string | null;
  text: string;
  sentAt: string;
  photo?: ChatPhoto;
  /** The sender's account was erased: no text or photo any more. */
  deleted?: true;
  hidden?: { at: string; by: string | null; reason: string };
  report?: { at: string; reason: ChatReportReason; checkedAt: string | null; checkedBy: string | null };
};

/** Waiting for staff: reported, not checked, and still on the two sides' screens. */
export function isOpenReport(m: StaffChatMessage): boolean {
  return m.report !== undefined && m.report.checkedAt === null && !m.hidden && !m.deleted;
}

export function countOpenReports(messages: readonly StaffChatMessage[]): number {
  return messages.filter(isOpenReport).length;
}

/** Where the list opens: the first open report, else the newest message. */
export function openAt(messages: readonly StaffChatMessage[]): string | null {
  return (messages.find(isOpenReport) ?? messages.at(-1))?.id ?? null;
}
