"use client";

import { Menu } from "lucide-react";

/** The bottom bar's "More" (AC-T03, 09 §4 mobile): opens the header's menu instead of drawing a second one. */
export function AdminMoreButton({ label, menuId }: { label: string; menuId: string }) {
  return (
    <button
      type="button"
      className="flex flex-1 flex-col items-center gap-0.5 py-2 text-xs font-medium text-ink-muted hover:text-navy-700"
      aria-controls={menuId}
      onClick={() => {
        const menu = document.getElementById(menuId);
        if (!(menu instanceof HTMLDetailsElement)) return;
        menu.open = true;
        menu.querySelector("summary")?.focus();
      }}
    >
      <Menu aria-hidden="true" className="size-5" />
      {label}
    </button>
  );
}
