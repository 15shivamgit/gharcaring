import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { CITIES } from "@/lib/catalog/cities";
import { getCatalog } from "@/lib/catalog/cached";
import { localized } from "@/lib/catalog/model";
import { Logo } from "@/components/shared/logo";
import { getSiteSettings } from "@/lib/cms/cached";

async function currentYear() {
  "use cache";
  return new Date().getFullYear();
}

export async function SiteFooter() {
  const [t, locale, year, services] = await Promise.all([getDictionary(), getLocale(), currentYear(), getCatalog()]);
  // Tagline, about text, contact lines and social links: Website → Site settings (AC-T10).
  const site = await getSiteSettings(locale);

  return (
    <footer className="mt-auto bg-navy-900 text-white">
      <div className="mx-auto grid max-w-280 gap-8 px-4 py-12 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:px-6">
        <div className="space-y-3">
          <Logo className="text-white [&_small]:text-[#c1d0df]" tagline={site.tagline} />
          <p className="max-w-sm text-sm text-[#c1d0df]">{site.footerText}</p>
          {site.email || site.address || site.hours ? (
            <ul className="space-y-1 text-sm text-[#dbe6f2]" data-testid="footer-contact">
              {site.email ? (
                <li>
                  <a href={`mailto:${site.email}`} className="hover:text-white hover:underline">
                    {site.email}
                  </a>
                </li>
              ) : null}
              {site.address ? <li>{site.address}</li> : null}
              {site.hours ? <li>{site.hours}</li> : null}
            </ul>
          ) : null}
          {site.social.length ? (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={t.footer.followUs}>
              {site.social.map((s) => (
                <li key={s.name}>
                  <a href={s.href} rel="noopener noreferrer" target="_blank" className="font-semibold text-[#ffb45c] hover:text-white hover:underline">
                    {t.footer.social[s.name]}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-[#ffb45c]">
            {t.footer.services}
          </h2>
          <ul className="space-y-2 text-sm">
            {services.map((s) => (
              <li key={s.slug}>
                <Link
                  href={`/${locale}/services/${s.slug}`}
                  prefetch={false}
                  className="text-[#dbe6f2] hover:text-white hover:underline"
                >
                  {localized(s.name, locale)}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-[#ffb45c]">{t.footer.help}</h2>
          <ul className="space-y-2 text-sm">
            {[
              { href: `/${locale}/track`, label: t.footer.track },
              { href: `/${locale}/faq`, label: t.footer.faq },
              { href: `/${locale}/about`, label: t.footer.aboutLink },
              { href: `/${locale}/contact`, label: t.footer.contact },
              { href: `/${locale}/become-a-partner`, label: t.footer.partner },
            ].map((l) => (
              <li key={l.href}>
                <Link href={l.href} prefetch={false} className="text-[#dbe6f2] hover:text-white hover:underline">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-[#ffb45c]">
            {t.home.citiesEyebrow}
          </h2>
          <ul className="space-y-2 text-sm text-[#dbe6f2]">
            {CITIES.map((c) => (
              <li key={c.key}>{c[locale]}</li>
            ))}
          </ul>
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="mx-auto flex max-w-280 flex-col gap-2 px-4 py-5 text-xs text-[#c1d0df] md:flex-row md:justify-between md:px-6">
          {/* Legal pages from the CMS (AC-T11). */}
          <nav aria-label={t.footer.legal} className="md:order-last">
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {(
                [
                  ["privacy", t.footer.privacy],
                  ["terms", t.footer.terms],
                  ["refund-policy", t.footer.refundPolicy],
                  ["partner-terms", t.footer.partnerTerms],
                ] as const
              ).map(([slug, label]) => (
                <li key={slug}>
                  <Link href={`/${locale}/${slug}`} prefetch={false} className="hover:text-white hover:underline">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <p>{t.footer.note}</p>
          <p>{fmt(t.footer.rights, { year })}</p>
        </div>
      </div>
    </footer>
  );
}
