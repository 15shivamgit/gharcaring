import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { Ban, Phone, Wrench } from "lucide-react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { getAllSettings } from "@/lib/data/settings";
import { formatPhoneDisplay, supportContactFrom, telHref } from "@/lib/support/links";
import { fmt } from "@/lib/i18n/format";
import { buttonVariants } from "@/components/ui/button";
import { WizardExitTracker } from "@/components/booking/step-viewed";
import { bannerCityFor } from "@/lib/data/banners";
import { BannerSlot } from "@/components/layout/banner-slot";

/** Booking wizard shell: stays mounted across steps 1–3 so leaving the wizard can be counted (P2-T15). */
export default function BookWizardLayout({ children }: LayoutProps<"/[locale]/app/book/[service]">) {
  return (
    <>
      <WizardExitTracker />
      <Suspense fallback={null}>
        <BlockedGate>{children}</BlockedGate>
      </Suspense>
    </>
  );
}

/**
 * A blocked customer (AC-T05, 09 §6.2) gets an explanation and the support number instead of the
 * wizard; createBooking refuses them anyway (CUSTOMER_BLOCKED). So does everyone while maintenance
 * mode is on (AC-T07, BOOKINGS_PAUSED), with the staff's message. Read uncached, like createBooking:
 * a prerendered shell kept on disk across a server restart may hold an old cached value (09 §6.8).
 */
async function BlockedGate({ children }: { children: ReactNode }) {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const session = await requireRole("customer", locale);
  // Both after the session (keeps the build away from the DB), in one round trip (P8-T06).
  const [settings, city] = await Promise.all([getAllSettings(), bannerCityFor(session.actor)]);
  const support = supportContactFrom(settings);
  const maintenance = settings.maintenance_mode ? settings.maintenance_message : null;
  if (maintenance) {
    return (
      <section role="alert" className="space-y-4 rounded-(--radius-lg) border border-amber-800/30 bg-amber-100 p-5" data-testid="booking-paused">
        <h1 className="flex items-center gap-2 text-lg font-bold text-amber-800">
          <Wrench aria-hidden="true" className="size-5 shrink-0" />
          {t.book.pausedTitle}
        </h1>
        <p className="text-sm text-ink" lang={locale}>
          {maintenance[locale]}
        </p>
        <Link href={`/${locale}/app`} className="inline-flex text-sm font-semibold text-navy-700 hover:underline">
          {t.book.blockedHome}
        </Link>
      </section>
    );
  }
  if (!session.profile.isBlocked) {
    return (
      <>
        <BannerSlot placement="booking_flow" city={city} className="mb-4" />
        {children}
      </>
    );
  }

  return (
    <section role="alert" className="space-y-4 rounded-(--radius-lg) border border-red-600/30 bg-red-50 p-5" data-testid="booking-blocked">
      <h1 className="flex items-center gap-2 text-lg font-bold text-red-600">
        <Ban aria-hidden="true" className="size-5 shrink-0" />
        {t.book.blockedTitle}
      </h1>
      <p className="text-sm text-ink">{t.book.blockedBody}</p>
      {support.phone ? (
        <a href={telHref(support.phone)} className={buttonVariants({ block: true })}>
          <Phone aria-hidden="true" />
          {fmt(t.book.blockedCall, { phone: formatPhoneDisplay(support.phone) })}
        </a>
      ) : null}
      <Link href={`/${locale}/app`} className="inline-flex text-sm font-semibold text-navy-700 hover:underline">
        {t.book.blockedHome}
      </Link>
    </section>
  );
}
