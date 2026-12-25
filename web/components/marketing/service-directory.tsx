"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, CircleCheck, MapPin, Search } from "lucide-react";
import type { Locale } from "@/lib/i18n/config";
import type { Messages } from "@/lib/i18n/messages";
import { fmt } from "@/lib/i18n/format";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/shared/button-link";
import { ServiceIcon } from "@/components/shared/service-icon";

export type DirectoryService = {
  slug: string;
  icon: string;
  name: string;
  description: string;
  /** Formatted visit fee ("₹199"). */
  fee: string;
  /** Lower-case names, descriptions and common issues in both languages, for the search box. */
  search: string;
};
export type DirectoryCity = { key: string; name: string; live: boolean };

/** Lower case, single spaces: "  AC  repair" and "ac repair" match the same services. */
export function normaliseQuery(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Where "Continue" goes: the booking wizard in a live city, else that city's page for the service (lead form). */
export function continueHref(locale: Locale, slug: string, city: DirectoryCity): string {
  return city.live ? `/${locale}/app/book/${slug}` : `/${locale}/${city.key}/${slug}`;
}

/**
 * The all-services directory (P8-T17, 08 §1.1 `/services`): a city picker and a search box, the
 * service cards and a sticky booking summary for the chosen one. Without JavaScript it is a plain
 * list: each name links to its service page and the summary shows the first service.
 */
export function ServiceDirectory({
  services,
  cities,
  locale,
  t,
  intro,
}: {
  services: DirectoryService[];
  cities: DirectoryCity[];
  locale: Locale;
  t: Messages["servicesPage"];
  intro: ReactNode;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [cityKey, setCityKey] = useState(cities[0]?.key ?? "");
  const [selectedSlug, setSelectedSlug] = useState(services[0]?.slug ?? "");
  const summaryRef = useRef<HTMLHeadingElement>(null);

  const q = normaliseQuery(query);
  const shown = q ? services.filter((s) => s.search.includes(q)) : services;
  const selected = services.find((s) => s.slug === selectedSlug) ?? services[0];
  const city = cities.find((c) => c.key === cityKey) ?? cities[0];

  function choose(slug: string) {
    setSelectedSlug(slug);
    // Phones and tablets: the summary is under the list, so bring it into view.
    if (window.matchMedia("(max-width: 1023.98px)").matches) {
      summaryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      summaryRef.current?.focus({ preventScroll: true });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col justify-between gap-6 border-b border-border pb-6 lg:flex-row lg:items-end">
        {intro}
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center lg:w-auto">
          <label className="flex h-11 items-center gap-2 rounded-md border border-border bg-surface px-3.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy-700">
            <MapPin aria-hidden="true" className="size-5 shrink-0 text-orange-700" />
            <span className="sr-only">{t.cityLabel}</span>
            <select
              value={cityKey}
              onChange={(e) => setCityKey(e.target.value)}
              className="h-full min-w-0 flex-1 bg-transparent pr-1 text-sm text-ink outline-none"
              data-testid="services-city"
            >
              {cities.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex h-11 items-center gap-2 rounded-md border border-border bg-surface px-3.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-navy-700 sm:min-w-64">
            <Search aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
            <span className="sr-only">{t.searchLabel}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              enterKeyHint="search"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-subtle"
            />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:gap-8">
        <div className="lg:col-span-8">
          {shown.length === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-(--radius-lg) border border-dashed border-border bg-surface p-6" role="status">
              <p className="text-ink">{fmt(t.noResults, { query: query.trim() })}</p>
              <Button variant="outline" size="sm" className="rounded-md" onClick={() => setQuery("")}>
                {t.clearSearch}
              </Button>
            </div>
          ) : (
            <ul className="grid grid-cols-1 gap-5 md:grid-cols-2" aria-label={t.listLabel} data-testid="services-list">
              {shown.map((s) => {
                const active = s.slug === selected?.slug;
                return (
                  <li
                    key={s.slug}
                    className={cn(
                      "flex flex-col justify-between gap-4 rounded-(--radius-lg) bg-surface p-5 transition-colors",
                      active ? "border-2 border-navy-700" : "border border-border",
                    )}
                    data-selected={active || undefined}
                  >
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <span className="grid size-12 place-items-center rounded-md bg-navy-50">
                          <ServiceIcon icon={s.icon} className="size-9" />
                        </span>
                        <span className="rounded-full bg-green-50 px-2.5 py-1 font-mono text-sm font-semibold text-green-700 tabular-nums">
                          {s.fee}
                          <span className="sr-only"> {t.visitFee}</span>
                        </span>
                      </div>
                      <h2 className="font-heading text-xl leading-snug font-bold">
                        <Link href={`/${locale}/services/${s.slug}`} className="hover:underline">
                          {s.name}
                        </Link>
                      </h2>
                      <p className="text-sm text-pretty text-ink-muted">{s.description}</p>
                    </div>
                    <Button variant="cta" size="sm" block className="rounded-md" aria-controls={`${id}-summary`} onClick={() => choose(s.slug)}>
                      {fmt(t.bookThis, { service: s.name })}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {selected && city ? (
          <aside
            id={`${id}-summary`}
            aria-labelledby={`${id}-summary-title`}
            className="flex scroll-mt-24 flex-col gap-5 rounded-(--radius-lg) bg-navy-900 p-5 text-white lg:sticky lg:top-24 lg:col-span-4"
            data-testid="booking-summary"
          >
            <div className="flex flex-col gap-1" aria-live="polite">
              <p className="text-xs font-semibold tracking-wider text-[#ffb45c] uppercase">{t.summaryEyebrow}</p>
              <h2 ref={summaryRef} id={`${id}-summary-title`} tabIndex={-1} className="font-heading text-2xl leading-tight font-bold outline-none">
                {selected.name}
              </h2>
              <p className="line-clamp-2 text-sm text-[#dbe6f2]">{selected.description}</p>
            </div>
            <dl className="flex flex-col gap-2.5 rounded-md bg-white/10 p-4 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[#dbe6f2]">{t.visitFee}</dt>
                <dd className="font-mono text-xl font-semibold tabular-nums">{selected.fee}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-[#dbe6f2]">{t.serviceCity}</dt>
                <dd className="font-semibold">{city.name}</dd>
              </div>
            </dl>
            <ul className="flex flex-col gap-2.5 text-sm text-[#dbe6f2]">
              {[t.promiseVerified, t.promiseQuote, t.promiseApprove].map((text) => (
                <li key={text} className="flex items-start gap-2.5">
                  <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-[#ffb45c]" />
                  {text}
                </li>
              ))}
            </ul>
            {city.live ? null : <p className="rounded-md bg-white/10 p-3 text-sm text-[#dbe6f2]">{fmt(t.notLive, { city: city.name })}</p>}
            <ButtonLink href={continueHref(locale, selected.slug, city)} variant="cta" block className="rounded-md" prefetch={false} data-testid="summary-continue">
              {fmt(t.continue, { service: selected.name })}
              <ArrowRight aria-hidden="true" className="size-4" />
            </ButtonLink>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
