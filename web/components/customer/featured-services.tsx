import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { localized, type PublicService } from "@/lib/catalog/model";
import { formatINR } from "@/lib/utils/money";
import { ServiceIcon } from "@/components/shared/service-icon";
import { ButtonLink } from "@/components/shared/button-link";

/**
 * "In season" card on the customer home (FR-C-24), next to the greeting from 1024 px: the first
 * service an admin marked as featured, big, with its Book button; any others as rows under it.
 */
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
  const [first, ...rest] = services;
  if (!first) return null;
  const price = (s: PublicService) =>
    s.kind === "scrap" ? t.scrap.freePickup : fmt(t.common.from, { price: formatINR(s.inspectionFeePaise, locale) });
  const name = localized(first.name, locale);
  return (
    <section
      aria-labelledby="featured-title"
      className="flex flex-col justify-between gap-4 rounded-(--radius-xl) border border-orange-500/40 bg-orange-50 p-4 md:p-6 lg:flex-[5_1_0%]"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="featured-title" className="text-xs font-semibold tracking-wider text-orange-700 uppercase">
            {t.app.featuredTitle}
          </h2>
          {first.featuredLabel ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-orange-500 px-2.5 py-1 text-xs font-bold text-on-accent">
              <Sparkles aria-hidden="true" className="size-3.5" />
              {localized(first.featuredLabel, locale)}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-(--radius-md) bg-surface">
            <ServiceIcon icon={first.icon} className="size-9" />
          </span>
          <div className="min-w-0">
            <p className="font-heading text-lg leading-snug font-bold">{name}</p>
            <p className="font-mono text-sm font-semibold text-orange-700 tabular-nums">{price(first)}</p>
          </div>
        </div>
        {rest.length > 0 ? (
          <ul className="divide-y divide-orange-500/25 border-t border-orange-500/25">
            {rest.map((s) => (
              <li key={s.slug}>
                <Link href={`/${locale}/${linkTo}/${s.slug}`} className="flex min-h-11 items-center gap-3 py-2 hover:underline">
                  <ServiceIcon icon={s.icon} className="size-7 shrink-0" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{localized(s.name, locale)}</span>
                  <span className="shrink-0 font-mono text-sm font-semibold text-orange-700 tabular-nums">{price(s)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <ButtonLink href={`/${locale}/${linkTo}/${first.slug}`} size="sm" block>
        {fmt(t.servicesPage.bookThis, { service: name })}
        <ArrowRight aria-hidden="true" />
      </ButtonLink>
    </section>
  );
}
