import Link from "next/link";
import { ChevronRight, MapPin, Plus } from "lucide-react";
import type { Address } from "@/lib/db/schema";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { displayCity, displayLabel } from "@/lib/address/display";
import { Skeleton } from "@/components/ui/skeleton";

/** Greeting + default-address chip (tap to manage addresses). */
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
    <div className="space-y-2">
      <h1 className="text-2xl font-bold">{firstName ? fmt(t.app.greeting, { name: firstName }) : t.app.homeTitle}</h1>
      {address ? (
        <Link
          href={`/${locale}/app/addresses`}
          aria-label={`${t.app.addressLabel}: ${displayLabel(address.label, t.addresses)}, ${address.area}, ${displayCity(address.city, locale)}`}
          className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-border bg-surface py-1.5 pr-3 pl-2.5 text-sm hover:border-navy-700"
          data-testid="address-chip"
        >
          <MapPin aria-hidden="true" className="size-4 shrink-0 text-navy-700" />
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
  );
}

export function HomeHeaderSkeleton() {
  return (
    <div className="space-y-2">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-8 w-64 rounded-full" />
    </div>
  );
}
