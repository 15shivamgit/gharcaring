import { getSession } from "@/lib/auth/session";
import { hasPermission, isStaff } from "@/lib/auth/permissions";
import { adminSearchAction } from "@/lib/actions/admin-search";
import type { Messages } from "@/lib/i18n/messages";
import { CommandCenter } from "@/components/admin/kit/command-center";
import { adminNavItems } from "./admin-nav";

/**
 * The header's search button, Ctrl/⌘+K palette and shortcuts (AC-T02), with the pages and
 * shortcuts this staff member's role allows. Reads the session, so it goes inside <Suspense>.
 */
export async function AdminCommand({ t, locale }: { t: Messages; locale: string }) {
  const session = await getSession();
  if (!isStaff(session?.actor)) return null;
  const actor = session!.actor;
  const base = `/${locale}/admin`;
  const pages = adminNavItems(t, locale)
    .filter((item) => item.ready && hasPermission(actor, item.permission))
    .map(({ label, href }) => ({ label, href }));
  return (
    <CommandCenter
      locale={locale}
      pages={pages}
      links={{
        dashboard: base,
        bookings: hasPermission(actor, "booking.view") ? `${base}/bookings` : undefined,
        newBooking: hasPermission(actor, "booking.create_assisted") ? `${base}/bookings/new` : undefined,
      }}
      search={adminSearchAction}
      labels={t.admin.kit}
      statusLabels={t.status}
    />
  );
}
