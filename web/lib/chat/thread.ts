import type { Locale } from "@/lib/i18n/config";
import { formatDayIST, todayIST } from "@/lib/utils/dates";

/*
 * The chat panel's list (P9-T11, 06 §19.2), without React: merging polled messages with the ones
 * being sent, and the day lines. Pure, so it is unit-tested.
 */

export type ChatFrom = "me" | "customer" | "technician";
/** A message's photo (P9-T12, 06 §19.4): its file and its size from the header. */
export type ChatPhoto = { id: string; width: number; height: number };
/** A stored message as the read route and the send action answer it. */
export type ChatMessage = { id: string; from: ChatFrom; text: string; sentAt: string; clientId?: string; photo?: ChatPhoto };
/** The phone's own copy of a photo I sent (an object URL), shown until the panel closes: no second download. */
export type LocalPhoto = { url: string; width: number; height: number };
/** On screen: stored, or mine still on its way / failed (`id` = its client id until stored). */
export type ThreadItem = ChatMessage & { state?: "sending" | "failed"; local?: LocalPhoto };

/**
 * Adds stored messages to the list: each once (by id), in id order (uuidv7 = time order; ids are unique here), and a
 * stored copy of a message I'm sending replaces its "Sending…" bubble (keeping the phone's copy of its
 * photo). Bubbles still sending or failed stay at the end.
 */
export function mergeMessages(items: readonly ThreadItem[], incoming: readonly ChatMessage[]): ThreadItem[] {
  const stored = new Map<string, ThreadItem>();
  const locals = new Map<string, LocalPhoto>();
  for (const item of items) {
    if (!item.state) stored.set(item.id, item);
    if (item.local && item.clientId) locals.set(item.clientId, item.local);
  }
  for (const message of incoming) {
    const local = message.clientId ? locals.get(message.clientId) : undefined;
    stored.set(message.id, local ? { ...message, local } : message);
  }
  const sentIds = new Set([...stored.values()].map((m) => m.clientId).filter(Boolean));
  const waiting = items.filter((item) => item.state && !sentIds.has(item.clientId));
  return [...[...stored.values()].sort((a, b) => (a.id < b.id ? -1 : 1)), ...waiting];
}

/** The newest stored id: the next poll's `after`. */
export function lastStoredId(items: readonly ThreadItem[]): string | null {
  for (let i = items.length - 1; i >= 0; i--) if (!items[i]!.state) return items[i]!.id;
  return null;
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

export type DayGroup = { day: string; label: string; items: ThreadItem[] };

/** Messages under a line per India day: "Today", "Yesterday", else "Thu, 24 Dec". */
export function groupByDay(items: readonly ThreadItem[], locale: Locale, words: { today: string; yesterday: string }, now: Date = new Date()): DayGroup[] {
  const today = todayIST(now);
  const yesterday = todayIST(new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const groups: DayGroup[] = [];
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

/** New messages from the other side since `after` (for the polite live region). */
export function incomingCount(incoming: readonly ChatMessage[]): number {
  return incoming.filter((m) => m.from !== "me").length;
}
