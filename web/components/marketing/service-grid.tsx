import Link from "next/link";
import { ChevronRight, Wrench } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { localized, type PublicService } from "@/lib/catalog/model";
import { formatINR } from "@/lib/utils/money";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { ServiceIcon } from "@/components/shared/service-icon";
import { EmptyState } from "@/components/shared/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

/** What the home search matches: names, descriptions and common issues in both languages. */
function searchText(s: PublicService): string {
  return [s.name.en, s.name.hi, s.description.en, s.description.hi, ...s.commonIssues.flatMap((i) => [i.en, i.hi])]
    .join(" ")
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Service cards (FR-C-01, 08 §1.3): on phones a compact row (icon, name, starting price, one line
 * of description); from 640 px a card with the price chip, two lines and a **Book {service}**
 * button, three across from 1024 px. `id` lets the home search filter them.
 */
export function ServiceGrid({
  services,
  t,
  locale,
  linkTo = "services",
  id,
}: {
  services: PublicService[];
  t: Messages;
  locale: Locale;
  /** "services" = public service page; "app/book" = booking wizard (signed-in customers). */
  linkTo?: "services" | "app/book";
  id?: string;
}) {
  if (services.length === 0) {
    return <EmptyState icon={Wrench} title={t.services.emptyTitle} body={t.services.emptyBody} />;
  }
  return (
    <ul id={id} className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3" data-testid="service-grid">
      {services.map((s) => {
        const name = localized(s.name, locale);
        const price = s.kind === "scrap" ? t.scrap.freePickup : fmt(t.common.from, { price: formatINR(s.inspectionFeePaise, locale) });
        return (
          <li key={s.slug} data-search={searchText(s)}>
            <Link
              href={`/${locale}/${linkTo}/${s.slug}`}
              className="group flex h-full items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-3 transition-colors hover:border-navy-700 sm:flex-col sm:items-stretch sm:p-5"
            >
              <span className="flex shrink-0 items-center justify-between gap-3">
                <span className="grid size-12 place-items-center rounded-(--radius-md) bg-navy-50 sm:size-11">
                  <ServiceIcon icon={s.icon} className="size-8" />
                </span>
                <span className="hidden rounded-full bg-green-50 px-2.5 py-1 font-mono text-sm font-semibold text-green-700 tabular-nums sm:inline">
                  {price}
                </span>
              </span>
              <span className="min-w-0 flex-1 sm:space-y-1.5">
                <span className="block font-heading leading-snug font-bold sm:text-lg">{name}</span>
                <span className="block font-mono text-sm font-semibold text-green-700 tabular-nums sm:hidden">{price}</span>
                <span className="line-clamp-1 text-sm text-ink-muted sm:line-clamp-2">{localized(s.description, locale)}</span>
              </span>
              <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-subtle sm:hidden" />
              <span className={cn(buttonVariants({ variant: "cta", size: "sm", block: true }), "mt-auto hidden sm:inline-flex")}>
                {fmt(t.servicesPage.bookThis, { service: name })}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function ServiceGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <ul aria-hidden="true" className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="flex items-center gap-3 rounded-(--radius-lg) border border-border bg-surface p-3 sm:flex-col sm:items-stretch sm:p-5">
          <Skeleton className="size-12 shrink-0 sm:size-11" />
          <span className="flex-1 space-y-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-full" />
          </span>
          <Skeleton className="hidden h-11 w-full sm:block" />
        </li>
      ))}
    </ul>
  );
}
