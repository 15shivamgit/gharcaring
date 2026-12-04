"use client";

import { Suspense, useEffect } from "react";
import { usePathname } from "next/navigation";
import { track } from "@/lib/analytics/track";
import { entrySource } from "@/lib/analytics/source";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Record ids become ":id", so detail pages group together and nothing identifying is stored. */
export function analyticsPath(pathname: string): string {
  return pathname.replace(UUID, ":id");
}

/** Sends one `page_view` per route change (path only, never the query string), with the entry source. */
function Tracker() {
  const pathname = usePathname();
  useEffect(() => {
    if (!pathname) return;
    track("page_view", {
      path: analyticsPath(pathname),
      locale: pathname.split("/")[1] ?? "",
      standalone: window.matchMedia("(display-mode: standalone)").matches,
      // The first page of the session fixes the entry source (P2-T15).
      source: entrySource(),
    });
  }, [pathname]);
  return null;
}

export function PageViewTracker() {
  return (
    <Suspense fallback={null}>
      <Tracker />
    </Suspense>
  );
}
