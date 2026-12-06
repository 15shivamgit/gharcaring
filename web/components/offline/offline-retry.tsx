"use client";

import { useEffect, type MouseEvent } from "react";
import { RotateCw } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { onOfflinePage, openPage, reloadPage } from "./page-nav";

/**
 * "Try again" on the offline page (P6-T08, 08 §1.1). The service worker shows this page in place
 * of one that couldn't load, so trying again reloads the page that was asked for; on `/offline`
 * itself it opens `homeHref`. Once the connection is back it does that by itself. Without
 * JavaScript it is a plain link to `homeHref`.
 */
function tryAgain(homeHref: string) {
  if (onOfflinePage()) openPage(homeHref);
  else reloadPage();
}

export function OfflineRetry({ label, homeHref }: { label: string; homeHref: string }) {
  useEffect(() => {
    const back = () => tryAgain(homeHref);
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [homeHref]);

  function retry(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    tryAgain(homeHref);
  }

  return (
    <a href={homeHref} onClick={retry} className={buttonVariants({ variant: "primary" })} data-testid="offline-retry">
      <RotateCw aria-hidden="true" />
      {label}
    </a>
  );
}
