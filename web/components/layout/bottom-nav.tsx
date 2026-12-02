"use client";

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

const ICONS = {
  home: House,
  bookings: ClipboardList,
  alerts: Bell,
  profile: User,
  jobs: BriefcaseBusiness,
  earnings: Wallet,
} satisfies Record<string, LucideIcon>;

export type BottomNavItem = { href: string; label: string; icon: keyof typeof ICONS; exact?: boolean };

/** Mobile bottom navigation (64 px, icon + label, safe-area aware). */
export function BottomNav({ items, label }: { items: BottomNavItem[]; label: string }) {
  const pathname = usePathname() ?? "";

  return (
    <nav
      aria-label={label}
      className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface md:static md:border-t-0 md:bg-transparent"
    >
      <ul className="mx-auto flex h-16 max-w-xl items-stretch justify-around md:h-auto md:justify-start md:gap-2">
        {items.map((item) => {
          const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
          const Icon = ICONS[item.icon];
          return (
            <li key={item.href} className="flex flex-1 md:flex-none">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-1 flex-col items-center justify-center gap-0.5 text-xs font-medium md:flex-row md:gap-2 md:rounded-[10px] md:px-4 md:py-2 md:text-sm",
                  active ? "text-navy-700" : "text-ink-muted hover:text-navy-700",
                  active && "md:bg-navy-50",
                )}
              >
                <Icon aria-hidden="true" className={cn("size-6 md:size-5", active && "stroke-[2.4]")} />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
