import Link from "next/link";
import { ClipboardList, LayoutDashboard, TrafficCone, type LucideIcon } from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { hasPermission, isStaff, type Permission } from "@/lib/auth/permissions";
import type { Messages } from "@/lib/i18n/messages";
import { AdminMoreButton } from "./admin-more-button";

/**
 * Phones and tablets (AC-T03, 09 §4 mobile): Dashboard · Bookings · Dispatch · More, the ones this
 * role may open. Reads the session, so it goes inside <Suspense>. The layout hides it on pages
 * with their own bottom buttons (`data-own-bottom-bar`).
 */
export async function AdminBottomBar({ t, locale, menuId }: { t: Messages; locale: string; menuId: string }) {
  const session = await getSession();
  if (!session || !isStaff(session.actor)) return null;
  const base = `/${locale}/admin`;
  const items: { href: string; label: string; Icon: LucideIcon; permission: Permission }[] = [
    { href: base, label: t.admin.dashboard, Icon: LayoutDashboard, permission: "dashboard.view" },
    { href: `${base}/bookings`, label: t.admin.bookings, Icon: ClipboardList, permission: "booking.view" },
    { href: `${base}/dispatch`, label: t.admin.dispatch, Icon: TrafficCone, permission: "booking.assign" },
  ];
  return (
    <nav aria-label={t.admin.quickMenu} className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface group-has-data-own-bottom-bar/admin:hidden lg:hidden" data-testid="admin-bottom-bar">
      <ul className="flex">
        {items
          .filter((item) => hasPermission(session.actor, item.permission))
          .map(({ href, label, Icon }) => (
            <li key={href} className="flex flex-1">
              <Link href={href} className="flex flex-1 flex-col items-center gap-0.5 py-2 text-xs font-medium text-ink-muted hover:text-navy-700">
                <Icon aria-hidden="true" className="size-5" />
                {label}
              </Link>
            </li>
          ))}
        <li className="flex flex-1">
          <AdminMoreButton label={t.admin.more} menuId={menuId} />
        </li>
      </ul>
    </nav>
  );
}
