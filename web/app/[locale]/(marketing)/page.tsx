import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { getCatalog } from "@/lib/catalog/cached";
import { getHomeContent } from "@/lib/cms/cached";
import { HomeSections } from "@/components/marketing/home-sections";

/**
 * Home (P0-T08). Sections, their order and texts come from the CMS (AC-T10: Website → Home page),
 * cached under `cms:home`; anything not published shows today's texts from the code.
 */
export default async function HomePage() {
  const [t, locale, services] = await Promise.all([getDictionary(), getLocale(), getCatalog()]);
  const content = await getHomeContent(locale);
  return (
    <div className="mx-auto max-w-280 px-4 md:px-6">
      <HomeSections content={content} services={services} locale={locale} t={t} />
    </div>
  );
}
