import Link from "next/link";
import type { Messages } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils/cn";

export type WebsiteTab = "home" | "slides" | "pages" | "faqs" | "testimonials" | "seo" | "banners" | "menus" | "redirects" | "theme" | "settings" | "media";

const TABS: { key: WebsiteTab; path: string }[] = [
  { key: "home", path: "/home" },
  { key: "slides", path: "/slides" },
  { key: "pages", path: "/pages" },
  { key: "faqs", path: "/faqs" },
  { key: "testimonials", path: "/testimonials" },
  { key: "seo", path: "/seo" },
  { key: "banners", path: "/banners" },
  { key: "menus", path: "/menus" },
  { key: "redirects", path: "/redirects" },
  { key: "theme", path: "/theme" },
  { key: "settings", path: "/settings" },
  { key: "media", path: "/media" },
];

/** The Website tabs (AC-T10 – AC-T21, AC-T14, 09 §7): Home page · Hero slides · Pages · FAQs · Testimonials · SEO & city pages · Banners · Menus · Redirects · Theme · Site settings · Media library (all `cms.edit`). */
export function WebsiteTabs({ base, current, t }: { base: string; current: WebsiteTab; t: Messages["admin"]["websiteTabs"] }) {
  return (
    <nav aria-label={t.label} className="flex gap-1 overflow-x-auto border-b border-border lg:flex-wrap lg:border-b-0">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={`${base}${tab.path}`}
          aria-current={tab.key === current ? "page" : undefined}
          className={cn(
            "-mb-px border-b-2 px-4 py-2 text-sm font-semibold whitespace-nowrap lg:mb-0 lg:rounded-md lg:border-b-0 lg:px-3",
            tab.key === current ? "border-navy-700 text-navy-700 lg:bg-navy-50" : "border-transparent text-ink-muted hover:text-ink lg:hover:bg-navy-50",
          )}
        >
          {t[tab.key]}
        </Link>
      ))}
    </nav>
  );
}
