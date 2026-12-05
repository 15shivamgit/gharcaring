"use client";

import { useMemo, useSyncExternalStore } from "react";
import { parseStartCodes, readStartCodesRaw } from "@/lib/booking/start-codes";
import { fmt } from "@/lib/i18n/format";
import { OtpDisplay } from "./otp-display";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/**
 * On the offline page: the start codes saved on this phone (P3-T11, 06 §9), so the customer can
 * still read one out to the technician without a network. Nothing on the server or when none.
 */
export function OfflineStartCodes({ title, help, forLabel, saved }: { title: string; help: string; forLabel: string; saved: string }) {
  const raw = useSyncExternalStore(subscribe, readStartCodesRaw, () => null);
  const codes = useMemo(() => parseStartCodes(raw), [raw]);
  if (codes.length === 0) return null;
  return (
    <div className="w-full max-w-sm space-y-3 text-left" data-testid="offline-start-codes">
      {codes.map((s) => (
        <div key={s.bookingId} className="space-y-1">
          <p className="text-sm font-medium">{fmt(forLabel, { service: s.service, code: s.bookingCode })}</p>
          <OtpDisplay code={s.code} title={title} help={help} id={`otp-title-${s.bookingId}`} />
        </div>
      ))}
      <p className="text-xs text-ink-muted">{saved}</p>
    </div>
  );
}
