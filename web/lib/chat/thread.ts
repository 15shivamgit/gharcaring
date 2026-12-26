import type { Locale } from "@/lib/i18n/config";
import { formatDayIST, todayIST } from "@/lib/utils/dates";

/*
 * The chat panel's list (P9-T11, 06 §19.2), without React: merging polled messages with the ones
 * being sent, and the day lines. Pure, so it is unit-tested.
 */

export type ChatFrom = "me" | "customer" | "technician";
/** A stored message as the read route and the send action answer it. */
export type ChatMessage = { id: string; from: ChatFrom; text: string; sentAt: string; clientId?: string };
/** On screen: stored, or mine still on its way / failed (`id` = its client id until stored). */
export type ThreadItem = ChatMessage & { state?: "sending" | "failed" };

/**
 * Adds stored messages to the list: each once (by id), in id order (uuidv7 = time order; ids are unique here), and a
 * stored copy of a message I'm sending replaces its "Sending…" bubble. Bubbles still sending or
 * failed stay at the end.
 */
export function mergeMessages(items: readonly ThreadItem[], incoming: readonly ChatMessage[]): ThreadItem[] {
  const stored = new Map<string, ThreadItem>();
  for (const item of items) if (!item.state) stored.set(item.id, item);
  for (const message of incoming) stored.set(message.id, message);
  const sentIds = new Set([...stored.values()].map((m) => m.clientId).filter(Boolean));
  const waiting = items.filter((item) => item.state && !sentIds.has(item.clientId));
  return [...[...stored.values()].sort((a, b) => (a.id < b.id ? -1 : 1)), ...waiting];
}

/** The newest stored id: the next poll's `after`. */
export function lastStoredId(items: readonly ThreadItem[]): string | null {
  for (let i = items.length - 1; i >= 0; i--) if (!items[i]!.state) return items[i]!.id;
  return null;
}

/** A bubble I'm sending now (its id is the client id until the server stores it). */
export function pendingItem(clientId: string, text: string, now: Date = new Date()): ThreadItem {
  return { id: clientId, clientId, from: "me", text, sentAt: now.toISOString(), state: "sending" };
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
