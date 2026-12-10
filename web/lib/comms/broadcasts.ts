import type { BroadcastAudience } from "@/lib/db/schema/comms";

/*
 * Broadcasts (AC-T08, 09 §6.6): the input rules, the audience key for the 2-a-day limit and the
 * India day of a time. Pure; lib/services/broadcasts.ts does the database and the sending.
 */

export const BROADCAST_DAILY_LIMIT = 2;
export const BROADCAST_MAX_AHEAD_MS = 30 * 24 * 60 * 60_000;
/** "Send now" or a time a little in the past (a slow form) still counts as now. */
export const BROADCAST_PAST_GRACE_MS = 5 * 60_000;

/** The audience as stored: cities and skills sorted and unique; skills only for partners. */
export function normalAudience(input: { to: BroadcastAudience["to"]; cities: string[]; skills: string[] }): BroadcastAudience {
  const sorted = (list: string[]) => [...new Set(list)].sort();
  return { to: input.to, cities: sorted(input.cities), skills: input.to === "partners" ? sorted(input.skills) : [] };
}

/** One text per audience, for the daily limit ("partners|Begusarai|"). */
export function audienceKey(a: BroadcastAudience): string {
  return `${a.to}|${a.cities.join(",")}|${a.skills.join(",")}`.slice(0, 255);
}

const IST_MS = 330 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** The India day around `at`: [start, end) in UTC. */
export function istDay(at: Date): { start: Date; end: Date } {
  const start = Math.floor((at.getTime() + IST_MS) / DAY_MS) * DAY_MS - IST_MS;
  return { start: new Date(start), end: new Date(start + DAY_MS) };
}

/** When it goes: now for "Send now" or a time just past; else the time, if within 30 days. Null = refused. */
export function sendTime(sendAt: string | undefined, now: Date): Date | null {
  if (!sendAt) return now;
  const at = new Date(sendAt);
  if (at.getTime() < now.getTime() - BROADCAST_PAST_GRACE_MS || at.getTime() > now.getTime() + BROADCAST_MAX_AHEAD_MS) return null;
  return at.getTime() < now.getTime() ? now : at;
}

/** `datetime-local` (India time, "2026-12-10T18:30") → ISO with +05:30. */
export function istLocalToIso(value: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? `${value}:00+05:30` : null;
}
