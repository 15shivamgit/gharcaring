"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { currentColorMode, setColorMode } from "@/lib/brand/color-mode";
import { cn } from "@/lib/utils/cn";

function subscribe(onChange: () => void): () => void {
  // The head script also switches with the phone's setting: watch the class itself.
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
const isDarkNow = () => currentColorMode(document.documentElement) === "dark";

/**
 * Light / dark switch (guides/03 §2.1) for the headers: a toggle button whose icon shows what a tap
 * gives (moon in light, sun in dark). Before hydration the icon follows the `dark` class via CSS.
 */
export function ColorModeToggle({ label, className }: { label: string; className?: string }) {
  const dark = useSyncExternalStore(subscribe, isDarkNow, () => false);
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={dark}
      title={label}
      onClick={() => setColorMode(isDarkNow() ? "light" : "dark")}
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-[10px] border border-border bg-surface text-navy-700 transition-colors hover:bg-navy-50",
        className,
      )}
    >
      <Moon aria-hidden="true" className="size-5 dark:hidden" />
      <Sun aria-hidden="true" className="hidden size-5 dark:block" />
    </button>
  );
}
