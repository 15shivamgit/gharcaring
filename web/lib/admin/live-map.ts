import type { BookingStatus, TimeSlot } from "@/lib/db/schema/enums";

/*
 * Admin live map rules (P5-T07, 07 §8), shared by the server (lib/data/admin-live-map.ts, the
 * /api/admin/live-map poll) and the page. Pure.
 */

/** The status filter's groups, and the colour each booking dot gets. */
export const LIVE_MAP_GROUPS = ["waiting", "assigned", "travelling", "working"] as const;
export type LiveMapGroup = (typeof LIVE_MAP_GROUPS)[number];
export type LiveMapFilterStatus = LiveMapGroup | "all";

const GROUP_STATUSES: Record<LiveMapGroup, readonly BookingStatus[]> = {
  waiting: ["pending"],
  assigned: ["assigned"],
  travelling: ["on_the_way", "arrived"],
  working: ["inspecting", "estimate_sent", "in_repair"],
};

/** Every unfinished status, in the order the list shows them (waiting first). */
export const LIVE_MAP_STATUSES: readonly BookingStatus[] = LIVE_MAP_GROUPS.flatMap((g) => GROUP_STATUSES[g]);

export function statusesOf(filter: LiveMapFilterStatus): readonly BookingStatus[] {
  return filter === "all" ? LIVE_MAP_STATUSES : GROUP_STATUSES[filter];
}

export function groupOf(status: BookingStatus): LiveMapGroup | null {
  return LIVE_MAP_GROUPS.find((g) => GROUP_STATUSES[g].includes(status)) ?? null;
}

/** The group a listed booking is drawn in (the list only holds unfinished ones; anything else counts as assigned). */
export const shownGroup = (status: BookingStatus): LiveMapGroup => groupOf(status) ?? "assigned";

/** The statuses in which the booking has a live point to follow (07 §3). */
export const isTravelling = (status: BookingStatus): boolean => GROUP_STATUSES.travelling.includes(status);

/** `?status=` as sent by the page; anything else means all. */
export function parseLiveMapStatus(value: unknown): LiveMapFilterStatus {
  return typeof value === "string" && (LIVE_MAP_GROUPS as readonly string[]).includes(value) ? (value as LiveMapGroup) : "all";
}

/** At most this many booking dots (a town's unfinished bookings are far fewer). */
export const LIVE_MAP_MAX_BOOKINGS = 500;
/** The page polls this often while visible. */
export const LIVE_MAP_POLL_MS = 30_000;

export type LiveMapBooking = {
  id: string;
  code: string;
  status: BookingStatus;
  lat: number;
  lng: number;
  city: string | null;
  serviceEn: string;
  serviceHi: string;
  scheduledDate: string;
  timeSlot: TimeSlot;
  technician: string | null;
};

export type LiveMapTechnician = { id: string; name: string; kind: "online" | "job"; lat: number; lng: number; locatedAt: string };

export type LiveMapData = {
  bookings: LiveMapBooking[];
  technicians: LiveMapTechnician[];
  /** Unfinished bookings in the filter without a map pin (not drawn). */
  unpinned: number;
  serverTime: string;
};
