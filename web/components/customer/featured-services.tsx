import Link from "next/link";
import { Sparkles } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { localized, type PublicService } from "@/lib/catalog/model";
import { formatINR } from "@/lib/utils/money";
import { ServiceIcon } from "@/components/shared/service-icon";

/** Seasonal strip on the customer home (FR-C-24): services an admin marked as featured. */
export function FeaturedServices({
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
  if (services.length === 0) return null;
  return (
    <section aria-labelledby="featured-title">
      <h2 id="featured-title" className="mb-3 text-lg font-semibold">
        {t.app.featuredTitle}
      </h2>
      <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0">
        {services.map((s) => (
          <li key={s.slug} className="w-64 shrink-0 snap-start">
            <Link
              href={`/${locale}/${linkTo}/${s.slug}`}
              className="flex h-full items-center gap-3 rounded-(--radius-lg) border border-orange-500/40 bg-orange-50 p-4 transition-colors hover:border-orange-700"
            >
              <ServiceIcon icon={s.icon} className="size-12 shrink-0" />
              <span className="min-w-0 space-y-1">
                {s.featuredLabel ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-orange-500 px-2 py-0.5 text-xs font-bold text-on-accent">
                    <Sparkles aria-hidden="true" className="size-3" />
                    {localized(s.featuredLabel, locale)}
                  </span>
                ) : null}
                <span className="block font-semibold">{localized(s.name, locale)}</span>
                <span className="block text-sm font-semibold text-orange-700">
                  {s.kind === "scrap" ? t.scrap.freePickup : fmt(t.common.from, { price: formatINR(s.inspectionFeePaise, locale) })}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
