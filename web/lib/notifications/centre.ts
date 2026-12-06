import type { Locale } from "@/lib/i18n/config";
import { formatDayIST, todayIST } from "@/lib/utils/dates";

/*
 * The notification centre (P6-T04, 08 §1.3): notifications grouped by day in India time, and the
 * unread badge on the Alerts tab.
 */

/** The badge shows 1–9, then "9+". */
export const BADGE_MAX = 9;

/** The badge text, or null when there is nothing unread. */
export function badgeText(unread: number): string | null {
  const n = Math.trunc(unread);
  if (!(n > 0)) return null;
  return n > BADGE_MAX ? `${BADGE_MAX}+` : String(n);
}

export type DayGroup<T> = { day: string; label: string; items: T[] };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Newest-first items → one group per India day, in the same order: "Today", "Yesterday", then
 * "Thu, 4 Dec". India has no daylight saving, so yesterday is simply 24 h ago.
 */
export function groupByDay<T extends { createdAt: Date }>(
  items: readonly T[],
  { now, locale, today, yesterday }: { now: Date; locale: Locale; today: string; yesterday: string },
): DayGroup<T>[] {
  const todayKey = todayIST(now);
  const yesterdayKey = todayIST(now.getTime() - DAY_MS);
  const groups: DayGroup<T>[] = [];
  for (const item of items) {
    const day = todayIST(item.createdAt);
    let group = groups.at(-1);
    if (group?.day !== day) {
      const label = day === todayKey ? today : day === yesterdayKey ? yesterday : formatDayIST(day, locale);
      group = { day, label, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}
