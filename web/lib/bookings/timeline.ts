import type { BookingStatus, TimeSlot } from "@/lib/db/schema/enums";

/*
 * Customer timeline (P2-T07, FR-C-10). Built from the public booking events: what happened (with
 * times), then the steps still to come on the normal path. Pure, so it is unit-tested and the
 * page just renders the list.
 */

export type TimelineKey =
  | "booked"
  | "approved"
  | "rescheduled"
  | "reassigning"
  | "assigned"
  | "on_the_way"
  | "arrived"
  | "inspecting"
  | "estimate_sent"
  | "in_repair"
  | "completed"
  | "cancelled";

export type TimelineItem = {
  key: TimelineKey;
  state: "done" | "current" | "upcoming";
  at?: Date;
  rescheduledTo?: { date: string; slot: TimeSlot };
};

export type TimelineEvent = {
  event: string;
  toStatus: BookingStatus | null;
  createdAt: Date;
  rescheduledTo?: { date: string; slot: TimeSlot };
};

/** Steps every job goes through, shown greyed until they happen. */
const MILESTONES: readonly TimelineKey[] = ["assigned", "on_the_way", "arrived", "inspecting", "completed"];

const RANK: Record<BookingStatus, number> = {
  pending: 0,
  assigned: 1,
  on_the_way: 2,
  arrived: 3,
  inspecting: 4,
  estimate_sent: 4.3,
  in_repair: 4.6,
  completed: 5,
  cancelled: 5,
};

const STATUS_KEYS: readonly BookingStatus[] = [
  "assigned",
  "on_the_way",
  "arrived",
  "inspecting",
  "estimate_sent",
  "in_repair",
  "completed",
  "cancelled",
];

export function buildTimeline(booking: { status: BookingStatus; createdAt: Date }, events: readonly TimelineEvent[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  let currentIndex = -1; // the item that put the booking in its present status

  for (const e of events) {
    // A warranty re-visit (P8-T13) starts with the request, then staff approve it.
    if (e.event === "created" || e.event === "revisit_requested") {
      items.push({ key: "booked", state: "done", at: e.createdAt });
      currentIndex = items.length - 1;
    } else if (e.event === "revisit_approved") {
      items.push({ key: "approved", state: "done", at: e.createdAt });
      currentIndex = items.length - 1;
    } else if (e.event === "rescheduled") {
      items.push({ key: "rescheduled", state: "done", at: e.createdAt, rescheduledTo: e.rescheduledTo });
    } else if (e.toStatus === "pending") {
      items.push({ key: "reassigning", state: "done", at: e.createdAt });
      currentIndex = items.length - 1;
    } else if (e.toStatus && STATUS_KEYS.includes(e.toStatus)) {
      items.push({ key: e.toStatus as TimelineKey, state: "done", at: e.createdAt });
      currentIndex = items.length - 1;
    }
  }

  if (!items.some((i) => i.key === "booked")) {
    items.unshift({ key: "booked", state: "done", at: booking.createdAt });
    currentIndex = currentIndex === -1 ? 0 : currentIndex + 1;
  }

  if (booking.status === "completed" || booking.status === "cancelled") return items;

  if (currentIndex >= 0) items[currentIndex] = { ...items[currentIndex]!, state: "current" };
  const rank = RANK[booking.status];
  for (const key of MILESTONES) {
    if (RANK[key as BookingStatus] > rank) items.push({ key, state: "upcoming" });
  }
  return items;
}
