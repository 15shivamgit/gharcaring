import type { Metadata } from "next";
import { seoAlternates } from "@/lib/seo/alternates";
import { Clock, Mail, MapPin, Navigation, Phone } from "lucide-react";
import { getPage, getSiteSettings, getTokenValues } from "@/lib/cms/cached";
import { renderTemplate } from "@/lib/cms/tokens";
import { pageDefault } from "@/lib/cms/pages";
import { Markdown } from "@/components/cms/markdown";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getPublicStores } from "@/lib/stores/cached";
import { directionsHref, hoursLines } from "@/lib/stores/hours";
import { formatPhoneDisplay, telHref } from "@/lib/support/links";
import { LeadForm } from "@/components/leads/lead-form";

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([getDictionary(), getLocale()]);
  const page = await getPage("contact", locale);
  return {
    title: page?.seoTitle ?? page?.title ?? pageDefault("contact", t)!.title,
    ...(page?.seoDescription ? { description: page.seoDescription } : {}),
    alternates: seoAlternates(locale, "/contact"),
  };
}

/**
 * Contact. The heading and intro come from Website → Pages → Contact (AC-T11). The contact form (AC-T23 → leads, 09 §6.7b); "Our stores" lists the active stores
 * (P3-T15, cached under `stores`). Call/WhatsApp buttons and the grievance officer arrive with the
 * website pages (08-screens §1).
 */
export default async function ContactPage() {
  const [t, locale, stores] = await Promise.all([getDictionary(), getLocale(), getPublicStores()]);
  // Email, office address and hours: Website → Site settings → Contact (AC-T10).
  const [site, cms, values] = await Promise.all([getSiteSettings(locale), getPage("contact", locale), getTokenValues(locale)]);
  const intro = cms ?? pageDefault("contact", t)!;
  const c = t.contact;
  const details = [
    { key: "email", Icon: Mail, value: site.email, href: site.email ? `mailto:${site.email}` : null, label: c.email },
    { key: "address", Icon: MapPin, value: site.address, href: null, label: c.address },
    { key: "hours", Icon: Clock, value: site.hours, href: null, label: c.officeHours },
  ].filter((d) => d.value);
  return (
    <div className="mx-auto grid grid-cols-1 w-full max-w-7xl gap-6 px-4 py-6 md:px-6 md:py-8 lg:grid-cols-[minmax(0,1fr)_28rem] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
      <div className="space-y-4 lg:col-start-1">
        <h1 className="text-3xl font-bold text-ink">{intro.title}</h1>
        <Markdown source={renderTemplate(intro.body, values)} className="max-w-3xl text-lg text-ink" />
        {details.length ? (
          <ul className="space-y-2" data-testid="contact-details">
            {details.map(({ key, Icon, value, href, label }) => (
              <li key={key} className="flex gap-2 text-ink">
                <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
                <span>
                  <span className="sr-only">{label}: </span>
                  {href ? (
                    <a href={href} className="font-semibold text-navy-700 hover:underline">
                      {value}
                    </a>
                  ) : (
                    value
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ink-muted">{c.placeholder}</p>
        )}
      </div>

      <section aria-labelledby="contact-form-title" className="space-y-3 rounded-(--radius-lg) border border-border bg-surface p-4 md:p-5 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <h2 id="contact-form-title" className="text-2xl font-bold text-ink">
          {t.leads.contactTitle}
        </h2>
        <p className="text-ink-muted">{t.leads.contactBody}</p>
        <LeadForm form="contact" source="contact_page" locale={locale} t={t.leads} />
      </section>

      {stores.length ? (
        <section aria-labelledby="stores-title" className="space-y-3 lg:col-start-1">
          <h2 id="stores-title" className="text-2xl font-bold text-ink">
            {c.storesTitle}
          </h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="contact-stores">
            {stores.map((s) => {
              const [time, days] = hoursLines(s.openingHours, locale, c, t.common.weekdays);
              return (
                <li key={s.id} className="space-y-2 rounded-(--radius-lg) border border-border bg-surface p-4">
                  <h3 className="text-lg font-semibold">{s.name}</h3>
                  <p className="flex gap-2 text-ink">
                    <MapPin aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-navy-700" />
                    <span>
                      {s.address}, {s.city}
                    </span>
                  </p>
                  <p className="text-sm text-ink-muted">
                    {time} · {days}
                  </p>
                  <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
                    {s.phone ? (
                      <a href={telHref(s.phone)} className="inline-flex min-h-11 items-center gap-2 font-semibold text-navy-700 hover:underline">
                        <Phone aria-hidden="true" className="size-4" />
                        {c.call} {formatPhoneDisplay(s.phone)}
                      </a>
                    ) : null}
                    {s.location ? (
                      <a href={directionsHref(s.location)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 font-semibold text-navy-700 hover:underline">
                        <Navigation aria-hidden="true" className="size-4" />
                        {c.directions}
                      </a>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
