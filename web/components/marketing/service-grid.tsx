import Link from "next/link";
import { ChevronRight, Wrench } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { localized, type PublicService } from "@/lib/catalog/model";
import { formatINR } from "@/lib/utils/money";
import { ServiceIcon } from "@/components/shared/service-icon";
import { EmptyState } from "@/components/shared/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

/** Service tiles: icon, name, starting price, short description (FR-C-01). */
export function ServiceGrid({
  services,
  t,
  locale,
  linkTo = "services",
}: {
  services: PublicService[];
  t: Messages;
  locale: Locale;
  /** "services" = public service page; "app/book" = booking wizard (signed-in customers). */
  linkTo?: "services" | "app/book";
}) {
  if (services.length === 0) {
    return <EmptyState icon={Wrench} title={t.services.emptyTitle} body={t.services.emptyBody} />;
  }
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="service-grid">
      {services.map((s) => (
        <li key={s.slug}>
          <Link
            href={`/${locale}/${linkTo}/${s.slug}`}
            className="group flex h-full flex-col items-center gap-2 rounded-(--radius-lg) border border-border bg-surface p-4 text-center transition-colors hover:border-navy-700 hover:bg-navy-50"
          >
            <ServiceIcon icon={s.icon} />
            <span className="leading-snug font-semibold">{localized(s.name, locale)}</span>
            <span className="text-sm font-semibold text-orange-700">
              {s.kind === "scrap" ? t.scrap.freePickup : fmt(t.common.from, { price: formatINR(s.inspectionFeePaise, locale) })}
            </span>
            <span className="line-clamp-2 text-xs text-ink-muted">{localized(s.description, locale)}</span>
            <ChevronRight
              aria-hidden="true"
              className="mt-auto size-4 text-ink-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-navy-700"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function ServiceGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <ul aria-hidden="true" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex flex-col items-center gap-2 rounded-(--radius-lg) border border-border bg-surface p-4">
          <Skeleton className="size-12 rounded-full" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-3.5 w-14" />
          <Skeleton className="h-3 w-full" />
        </li>
      ))}
    </ul>
  );
}
