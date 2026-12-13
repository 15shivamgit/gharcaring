import Link from "next/link";
import type { Messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils/cn";

export type WebsiteTab = "home" | "pages" | "settings" | "media";

const TABS: { key: WebsiteTab; path: string }[] = [
  { key: "home", path: "/home" },
  { key: "pages", path: "/pages" },
  { key: "settings", path: "/settings" },
  { key: "media", path: "/media" },
];

/** The Website tabs (AC-T10, AC-T11, 09 §7): Home page · Pages · Site settings · Media library (all `cms.edit`). */
export function WebsiteTabs({ base, current, t }: { base: string; current: WebsiteTab; t: Messages["admin"]["websiteTabs"] }) {
  return (
    <nav aria-label={t.label} className="flex gap-1 overflow-x-auto border-b border-border">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={`${base}${tab.path}`}
          aria-current={tab.key === current ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-4 py-2 text-sm font-semibold whitespace-nowrap",
            tab.key === current ? "border-navy-700 text-navy-700" : "border-transparent text-ink-muted hover:text-ink",
          )}
        >
          {t[tab.key]}
        </Link>
      ))}
    </nav>
  );
}
