import { bookingStatuses, timeSlots, type BookingStatus, type TimeSlot } from "@/lib/db/schema/enums";
import { isFinal } from "@/lib/bookings/state";
import { clearStartCodes } from "@/lib/booking/start-codes";

/*
 * The customer's bookings kept on the phone for the offline page (P6-T08, ADR-031, 02 §8). Home,
 * My bookings and the booking detail save what they show; the offline page shows it. Their own
 * bookings on their own phone: a different customer signing in replaces them (and the start
 * codes), and signing out clears them. Storage failures are ignored.
 */

const KEY = "gc-saved-bookings";
export const SAVED_BOOKINGS_MAX = 20;
export const SAVED_BOOKING_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** What a page shows about one booking. `detail` only from the booking detail. */
export type BookingSnapshot = {
  id: string;
  /** The booking ID people see, e.g. GC2612-00042. */
  code: string;
  nameEn: string;
  nameHi: string;
  status: BookingStatus;
  /** IST calendar day, YYYY-MM-DD. */
  scheduledDate: string;
  timeSlot: TimeSlot;
  detail?: BookingDetailSnapshot;
};

export type BookingDetailSnapshot = { address: string; mechanicName: string | null; mechanicPhone: string | null };

export type SavedBooking = BookingSnapshot & { savedAt: number };

type Stored = { owner: string; bookings: SavedBooking[] };

type BookingLike = {
  id: string;
  code: string;
  status: BookingStatus;
  scheduledDate: string;
  timeSlot: TimeSlot;
  category: { nameEn: string; nameHi: string };
};

/** The part of a booking the offline page needs (server side, for `RememberBookings`). */
export function snapshotOf(booking: BookingLike, detail?: BookingDetailSnapshot): BookingSnapshot {
  const { id, code, status, scheduledDate, timeSlot, category } = booking;
  return { id, code, nameEn: category.nameEn, nameHi: category.nameHi, status, scheduledDate, timeSlot, ...(detail ? { detail } : {}) };
}

const isText = (v: unknown): v is string => typeof v === "string";
const isTextOrNull = (v: unknown) => v === null || isText(v);

function isDetail(v: unknown): v is BookingDetailSnapshot {
  const d = v as BookingDetailSnapshot;
  return typeof v === "object" && v !== null && isText(d.address) && isTextOrNull(d.mechanicName) && isTextOrNull(d.mechanicPhone);
}

function isSaved(v: unknown): v is SavedBooking {
  const s = v as SavedBooking;
  return (
    typeof v === "object" &&
    v !== null &&
    isText(s.id) &&
    isText(s.code) &&
    isText(s.nameEn) &&
    isText(s.nameHi) &&
    (bookingStatuses as readonly unknown[]).includes(s.status) &&
    isText(s.scheduledDate) &&
    /^\d{4}-\d{2}-\d{2}$/.test(s.scheduledDate) &&
    (timeSlots as readonly unknown[]).includes(s.timeSlot) &&
    (s.detail === undefined || isDetail(s.detail)) &&
    typeof s.savedAt === "number"
  );
}

/** The raw stored value — a string, so it can be a `useSyncExternalStore` snapshot. */
export function readSavedBookingsRaw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function parseStored(raw: string | null, now: number): Stored | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Stored> | null;
    if (!value || !isText(value.owner) || !Array.isArray(value.bookings)) return null;
    const bookings = value.bookings.filter(isSaved).filter((b) => now - b.savedAt < SAVED_BOOKING_MAX_AGE_MS);
    return { owner: value.owner, bookings: bookings.sort((a, b) => b.savedAt - a.savedAt) };
  } catch {
    return null;
  }
}

/**
 * Valid, unexpired bookings from a raw value, last saved first. The clock is read only when there
 * is something to check, so the offline page can prerender (its server snapshot is null).
 */
export function parseSavedBookings(raw: string | null, now?: number): SavedBooking[] {
  return raw ? (parseStored(raw, now ?? Date.now())?.bookings ?? []) : [];
}

function write(stored: Stored | null) {
  try {
    if (stored) localStorage.setItem(KEY, JSON.stringify(stored));
    else localStorage.removeItem(KEY);
  } catch {
    // private mode / storage full: the pages themselves still work
  }
}

/**
 * Saves the bookings a page shows. A list item keeps the detail saved earlier; a finished booking
 * keeps none (no address or number for a visit that is over). `complete`: these are all the
 * customer's active bookings, so a saved active booking that isn't among them has ended (its new
 * status is unknown) and is dropped. Keeps the 20 saved last. Another `owner` starts afresh.
 */
export function rememberBookings(owner: string, items: readonly BookingSnapshot[], { complete = false, now = Date.now() }: { complete?: boolean; now?: number } = {}) {
  const stored = parseStored(readSavedBookingsRaw(), now);
  if (stored && stored.owner !== owner) clearStartCodes();
  const before = stored?.owner === owner ? stored.bookings : [];
  const seen = new Set(items.map((b) => b.id));
  const saved: SavedBooking[] = items.map(({ detail: shown, ...rest }) => {
    const detail = isFinal(rest.status) ? undefined : (shown ?? before.find((b) => b.id === rest.id)?.detail);
    return { ...rest, ...(detail ? { detail } : {}), savedAt: now };
  });
  const kept = before.filter((b) => !seen.has(b.id) && !(complete && !isFinal(b.status)));
  write({ owner, bookings: [...saved, ...kept].slice(0, SAVED_BOOKINGS_MAX) });
}

export function clearSavedBookings() {
  write(null);
}
