import { fmt } from "@/lib/i18n/format";

/** "45 min" · "3 h" · "2 d" — how long something has been waiting (admin dashboard, partner queue). */
export function waitedFor(ms: number, t: { durMinutes: string; durHours: string; durDays: string }): string {
  const minutes = Math.max(Math.floor(ms / 60_000), 0);
  if (minutes < 60) return fmt(t.durMinutes, { n: minutes });
  if (minutes < 24 * 60) return fmt(t.durHours, { n: Math.floor(minutes / 60) });
  return fmt(t.durDays, { n: Math.floor(minutes / (24 * 60)) });
}
