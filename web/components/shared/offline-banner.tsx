"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { WifiOff } from "lucide-react";
import { useOffline } from "next/offline";

/**
 * Global "you are offline" strip (guides/03 §11 screen states). Booking and job actions are
 * disabled meanwhile and this says why (P6-T08, 02 §8). When the connection comes back the page
 * refreshes, so what it shows is current again.
 */
export function OfflineBanner({ message }: { message: string }) {
  const isOffline = useOffline();
  const router = useRouter();
  const wasOffline = useRef(false);

  useEffect(() => {
    if (isOffline) wasOffline.current = true;
    else if (wasOffline.current) {
      wasOffline.current = false;
      router.refresh();
    }
  }, [isOffline, router]);

  if (!isOffline) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-ink px-4 py-2 text-sm text-white dark:bg-navy-900"
      data-testid="offline-banner"
    >
      <WifiOff aria-hidden="true" className="size-4 shrink-0" />
      {message}
    </div>
  );
}
