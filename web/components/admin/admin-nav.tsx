import Link from "next/link";
import {
  ClipboardList,
  Globe,
  LayoutDashboard,
  Megaphone,
  Package,
  Settings,
  ShieldCheck,
  Store,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import type { Messages } from "@/lib/i18n/messages";

type Item = { href: string; label: string; Icon: LucideIcon; permission: Permission; ready: boolean };

/** The sidebar items for a locale (09 §3; items light up phase by phase). */
export function adminNavItems(t: Messages, locale: string): Item[] {
  const base = `/${locale}/admin`;
  return [
    { href: base, label: t.admin.dashboard, Icon: LayoutDashboard, permission: "dashboard.view", ready: true },
    { href: `${base}/bookings`, label: t.admin.bookings, Icon: ClipboardList, permission: "booking.view", ready: true },
    { href: `${base}/partners`, label: t.admin.partners, Icon: Wrench, permission: "partner.view", ready: true },
    { href: `${base}/customers`, label: t.admin.customers, Icon: Users, permission: "customer.view", ready: false },
    { href: `${base}/services`, label: t.admin.services, Icon: Package, permission: "catalog.edit", ready: true },
    { href: `${base}/stores`, label: t.admin.stores, Icon: Store, permission: "areas.edit", ready: true },
    { href: `${base}/website`, label: t.admin.website, Icon: Globe, permission: "cms.edit", ready: false },
    { href: `${base}/communication`, label: t.admin.communication, Icon: Megaphone, permission: "comms.templates", ready: false },
    { href: `${base}/staff`, label: t.admin.staff, Icon: ShieldCheck, permission: "staff.manage", ready: false },
    { href: `${base}/settings`, label: t.admin.settings, Icon: Settings, permission: "settings.edit", ready: true },
  ];
}

/**
 * Only the menus this staff member's role can open (AC-T01, 09 §3). Reads the session, so it goes
 * inside <Suspense>; the pages check the permission again (requirePermission).
 */
export async function AdminNav({ t, locale }: { t: Messages; locale: string }) {
  const session = await getSession();
  const items = adminNavItems(t, locale).filter((item) => hasPermission(session?.actor, item.permission));
  return (
    <ul className="space-y-1" data-testid="admin-nav">
      {items.map(({ href, label, Icon, ready }) => (
        <li key={href}>
          {ready ? (
            <Link href={href} className="flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm font-medium text-white hover:bg-white/10">
              <Icon aria-hidden="true" className="size-5" />
              {label}
            </Link>
          ) : (
            <span className="flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm text-[#9fb3c8]">
              <Icon aria-hidden="true" className="size-5" />
              {label}
              <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase">{t.common.comingSoon}</span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
