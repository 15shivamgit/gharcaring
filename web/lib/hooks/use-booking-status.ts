"use client";

import { useEffect, useState } from "react";
import type { BookingStatusSnapshot } from "@/lib/data/bookings";
import { createStatusPoller, type PollResult, type StatusSnapshot } from "@/lib/booking/status-poller";

async function fetchStatus(id: string): Promise<PollResult<BookingStatusSnapshot>> {
  const res = await fetch(`/api/bookings/${id}/status`, { cache: "no-store", headers: { accept: "application/json" } });
  if (res.status === 401 || res.status === 404) return "gone";
  if (!res.ok) return null;
  return (await res.json()) as BookingStatusSnapshot;
}

/**
 * Latest status of a booking, polled ~10 s while it is open, not final and the tab is visible
 * (P2-T08). `onChange` runs when the server's updatedAt moves on.
 */
export function useBookingStatus(id: string, initial: StatusSnapshot, onChange?: (next: BookingStatusSnapshot) => void) {
  const [latest, setLatest] = useState<StatusSnapshot>(initial);
  const { status, updatedAt } = initial;

  useEffect(() => {
    const poller = createStatusPoller({
      initial: { status, updatedAt },
      fetchStatus: () => fetchStatus(id),
      onChange: (next) => {
        setLatest(next);
        onChange?.(next);
      },
      doc: document,
    });
    return poller.stop;
    // A new server snapshot (after refresh) restarts polling from it.
  }, [id, status, updatedAt, onChange]);

  return latest;
}
