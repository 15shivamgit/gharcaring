import { timeSlots, type TimeSlot } from "@/lib/db/schema/enums";
import { todayIST } from "@/lib/utils/dates";
import { distanceKm } from "@/lib/utils/geo";
import { NOT_STARTED_AFTER_MS } from "./reminders";
import { slotStart } from "./slots";
import { isOffIn } from "@/lib/mechanics/schedule";

/*
 * The dispatch queue's pure parts (AC-T04, 09 §6.1): which technicians "Offer to…" suggests for an
 * unassigned booking, and which of today's slots are late enough to put assigned bookings at risk.
 */

/** "Offer to…" lists this many technicians. */
export const QUEUE_PICKS = 5;

export const slotKey = (date: string, slot: TimeSlot) => `${date}|${slot}`;

/** An approved technician in the staff member's cities, with what eligibility needs. */
export type QueueMechanic = {
  id: string;
  name: string | null;
  baseCity: string | null;
  inHouse: boolean;
  online: boolean;
  location: { lat: number; lng: number } | null;
  /** The location is recent enough for dispatch (the stale-online rule). */
  locationFresh: boolean;
  /** Already has a live offer on their screen (any booking). */
  hasLiveOffer: boolean;
  /** Paused from dispatch until then (AC-T06); null when not paused now. */
  pausedUntil: Date | null;
  /** Category ids they repair. */
  skills: ReadonlySet<string>;
  /** `slotKey`s of their unfinished assigned bookings. */
  busy: ReadonlySet<string>;
  /** `offKey`s of the weekly slots they don't work (P9-T03). */
  off: ReadonlySet<string>;
};

export type QueueBooking = {
  categoryId: string;
  scheduledDate: string;
  timeSlot: TimeSlot;
  city: string | null;
  lat: number | null;
  lng: number | null;
  /** Technicians kept apart from this customer: one of the two blocked the other in the chat (P9-T14, 06 §19.6). */
  apart?: ReadonlySet<string>;
};

export type QueuePick = {
  id: string;
  name: string | null;
  inHouse: boolean;
  /** Online with a fresh location. */
  online: boolean;
  /** Metres from the booking's pin; null without a pin or a location. */
  distanceM: number | null;
  /** A staff offer is possible (06 §4 `adminOffer`); otherwise only Assign. */
  canOffer: boolean;
  /** Paused from dispatch until then (AC-T06): no Offer, Assign still works. */
  pausedUntil: Date | null;
};

/**
 * The nearest eligible technicians (skilled, free and working in the booking's slot, not kept apart
 * from the customer): online with a fresh location nearest first, then the others by distance, then those with no distance (same city
 * first), then by name.
 */
export function nearestMechanics(booking: QueueBooking, list: readonly QueueMechanic[], n = QUEUE_PICKS): QueuePick[] {
  const pin = booking.lat !== null && booking.lng !== null ? { lat: booking.lat, lng: booking.lng } : null;
  const key = slotKey(booking.scheduledDate, booking.timeSlot);
  const rows = list
    .filter((m) => m.skills.has(booking.categoryId) && !m.busy.has(key) && !isOffIn(m.off, booking.scheduledDate, booking.timeSlot) && !booking.apart?.has(m.id))
    .map((m) => {
      const online = m.online && m.locationFresh && m.location !== null;
      const distanceM = pin && m.location ? Math.round(distanceKm(pin, m.location) * 1000) : null;
      const tier = distanceM !== null ? (online ? 0 : 1) : m.baseCity !== null && m.baseCity === booking.city ? 2 : 3;
      return { m, online, distanceM, tier };
    })
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        (a.distanceM ?? 0) - (b.distanceM ?? 0) ||
        (a.m.name ?? "").localeCompare(b.m.name ?? "") ||
        a.m.id.localeCompare(b.m.id),
    );
  return rows.slice(0, n).map(({ m, online, distanceM }) => ({
    id: m.id,
    name: m.name,
    inHouse: m.inHouse,
    online,
    distanceM,
    canOffer: pin !== null && online && !m.hasLiveOffer && m.pausedUntil === null,
    pausedUntil: m.pausedUntil,
  }));
}

/**
 * Today (India time) and its slots that started at least 30 min ago: an `assigned` booking in one
 * of them, or on an earlier day, is at risk (the `not_started_alert` rule, 06 §13).
 */
export function lateSlotsToday(now: Date): { today: string; slots: TimeSlot[] } {
  const today = todayIST(now);
  const slots = timeSlots.filter((slot) => now.getTime() >= slotStart(today, slot).getTime() + NOT_STARTED_AFTER_MS);
  return { today, slots };
}

/** Whole minutes since the slot started (never negative). */
export function minutesLate(date: string, slot: TimeSlot, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - slotStart(date, slot).getTime()) / 60_000));
}
