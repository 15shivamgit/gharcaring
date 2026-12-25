import Link from "next/link";
import { ChevronRight, MapPin, Plus } from "lucide-react";
import type { Address } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { displayCity, displayLabel } from "@/lib/address/display";
import { Skeleton } from "@/components/ui/skeleton";
import { ServiceSearch } from "@/components/customer/service-search";

/** The id of the service list the home search filters (components/marketing/service-grid.tsx). */
export const HOME_SERVICES_ID = "home-services";

const card = "flex flex-col gap-3 rounded-(--radius-xl) border border-border bg-surface p-4 md:gap-4 md:p-6 lg:flex-[7_1_0%]";

/** Greeting card on the customer home: name, default-address chip (tap to manage), a line on how booking works, search. */
export function HomeHeader({
  name,
  address,
  t,
  locale,
}: {
  name: string | null;
  address: Address | null;
  t: Messages;
  locale: Locale;
}) {
  const firstName = name?.trim().split(/\s+/)[0];
  return (
    <section aria-labelledby="home-greeting" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 id="home-greeting" className="font-heading text-2xl font-bold md:text-3xl">
          {firstName ? fmt(t.app.greeting, { name: firstName }) : t.app.homeTitle}
        </h1>
        {address ? (
          <Link
            href={`/${locale}/app/addresses`}
            aria-label={`${t.app.addressLabel}: ${displayLabel(address.label, t.addresses)}, ${address.area}, ${displayCity(address.city, locale)}`}
            className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-border bg-bg py-1.5 pr-3 pl-2.5 text-sm hover:border-navy-700"
            data-testid="address-chip"
          >
            <MapPin aria-hidden="true" className="size-4 shrink-0 text-orange-700" />
            <span className="font-semibold">{displayLabel(address.label, t.addresses)}</span>
            <span className="truncate text-ink-muted">
              · {address.area}, {displayCity(address.city, locale)}
            </span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
          </Link>
        ) : (
          <Link
            href={`/${locale}/app/addresses/new`}
            prefetch={false}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-dashed border-navy-700 py-1.5 pr-3 pl-2.5 text-sm font-semibold text-navy-700 hover:bg-navy-50"
            data-testid="address-chip"
          >
            <Plus aria-hidden="true" className="size-4" />
            {t.app.addAddress}
          </Link>
        )}
      </div>
      <p className="hidden text-pretty text-ink-muted sm:block">{t.app.homeIntro}</p>
      <ServiceSearch
        target={HOME_SERVICES_ID}
        t={{
          label: t.servicesPage.searchLabel,
          placeholder: t.servicesPage.searchPlaceholder,
          noResults: t.servicesPage.noResults,
          clear: t.servicesPage.clearSearch,
        }}
      />
    </section>
  );
}

export function HomeHeaderSkeleton() {
  return (
    <div aria-hidden="true" className={card}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-11 w-64 rounded-full" />
      </div>
      <Skeleton className="hidden h-5 w-full sm:block" />
      <Skeleton className="h-11 w-full" />
    </div>
  );
}
