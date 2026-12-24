import Link from "next/link";
import {
  Banknote,
  ChartColumn,
  ClipboardList,
  Activity,
  FileLock,
  ScrollText,
  CreditCard,
  Gauge,
  Globe,
  Inbox,
  LayoutDashboard,
  MapPinned,
  MailCheck,
  MessageSquareWarning,
  Megaphone,
  Package,
  RotateCcw,
  Settings,
  ShieldCheck,
  Store,
  TicketPercent,
  CalendarCheck,
  TrafficCone,
  Users,
  Wrench,
  type LucideIcon,
  Map as MapIcon,
} from "lucide-react";
import { getSession } from "@/lib/auth/session";
import { hasPermission, type Permission } from "@/lib/auth/permissions";
import { countLeadsNeedingAttention } from "@/lib/data/admin-leads";
import { countDispatchQueue } from "@/lib/data/admin-dispatch";
import { countOpenComplaints } from "@/lib/data/complaints";
import { countWaitingRevisits } from "@/lib/data/warranty";
import { fmt } from "@/lib/i18n/format";
import type { Messages } from "@/lib/i18n/messages";

type Item = { href: string; label: string; Icon: LucideIcon; permission: Permission };

/** The sidebar items for a locale (09 §3; items light up phase by phase). */
export function adminNavItems(t: Messages, locale: string): Item[] {
  const base = `/${locale}/admin`;
  return [
    { href: base, label: t.admin.dashboard, Icon: LayoutDashboard, permission: "dashboard.view" },
    { href: `${base}/bookings`, label: t.admin.bookings, Icon: ClipboardList, permission: "booking.view" },
    { href: `${base}/dispatch`, label: t.admin.dispatch, Icon: TrafficCone, permission: "booking.assign" },
    { href: `${base}/live-map`, label: t.admin.liveMap, Icon: MapIcon, permission: "booking.assign" },
    { href: `${base}/revisits`, label: t.admin.revisits, Icon: RotateCcw, permission: "booking.view" },
    { href: `${base}/partners`, label: t.admin.partners, Icon: Wrench, permission: "partner.view" },
    { href: `${base}/quality`, label: t.admin.qualityNav, Icon: Gauge, permission: "partner.view" },
    { href: `${base}/customers`, label: t.admin.customers, Icon: Users, permission: "customer.view" },
    { href: `${base}/complaints`, label: t.admin.complaints, Icon: MessageSquareWarning, permission: "complaint.manage" },
    { href: `${base}/leads`, label: t.admin.leads, Icon: Inbox, permission: "lead.view" },
    { href: `${base}/subscribers`, label: t.admin.subscribers, Icon: MailCheck, permission: "subscriber.manage" },
    { href: `${base}/payments`, label: t.admin.payments, Icon: CreditCard, permission: "payment.view" },
    { href: `${base}/payouts`, label: t.admin.payouts, Icon: Banknote, permission: "payout.manage" },
    { href: `${base}/services`, label: t.admin.services, Icon: Package, permission: "catalog.edit" },
    { href: `${base}/coupons`, label: t.admin.couponsNav, Icon: TicketPercent, permission: "coupon.manage" },
    { href: `${base}/plans`, label: t.admin.plansNav, Icon: CalendarCheck, permission: "plan.manage" },
    { href: `${base}/stores`, label: t.admin.stores, Icon: Store, permission: "areas.edit" },
    { href: `${base}/areas`, label: t.admin.areas, Icon: MapPinned, permission: "areas.edit" },
    { href: `${base}/website`, label: t.admin.website, Icon: Globe, permission: "cms.edit" },
    { href: `${base}/communication`, label: t.admin.communication, Icon: Megaphone, permission: "comms.templates" },
    { href: `${base}/reports/funnel`, label: t.admin.reports, Icon: ChartColumn, permission: "reports.view" },
    { href: `${base}/staff`, label: t.admin.staff, Icon: ShieldCheck, permission: "staff.manage" },
    { href: `${base}/settings`, label: t.admin.settings, Icon: Settings, permission: "settings.edit" },
    { href: `${base}/audit`, label: t.admin.auditLog, Icon: ScrollText, permission: "audit.view" },
    { href: `${base}/privacy`, label: t.admin.privacyRequests, Icon: FileLock, permission: "privacy.requests" },
    { href: `${base}/health`, label: t.admin.health, Icon: Activity, permission: "settings.edit" },
  ];
}

/**
 * Only the menus this staff member's role can open (AC-T01, 09 §3). Reads the session, so it goes
 * inside <Suspense>; the pages check the permission again (requirePermission). Leads shows how many
 * need attention (AC-T23); Dispatch the queue's Unassigned + At risk (AC-T04); Complaints the open
 * ones (P8-T03); Warranty re-visits the ones waiting for staff (P8-T13).
 */
export async function AdminNav({ t, locale }: { t: Messages; locale: string }) {
  const session = await getSession();
  const items = adminNavItems(t, locale).filter((item) => hasPermission(session?.actor, item.permission));
  const [leadsDue, queue, complaintsOpen, revisitsDue] = session
    ? await Promise.all([
        countLeadsNeedingAttention(session.actor),
        countDispatchQueue(session.actor),
        countOpenComplaints(session.actor),
        countWaitingRevisits(session.actor),
      ])
    : [0, null, 0, 0];
  const dispatchDue = queue ? queue.unassigned + queue.atRisk : 0;
  return (
    <ul className="space-y-1" data-testid="admin-nav">
      {items.map(({ href, label, Icon }) => (
        <li key={href}>
          <Link href={href} className="flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm font-medium text-white hover:bg-white/10">
            <Icon aria-hidden="true" className="size-5" />
            {label}
            {href.endsWith("/leads") && leadsDue > 0 ? (
              <span className="ml-auto rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-on-accent" data-testid="leads-badge">
                <span aria-hidden="true">{leadsDue}</span>
                <span className="sr-only">{fmt(t.admin.leadsDue, { count: leadsDue })}</span>
              </span>
            ) : null}
            {href.endsWith("/complaints") && complaintsOpen > 0 ? (
              <span className="ml-auto rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-on-accent" data-testid="complaints-badge">
                <span aria-hidden="true">{complaintsOpen}</span>
                <span className="sr-only">{fmt(t.admin.complaintsDue, { count: complaintsOpen })}</span>
              </span>
            ) : null}
            {href.endsWith("/revisits") && revisitsDue > 0 ? (
              <span className="ml-auto rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-on-accent" data-testid="revisits-badge">
                <span aria-hidden="true">{revisitsDue}</span>
                <span className="sr-only">{fmt(t.admin.revisitsDue, { count: revisitsDue })}</span>
              </span>
            ) : null}
            {href.endsWith("/dispatch") && dispatchDue > 0 ? (
              <span className="ml-auto rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-on-accent" data-testid="dispatch-badge">
                <span aria-hidden="true">{dispatchDue}</span>
                <span className="sr-only">{fmt(t.admin.dispatchDue, { count: dispatchDue })}</span>
              </span>
            ) : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}
