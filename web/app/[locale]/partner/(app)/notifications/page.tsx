import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireApprovedPartner } from "@/lib/mechanics/partner-routing";
import { NotificationCentre } from "@/components/notifications/notification-centre";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.alerts.title };
}

/** Alerts (P6-T04, 08 §1.4): the partner's notifications — new jobs, changes to their jobs, set offline. */
export default async function PartnerNotificationsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireApprovedPartner(locale); // the layout checks too, but not on client-side moves
  return <NotificationCentre actor={session.actor} locale={locale} t={t} emptyBody={t.alerts.emptyPartner} />;
}
