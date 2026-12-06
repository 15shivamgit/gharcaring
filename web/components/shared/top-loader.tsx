"use client";

import { useEffect, useState } from "react";
import { createTopLoader, isNavigationClick } from "@/lib/navigation/top-loader";
import { cn } from "@/lib/utils/cn";

/**
 * The loading bar at the top of every screen (P6-T12, guides/03 §6). A tap on a link to another
 * page of this site starts it (capture phase: Next's <Link> cancels the click's default before
 * it bubbles); the router writing the new URL into history (push / replace) or back/forward
 * finishes it. Nothing shows for page changes faster than 150 ms.
 */
export function TopLoader() {
  const [value, setValue] = useState<number | null>(null);

  useEffect(() => {
    const loader = createTopLoader(setValue);
    const history = window.history;
    const { pushState, replaceState } = history;

    const onClick = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (anchor instanceof HTMLAnchorElement && isNavigationClick(event, anchor, window.location)) loader.start();
    };
    const onPopState = () => loader.done();
    history.pushState = function (...args: Parameters<History["pushState"]>) {
      loader.done();
      return pushState.apply(this, args);
    };
    history.replaceState = function (...args: Parameters<History["replaceState"]>) {
      loader.done();
      return replaceState.apply(this, args);
    };
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPopState);

    return () => {
      history.pushState = pushState;
      history.replaceState = replaceState;
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPopState);
      loader.dispose();
    };
  }, []);

  if (value === null) return null;
  return (
    <div aria-hidden="true" data-testid="top-loader" className="pointer-events-none fixed inset-x-0 top-0 z-70 h-0.75">
      <div
        className={cn(
          "h-full bg-orange-500 transition-[width,opacity] duration-200 ease-out motion-reduce:transition-none",
          value >= 1 && "opacity-0",
        )}
        style={{ width: `${value * 100}%` }}
      />
    </div>
  );
}
