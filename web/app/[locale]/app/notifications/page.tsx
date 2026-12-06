import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { NotificationCentre } from "@/components/notifications/notification-centre";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDictionary();
  return { title: t.alerts.title };
}

/** Alerts (P6-T04, FR-A-08, 08 §1.3): the customer's notifications. */
export default async function NotificationsPage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  return <NotificationCentre actor={session.actor} locale={locale} t={t} emptyBody={t.alerts.emptyCustomer} />;
}
