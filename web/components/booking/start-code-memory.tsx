"use client";

import { useEffect } from "react";
import { forgetStartCode, saveStartCode } from "@/lib/booking/start-codes";

/**
 * Keeps the booking's start code on the phone while the page shows it, and forgets it once the
 * page doesn't (job started, cancelled…), for the offline page (P3-T11, 06 §9). Renders nothing.
 */
export function StartCodeMemory({ bookingId, bookingCode, service, code }: { bookingId: string; bookingCode: string; service: string; code: string | null }) {
  useEffect(() => {
    if (code) saveStartCode({ bookingId, bookingCode, service, code });
    else forgetStartCode(bookingId);
  }, [bookingId, bookingCode, service, code]);
  return null;
}
