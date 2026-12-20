import type { Metadata } from "next";
import { getDictionary, getLocale } from "@/lib/i18n/dictionaries";
import { seoAlternates } from "@/lib/seo/alternates";
import { getCatalog } from "@/lib/catalog/cached";
import { getFaqs, getHeroSlides, getHomeContent, getTestimonials } from "@/lib/cms/cached";
import { HOME_FAQ_LIMIT } from "@/lib/cms/faqs";
import { HOME_TESTIMONIAL_LIMIT } from "@/lib/cms/testimonials";
import { getPublicSettings } from "@/lib/settings/cached";
import { HomeSections } from "@/components/marketing/home-sections";

/**
 * Home (P0-T08). Sections, their order and texts come from the CMS (AC-T10: Website → Home page),
 * cached under `cms:home`; anything not published shows today's texts from the code. FAQs and
 * testimonials (AC-T12) come from their own lists, cached under `cms:faqs` / `cms:testimonials`;
 * live hero slides (AC-T18, `cms:hero-slides`) take the hero's place.
 */
/** Title and description come from the root layout (Site settings → SEO); here canonical and hreflang (P8-T07). */
export async function generateMetadata(): Promise<Metadata> {
  return { alternates: seoAlternates(await getLocale(), "") };
}

export default async function HomePage() {
  const [t, locale, services] = await Promise.all([getDictionary(), getLocale(), getCatalog()]);
  const [content, faqs, testimonials, slides, settings] = await Promise.all([
    getHomeContent(locale),
    getFaqs("home", locale),
    getTestimonials(locale),
    getHeroSlides(locale),
    getPublicSettings(),
  ]);
  // Each section sets its own width: the services band runs edge to edge.
  return (
    <HomeSections
      content={content}
      services={services}
      faqs={faqs.slice(0, HOME_FAQ_LIMIT)}
      testimonials={testimonials.slice(0, HOME_TESTIMONIAL_LIMIT)}
      slides={slides}
      warrantyDays={settings.warrantyDays}
      locale={locale}
      t={t}
    />
  );
}
