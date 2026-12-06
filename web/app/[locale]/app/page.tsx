import { Suspense } from "react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { getDefaultAddress } from "@/lib/data/addresses";
import { getActiveBookingForCustomer } from "@/lib/data/bookings";
import { getCatalog } from "@/lib/catalog/cached";
import { featuredServices } from "@/lib/catalog/model";
import { ServiceGrid, ServiceGridSkeleton } from "@/components/marketing/service-grid";
import { FeaturedServices } from "@/components/customer/featured-services";
import { ActiveBookingCard } from "@/components/customer/active-booking-card";
import { HomeHeader, HomeHeaderSkeleton } from "@/components/customer/home-header";
import { PushCard } from "@/components/push/push-card";
import { vapidPublicKey } from "@/lib/push/vapid";

type Props = { t: Messages; locale: Locale };

/** Customer home (P2-T04, FR-C-01/24): greeting, address chip, open booking, featured + all services. */
export default async function CustomerHomePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-6">
      <Suspense fallback={<HomeHeaderSkeleton />}>
        <Header t={t} locale={locale} />
      </Suspense>
      <Suspense fallback={null}>
        <ActiveBooking t={t} locale={locale} />
      </Suspense>
      <Suspense
        fallback={
          <section>
            <h2 className="mb-3 text-lg font-semibold">{t.home.servicesTitle}</h2>
            <ServiceGridSkeleton />
          </section>
        }
      >
        <Catalog t={t} locale={locale} />
      </Suspense>
    </div>
  );
}

async function Header({ t, locale }: Props) {
  const session = await requireRole("customer", locale);
  const address = await getDefaultAddress(session.actor);
  return <HomeHeader name={session.profile.fullName} address={address} t={t} locale={locale} />;
}

async function ActiveBooking({ t, locale }: Props) {
  const session = await requireRole("customer", locale);
  const booking = await getActiveBookingForCustomer(session.actor);
  if (!booking) return null;
  const publicKey = vapidPublicKey();
  return (
    <>
      <ActiveBookingCard booking={booking} t={t} locale={locale} />
      {/* After the first booking: updates even with the app closed (P6-T02). */}
      {publicKey ? <PushCard publicKey={publicKey} app="customer" userId={session.actor.userId} appName={t.common.appName} t={t.push} /> : null}
    </>
  );
}

async function Catalog({ t, locale }: Props) {
  const services = await getCatalog();
  return (
    <>
      <FeaturedServices services={featuredServices(services)} t={t} locale={locale} linkTo="app/book" />
      <section>
        <h2 className="mb-3 text-lg font-semibold">{t.home.servicesTitle}</h2>
        <ServiceGrid services={services} t={t} locale={locale} linkTo="app/book" />
      </section>
    </>
  );
}
