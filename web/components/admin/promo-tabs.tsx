import Link from "next/link";
import type { Messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils/cn";

export type PromoTab = "banners" | "announcement" | "popups";

const TABS: { key: PromoTab; path: string }[] = [
  { key: "banners", path: "" },
  { key: "announcement", path: "/announcement" },
  { key: "popups", path: "/popups" },
];

/** Website → Banners' own tabs (AC-T13, AC-T22): Banners · Announcement bar · Popups. */
export function PromoTabs({ base, current, t }: { base: string; current: PromoTab; t: Messages["admin"]["promoTabs"] }) {
  return (
    <nav aria-label={t.label} className="flex flex-wrap gap-2">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={`${base}${tab.path}`}
          aria-current={tab.key === current ? "page" : undefined}
          className={cn(
            "rounded-full border px-3 py-1.5 text-sm font-semibold",
            tab.key === current ? "border-navy-700 bg-navy-700 text-on-strong" : "border-border bg-surface text-ink-muted hover:text-ink",
          )}
        >
          {t[tab.key]}
        </Link>
      ))}
    </nav>
  );
}
