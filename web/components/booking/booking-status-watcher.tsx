"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { useBookingStatus } from "@/lib/hooks/use-booking-status";

/**
 * Keeps the server-rendered booking detail current (P2-T08): when the polled status changes,
 * the page re-renders on the server with fresh data. Renders nothing.
 */
export function BookingStatusWatcher({ id, status, updatedAt }: { id: string; status: BookingStatus; updatedAt: string }) {
  const router = useRouter();
  const refresh = useCallback(() => router.refresh(), [router]);
  useBookingStatus(id, { status, updatedAt }, refresh);
  return null;
}
