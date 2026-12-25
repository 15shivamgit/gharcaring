import { Suspense, cache } from "react";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { requireRole } from "@/lib/auth/guards";
import { getDefaultAddress } from "@/lib/data/addresses";
import { getActiveBookingForCustomer } from "@/lib/data/bookings";
import { getRatePrompt } from "@/lib/data/reviews";
import { fmt } from "@/lib/i18n/format";
import { getCatalog } from "@/lib/catalog/cached";
import { featuredServices } from "@/lib/catalog/model";
import { ServiceGrid, ServiceGridSkeleton } from "@/components/marketing/service-grid";
import { FeaturedServices } from "@/components/customer/featured-services";
import { ActiveBookingCard } from "@/components/customer/active-booking-card";
import { HOME_SERVICES_ID, HomeHeader, HomeHeaderSkeleton } from "@/components/customer/home-header";
import { PushCard } from "@/components/push/push-card";
import { RatePromptCard } from "@/components/reviews/rate-prompt-card";
import { RememberBookings } from "@/components/offline/remember-bookings";
import { snapshotOf } from "@/lib/offline/bookings";
import { vapidPublicKey } from "@/lib/push/vapid";
import { bannerCityFor } from "@/lib/data/banners";
import { BannerSlot } from "@/components/layout/banner-slot";
import { PopupSlot } from "@/components/layout/popup-slot";
import { getActivePlans } from "@/lib/plans/cached";
import { PlansHomeCard } from "@/components/plans/plans-home-card";

type Props = { t: Messages; locale: Locale };

/** ActiveBooking and PushPrompt both ask: one query per request. */
const activeBookingOf = cache(getActiveBookingForCustomer);

/**
 * Customer home (P2-T04, FR-C-01/24): greeting, address chip, open booking, "How was your visit?"
 * for a recent unrated visit (P6-T07), featured + all services. The open booking is kept on the
 * phone for the offline page (P6-T08).
 */
export default async function CustomerHomePage() {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <div className="space-y-4 md:space-y-6">
      {/* Greeting + search, and the "In season" card beside it from 1024 px (the owner's Stitch mock, 08 §1.3). */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch md:gap-6">
        <Suspense fallback={<HomeHeaderSkeleton />}>
          <Header t={t} locale={locale} />
        </Suspense>
        <Suspense fallback={null}>
          <InSeason t={t} locale={locale} />
        </Suspense>
      </div>
      <Suspense fallback={null}>
        <AppBanner locale={locale} />
      </Suspense>
      <Suspense fallback={null}>
        <ActiveBooking t={t} locale={locale} />
      </Suspense>
      <Suspense fallback={null}>
        <RatePrompt t={t} locale={locale} />
      </Suspense>
      <Suspense fallback={null}>
        <Plans t={t} locale={locale} />
      </Suspense>
      <Suspense
        fallback={
          <section>
            <h2 className="mb-3 font-heading text-xl font-bold md:text-2xl">{t.home.servicesTitle}</h2>
            <ServiceGridSkeleton />
          </section>
        }
      >
        <Catalog t={t} locale={locale} />
      </Suspense>
      {/* Last: it shows only after the browser checks, so nothing above it moves (CLS, P8-T06). */}
      <Suspense fallback={null}>
        <PushPrompt t={t} locale={locale} />
      </Suspense>
    </div>
  );
}

async function Header({ t, locale }: Props) {
  const session = await requireRole("customer", locale);
  const address = await getDefaultAddress(session.actor);
  return <HomeHeader name={session.profile.fullName} address={address} t={t} locale={locale} />;
}

/** A staff banner for this customer's city (AC-T13). */
async function AppBanner({ locale }: { locale: Locale }) {
  const session = await requireRole("customer", locale);
  const city = await bannerCityFor(session.actor);
  return (
    <>
      <BannerSlot placement="app_home" city={city} />
      {/* AC-T22: the customers' popup lives only on this screen. */}
      <PopupSlot audience="customers" city={city} />
    </>
  );
}

async function ActiveBooking({ t, locale }: Props) {
  const session = await requireRole("customer", locale);
  const booking = await activeBookingOf(session.actor);
  // No open booking means none is active: the phone's copy can drop its active ones.
  const remember = <RememberBookings owner={session.actor.userId} bookings={booking ? [snapshotOf(booking)] : []} complete={!booking} />;
  if (!booking) return remember;
  return (
    <>
      {remember}
      <ActiveBookingCard booking={booking} t={t} locale={locale} />
    </>
  );
}

/** With an open booking: updates even with the app closed (P6-T02). */
async function PushPrompt({ t, locale }: Props) {
  const session = await requireRole("customer", locale);
  const publicKey = vapidPublicKey();
  if (!publicKey || !(await activeBookingOf(session.actor))) return null;
  return <PushCard publicKey={publicKey} app="customer" userId={session.actor.userId} appName={t.common.appName} t={t.push} />;
}

async function RatePrompt({ t, locale }: Props) {
  const session = await requireRole("customer", locale);
  const visit = await getRatePrompt(session.actor);
  if (!visit) return null;
  const service = locale === "hi" ? visit.category.nameHi : visit.category.nameEn;
  return (
    <RatePromptCard
      bookingId={visit.bookingId}
      title={t.reviews.cardTitle}
      body={visit.mechanicName ? fmt(t.reviews.cardBody, { name: visit.mechanicName, service }) : fmt(t.reviews.cardBodyNoName, { service })}
      rateHref={`/${locale}/app/bookings/${visit.bookingId}/review`}
      rateLabel={t.reviews.rateNow}
      notNowLabel={t.reviews.notNow}
    />
  );
}

/** Care plans (P9-T08), only while one is on sale. */
async function Plans({ t, locale }: Props) {
  const plans = await getActivePlans();
  if (plans.length === 0) return null;
  const from = Math.min(...plans.map((p) => p.pricePaise));
  return <PlansHomeCard href={`/${locale}/app/plans`} fromPaise={from} locale={locale} t={t.plans} />;
}

async function InSeason({ t, locale }: Props) {
  const services = await getCatalog();
  return <FeaturedServices services={featuredServices(services)} t={t} locale={locale} linkTo="app/book" />;
}

async function Catalog({ t, locale }: Props) {
  const services = await getCatalog();
  return (
    <section aria-labelledby="services-title">
      <div className="mb-3 flex items-baseline justify-between gap-4">
        <h2 id="services-title" className="font-heading text-xl font-bold md:text-2xl">
          {t.home.servicesTitle}
        </h2>
        <p className="text-sm text-ink-muted">{fmt(t.app.servicesCount, { count: services.length })}</p>
      </div>
      <ServiceGrid services={services} t={t} locale={locale} linkTo="app/book" id={HOME_SERVICES_ID} />
    </section>
  );
}
