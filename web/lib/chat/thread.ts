import type { Locale } from "@/lib/i18n/config";
import { formatDayIST, todayIST } from "@/lib/utils/dates";

/*
 * The chat panel's list (P9-T11, 06 §19.2), without React: merging polled messages with the ones
 * being sent, messages removed or reported since (P9-T13, 06 §19.5), and the day lines. Pure, so it
 * is unit-tested.
 */

export type ChatFrom = "me" | "customer" | "technician";
/** A message's photo (P9-T12, 06 §19.4): its file and its size from the header. */
export type ChatPhoto = { id: string; width: number; height: number };
/** Why a message has no text any more (P9-T13): hidden by staff, or its sender's account was erased. */
export type ChatRemoved = "hidden" | "deleted";
/** A stored message as the read route and the send action answer it. `reported`: by the reader (its sender is never told). */
export type ChatMessage = { id: string; from: ChatFrom; text: string; sentAt: string; clientId?: string; photo?: ChatPhoto; removed?: ChatRemoved; reported?: true };
/**
 * The read route's answer. `rev`: the time of the chat's latest change (ms), sent back as the next
 * poll's `since`. `blockedByMe`: the reader blocked the other person (P9-T14, 06 §19.6); that the
 * other one blocked is never said, only `open: false`.
 */
export type ChatAnswer = { open: boolean; rev: number; messages: ChatMessage[]; readUpTo: string | null; blockedByMe?: boolean };
/** Who the chat is with, as the page shows them: whom **Block** is about. `assignedAt`: when this technician got the booking (ms; null for the technician's own page). */
export type ChatPeer = { name: string; assignedAt: number | null };
/** What a block or its undoing leaves (`setChatBlockAction`). */
export type ChatBlockState = { open: boolean; blockedByMe: boolean };
/** The phone's own copy of a photo I sent (an object URL), shown until the panel closes: no second download. */
export type LocalPhoto = { url: string; width: number; height: number };
/** On screen: stored, or mine still on its way / failed (`id` = its client id until stored). */
export type ThreadItem = ChatMessage & { state?: "sending" | "failed"; local?: LocalPhoto };

/**
 * Adds stored messages to the list: each once (by id), in id order (uuidv7 = time order; ids are unique here), and a
 * stored copy of a message I'm sending replaces its "Sending…" bubble (keeping the phone's copy of its
 * photo, unless the message was removed). Bubbles still sending or failed stay at the end.
 */
export function mergeMessages(items: readonly ThreadItem[], incoming: readonly ChatMessage[]): ThreadItem[] {
  const stored = new Map<string, ThreadItem>();
  const locals = new Map<string, LocalPhoto>();
  for (const item of items) {
    if (!item.state) stored.set(item.id, item);
    if (item.local && item.clientId) locals.set(item.clientId, item.local);
  }
  for (const message of incoming) {
    const local = message.clientId && !message.removed ? locals.get(message.clientId) : undefined;
    stored.set(message.id, local ? { ...message, local } : message);
  }
  const sentIds = new Set([...stored.values()].map((m) => m.clientId).filter(Boolean));
  const waiting = items.filter((item) => item.state && !sentIds.has(item.clientId));
  return [...[...stored.values()].sort((a, b) => (a.id < b.id ? -1 : 1)), ...waiting];
}

/**
 * The new messages of a poll's answer: those after `after`, the newest message a poll has answered
 * (null: none yet). The answer also carries older ones that changed (P9-T13). `after` never comes
 * from a message I sent: one of the other side stored just before mine has a smaller id.
 */
export function newMessages(messages: readonly ChatMessage[], after: string | null): ChatMessage[] {
  return messages.filter((m) => after === null || m.id > after);
}

/** A poll's answer on the list: the new messages, and the changed ones it has (one from before the first page isn't put on screen alone). */
export function mergeAnswer(items: readonly ThreadItem[], messages: readonly ChatMessage[], after: string | null): ThreadItem[] {
  const shown = new Set(items.map((item) => item.id));
  return mergeMessages(
    items,
    messages.filter((m) => after === null || m.id > after || shown.has(m.id)),
  );
}

/** I reported this message (P9-T13). */
export function markReported(items: readonly ThreadItem[], id: string): ThreadItem[] {
  return items.map((item) => (item.id === id ? { ...item, reported: true as const } : item));
}

/** A bubble I'm sending now (its id is the client id until the server stores it), with the phone's copy of a photo. */
export function pendingItem(clientId: string, text: string, { now = new Date(), local }: { now?: Date; local?: LocalPhoto } = {}): ThreadItem {
  return { id: clientId, clientId, from: "me", text, sentAt: now.toISOString(), state: "sending", ...(local ? { local } : {}) };
}

/** What a bubble's photo shows: the phone's copy while I have it, else the stored file. */
export function photoView(item: ThreadItem): { src: string; width: number; height: number } | null {
  if (item.local) return { src: item.local.url, width: item.local.width, height: item.local.height };
  return item.photo ? { src: `/api/files/${item.photo.id}`, width: item.photo.width, height: item.photo.height } : null;
}

export function setState(items: readonly ThreadItem[], clientId: string, state: "sending" | "failed"): ThreadItem[] {
  return items.map((item) => (item.state && item.clientId === clientId ? { ...item, state } : item));
}

export type DayGroup<T> = { day: string; label: string; items: T[] };

/** Messages under a line per India day: "Today", "Yesterday", else "Thu, 24 Dec" (the panel's and the staff's list, P9-T13). */
export function groupByDay<T extends { sentAt: string }>(items: readonly T[], locale: Locale, words: { today: string; yesterday: string }, now: Date = new Date()): DayGroup<T>[] {
  const today = todayIST(now);
  const yesterday = todayIST(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const groups: DayGroup<T>[] = [];
  for (const item of items) {
    const day = todayIST(item.sentAt);
    let group = groups.at(-1);
    if (!group || group.day !== day) {
      group = { day, label: day === today ? words.today : day === yesterday ? words.yesterday : formatDayIST(day, locale), items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}
