import type { BookingStatus } from "@/lib/db/schema/enums";

/*
 * In-app chat rules (06 §19.1, ADR-042), shared by lib/services/chat.ts, lib/data/chat.ts and the
 * screens. Pure, so the panel shows exactly what the server allows.
 */

/** The chat stays open this long after the job was completed or cancelled. */
export const CHAT_AFTER_END_MS = 24 * 60 * 60 * 1000;
/** A technician keeps reading their messages this long after the job ended (like the street line). */
export const CHAT_TECH_READ_MS = 7 * 24 * 60 * 60 * 1000;
export const CHAT_TEXT_MAX = 1000;
/** The counter under the box shows from here. */
export const CHAT_COUNTER_FROM = 900;
export const CHAT_PER_MINUTE = 20;
export const CHAT_PER_BOOKING = 500;
/** Messages with a photo per booking (P9-T12, 06 §19.4). */
export const CHAT_PHOTOS_PER_BOOKING = 20;
/** The first read answers at most this many messages (the newest). */
export const CHAT_FIRST_PAGE = 200;
/** Staff write why they hide a message (P9-T13, 06 §19.5). */
export const CHAT_HIDE_REASON_MIN = 5;
export const CHAT_HIDE_REASON_MAX = 200;
/** A chat is deleted this long after its booking ended (P9-T13; guides/05 §6, the privacy policy). */
export const CHAT_KEEP_MS = 180 * 24 * 60 * 60 * 1000;
/** Polling while the chat is on screen; slower after a quiet minute (06 §19.1). */
export const CHAT_POLL_MS = 4000;
export const CHAT_POLL_SLOW_MS = 15000;
export const CHAT_QUIET_MS = 60_000;

const ON_JOB: readonly BookingStatus[] = ["assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"];

export type ChatBooking = {
  status: BookingStatus;
  mechanicId: string | null;
  completedAt: Date | null;
  cancelledAt: Date | null;
};

function endedAt(b: ChatBooking): Date | null {
  return b.status === "completed" ? b.completedAt : b.status === "cancelled" ? b.cancelledAt : null;
}

/** Messages can be sent: a technician is on the job, or it ended less than 24 h ago. */
export function chatOpen(b: ChatBooking, now: Date = new Date()): boolean {
  if (b.mechanicId === null) return false;
  if (ON_JOB.includes(b.status)) return true;
  const end = endedAt(b);
  return end !== null && now.getTime() - end.getTime() < CHAT_AFTER_END_MS;
}

/**
 * The technician may read the chat (their own messages): they are the booking's technician and the
 * job is on or ended less than 7 days ago.
 */
export function technicianMayReadChat(b: ChatBooking, mechanicId: string, now: Date = new Date()): boolean {
  if (b.mechanicId !== mechanicId) return false;
  if (ON_JOB.includes(b.status)) return true;
  const end = endedAt(b);
  return end !== null && now.getTime() - end.getTime() < CHAT_TECH_READ_MS;
}

/** The customer sees the chat button once a technician was ever assigned (there may be messages). */
export function customerMayReadChat(b: Pick<ChatBooking, "mechanicId">, hasMessages: boolean): boolean {
  return b.mechanicId !== null || hasMessages;
}

/** A message's sender as the reader sees it. */
export function chatFrom(
  message: { senderId: string; senderRole: "customer" | "technician" },
  readerId: string,
): "me" | "customer" | "technician" {
  return message.senderId === readerId ? "me" : message.senderRole;
}

/** Push / notification body: the first 80 characters, on one line. */
export function chatPreview(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 79)}…` : line;
}
