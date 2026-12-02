import Link from "next/link";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { fmt } from "@/lib/i18n/format";
import { CITIES, SERVICES } from "@/lib/catalog/services";
import { Logo } from "@/components/shared/logo";

async function currentYear() {
  "use cache";
  return new Date().getFullYear();
}

export async function SiteFooter() {
  const [t, locale, year] = await Promise.all([getDictionary(), getLocale(), currentYear()]);

  return (
    <footer className="mt-auto bg-navy-900 text-white">
      <div className="mx-auto grid max-w-[1120px] gap-8 px-4 py-12 md:grid-cols-[1.4fr_1fr_1fr] md:px-6">
        <div className="space-y-3">
          <Logo className="text-white [&_small]:text-[#c1d0df]" tagline={t.common.tagline} />
          <p className="max-w-sm text-sm text-[#c1d0df]">{t.footer.about}</p>
        </div>

        <div>
          <h2 className="mb-3 text-sm font-semibold tracking-wide text-[#ffb45c]">
            {t.footer.services}
          </h2>
          <ul className="space-y-2 text-sm">
            {SERVICES.map((s) => (
              <li key={s.slug}>
                <Link
                  href={`/${locale}/services/${s.slug}`}
                  prefetch={false}
                  className="text-[#dbe6f2] hover:text-white hover:underline"
                >
                  {t.services[s.key].name}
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
        <div className="mx-auto flex max-w-[1120px] flex-col gap-2 px-4 py-5 text-xs text-[#c1d0df] md:flex-row md:justify-between md:px-6">
          <p>{t.footer.note}</p>
          <p>{fmt(t.footer.rights, { year })}</p>
        </div>
      </div>
    </footer>
  );
}
