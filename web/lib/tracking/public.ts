import type { BookingStatus, TimeSlot } from "@/lib/db/schema/enums";
import { BOOKING_CODE } from "@/lib/bookings/code";
import { estimateEta, etaSpeedKmh, type LatLng } from "./eta";
import { LOST_AFTER_MS } from "./receiver";

/*
 * Public "Track booking" (P6-T11, FR-C-27): what someone with the booking ID and the phone number
 * may see without signing in — the status, the day and slot, the technician's first name and, on
 * the way, a five-minute ETA band. Never the address, the start code, the live map or the
 * technician's number. Pure; lib/data/public-tracking.ts does the lookup and the rate limit.
 */

/** 5 wrong tries per 15 min, per IP and per booking ID. */
export const TRACK_MAX_FAILURES = 5;
export const TRACK_WINDOW_MS = 15 * 60_000;

/** " gc2612-00042 " → "GC2612-00042"; anything else → null. */
export function normalizeBookingCode(input: string): string | null {
  const code = input.trim().toUpperCase();
  return BOOKING_CODE.test(code) ? code : null;
}

/** "Raju Kumar Sharma" → "Raju"; nothing → null. */
export function firstName(fullName: string | null): string | null {
  const first = fullName?.trim().split(/\s+/)[0];
  return first ? first.slice(0, 40) : null;
}

/** soon: under 5 min · band: "about {from}–{to} min" · long: over an hour. */
export type EtaBand = { kind: "soon" } | { kind: "band"; from: number; to: number } | { kind: "long" };

export function etaBand(minutes: number): EtaBand {
  if (minutes <= 5) return { kind: "soon" };
  if (minutes > 60) return { kind: "long" };
  const from = Math.floor((minutes - 1) / 5) * 5;
  return { kind: "band", from, to: from + 5 };
}

export type PublicTracking = {
  code: string;
  status: BookingStatus;
  date: string;
  slot: TimeSlot;
  technician: string | null;
  eta: EtaBand | null;
};

/**
 * The band while the technician is on the way and their last point is under 5 min old (the
 * customer page says "Location not available" after that), from the straight line to the home.
 */
export function publicEta(f: { status: BookingStatus; home: LatLng | null; position: LatLng | null; positionAt: Date | null; now: Date }): EtaBand | null {
  if (f.status !== "on_the_way" || !f.home || !f.position || !f.positionAt) return null;
  if (f.now.getTime() - f.positionAt.getTime() > LOST_AFTER_MS) return null;
  const eta = estimateEta({ position: f.position, home: f.home, route: null, speedKmh: etaSpeedKmh(null) });
  return etaBand(eta.minutes);
}
