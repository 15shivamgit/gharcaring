import { Suspense } from "react";
import type { Messages } from "@/lib/i18n/messages";
import { isInHouseTechnician } from "@/lib/mechanics/partner-routing";
import { BottomNav, BottomNavPlaceholder } from "@/components/layout/bottom-nav";

/**
 * The partner app's bottom nav: Home · Jobs · Alerts · Earnings · Profile; Alerts shows the unread
 * count (P6-T04). In-house technicians (salaried, ADR-028, P3-T15) have no Earnings tab. Who is
 * signed in is request data, so the items stream in behind an empty bar.
 */
export function PartnerNav({ base, t, unreadCount }: { base: string; t: Messages["nav"]; unreadCount: string }) {
  return (
    <Suspense fallback={<BottomNavPlaceholder label={t.appNav} />}>
      <Items base={base} t={t} unreadCount={unreadCount} />
    </Suspense>
  );
}

async function Items({ base, t, unreadCount }: { base: string; t: Messages["nav"]; unreadCount: string }) {
  const inHouse = await isInHouseTechnician();
  return (
    <BottomNav
      label={t.appNav}
      items={[
        { href: base, label: t.home, icon: "home", exact: true },
        { href: `${base}/jobs`, label: t.jobs, icon: "jobs" },
        { href: `${base}/notifications`, label: t.alerts, icon: "alerts", badge: unreadCount },
        ...(inHouse ? [] : [{ href: `${base}/earnings`, label: t.earnings, icon: "earnings" as const }]),
        { href: `${base}/profile`, label: t.profile, icon: "profile" },
      ]}
    />
  );
}
