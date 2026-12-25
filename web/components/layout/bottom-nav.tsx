"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  BriefcaseBusiness,
  ClipboardList,
  House,
  User,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { fmt } from "@/lib/i18n/format";
import { badgeText } from "@/lib/notifications/centre";
import { useUnreadCount } from "@/lib/hooks/use-unread-count";

const ICONS = {
  home: House,
  bookings: ClipboardList,
  alerts: Bell,
  profile: User,
  jobs: BriefcaseBusiness,
  earnings: Wallet,
} satisfies Record<string, LucideIcon>;

export type BottomNavItem = {
  href: string;
  label: string;
  icon: keyof typeof ICONS;
  exact?: boolean;
  /** Other path prefixes that belong to this tab (e.g. addresses under Profile). */
  also?: string[];
  /**
   * Shows the unread notifications badge (P6-T04); the text read out with it, e.g. "{count} unread".
   */
  badge?: string;
};

type NavProps = { items: BottomNavItem[]; label: string };

/**
 * The app tabs: on phones the bottom bar (64 px, icon + label, safe-area aware); from 768 px a
 * segmented group in the top bar (AppTopBar `nav`), icons only until 1024 px.
 * The active tab comes from the path, which is request data on routes with unknown params, so
 * it sits inside <Suspense> (cacheComponents); the prerendered fallback has no active tab.
 * A tab with `badge` (Alerts) shows the unread count, polled while the app is visible (P6-T04).
 */
export function BottomNav(props: NavProps) {
  return (
    <Suspense fallback={<Nav {...props} pathname="" />}>
      <NavWithPath {...props} />
    </Suspense>
  );
}

/** The empty bar shown while the items are worked out on the server (the partner app, P3-T15). */
export function BottomNavPlaceholder({ label }: { label: string }) {
  return (
    <nav aria-label={label} aria-busy="true" className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface md:static md:border-t-0 md:bg-transparent md:pb-0">
      <ul className="mx-auto h-16 max-w-xl md:h-11 md:w-60 md:rounded-(--radius-lg) md:bg-bg" />
    </nav>
  );
}

function NavWithPath(props: NavProps) {
  return <Nav {...props} pathname={usePathname() ?? ""} />;
}

function isActive(item: BottomNavItem, pathname: string): boolean {
  if (!pathname) return false;
  if (item.exact ? pathname === item.href : pathname.startsWith(item.href)) return true;
  return (item.also ?? []).some((prefix) => pathname.startsWith(prefix));
}

function Nav({ items, label, pathname }: NavProps & { pathname: string }) {
  const unread = useUnreadCount(items.some((item) => item.badge));
  const badge = unread === null ? null : badgeText(unread);
  return (
    <nav
      aria-label={label}
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface md:static md:border-t-0 md:bg-transparent md:pb-0"
    >
      <ul className="mx-auto flex h-16 max-w-xl items-stretch justify-around md:h-auto md:gap-1 md:rounded-(--radius-lg) md:border md:border-border md:bg-bg md:p-1">
        {items.map((item) => {
          const active = isActive(item, pathname);
          const Icon = ICONS[item.icon];
          return (
            <li key={item.href} className="flex flex-1 md:flex-none">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium md:min-h-9 md:min-w-11 md:flex-row md:gap-1.5 md:rounded-md md:px-3 md:text-sm md:font-semibold lg:px-3.5",
                  active
                    ? "text-navy-700 md:bg-navy-700 md:text-on-strong"
                    : "text-ink-muted hover:text-navy-700 md:hover:bg-navy-50",
                )}
              >
                <span className="relative">
                  <Icon aria-hidden="true" className={cn("size-6 md:size-5", active && "stroke-[2.4] md:stroke-2")} />
                  {item.badge && badge ? (
                    <span
                      aria-hidden="true"
                      data-testid="unread-badge"
                      className="absolute -top-1.5 left-3.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs leading-none font-bold text-on-strong ring-2 ring-surface md:left-3 md:h-4 md:min-w-4 md:text-[0.625rem] md:ring-1"
                    >
                      {badge}
                    </span>
                  ) : null}
                </span>
                <span className={cn("md:sr-only lg:not-sr-only", item.badge && badge && "lg:pl-1.5")}>{item.label}</span>
                {/* With a badge the name says the count too ("Alerts, 3 unread"), after the visible label so
                    the name starts with what is on screen (WCAG 2.5.3, P8-T11). */}
                {item.badge && badge ? <span className="sr-only">, {fmt(item.badge, { count: unread ?? 0 })}</span> : null}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
