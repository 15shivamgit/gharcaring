import type { BookingStatus } from "@/lib/db/schema/enums";

/*
 * Live journey location rules (07-module-live-tracking §3, §7, P5-T01), shared by the server
 * (lib/services/tracking.ts, lib/data/tracking.ts), the partner app's sender (P5-T02) and the
 * customer's live card (P5-T06).
 */

/** The statuses in which the mechanic's position is shared with the customer. */
export const LIVE_STATUSES: readonly BookingStatus[] = ["on_the_way", "arrived"];

export const isLiveStatus = (status: BookingStatus): boolean => LIVE_STATUSES.includes(status);

/** Fixes less accurate than this are not shown to the customer (markers would jump). */
export const LIVE_MAX_ACCURACY_M = 100;

/** The server saves at most one point per this long per booking. */
export const LIVE_MIN_GAP_MS = 5_000;

export type JourneyPosition = { lat: number; lng: number; heading: number | null; speedKmh: number | null; accuracyM: number | null };

/**
 * `GET /api/bookings/[id]/location`. `position` only while `on_the_way` / `arrived` (null before
 * the first point arrives); `serverTime` is when the server answered (ages are measured on its clock).
 */
export type JourneyLocation = { status: BookingStatus; position: JourneyPosition | null; updatedAt: string | null; serverTime: string };
