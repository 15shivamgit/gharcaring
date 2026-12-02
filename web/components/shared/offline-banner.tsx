"use client";

import { WifiOff } from "lucide-react";
import { useOffline } from "next/offline";

/** Global "you are offline" strip (guides/03 §11 screen states). */
export function OfflineBanner({ message }: { message: string }) {
  const isOffline = useOffline();
  if (!isOffline) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-ink px-4 py-2 text-sm text-white"
    >
      <WifiOff aria-hidden="true" className="size-4" />
      {message}
    </div>
  );
}
