"use client";

import { useEffect } from "react";
import { rememberBookings, type BookingSnapshot } from "@/lib/offline/bookings";

/**
 * Keeps the bookings this page shows on the phone, for the offline page (P6-T08, ADR-031).
 * `complete`: the page shows all the customer's active bookings. Renders nothing.
 */
export function RememberBookings({ owner, bookings, complete = false }: { owner: string; bookings: BookingSnapshot[]; complete?: boolean }) {
  const json = JSON.stringify(bookings);
  useEffect(() => {
    rememberBookings(owner, JSON.parse(json) as BookingSnapshot[], { complete });
  }, [owner, json, complete]);
  return null;
}
