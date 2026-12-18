import type { Locale } from "@/lib/i18n/config";

/*
 * JSON-LD for the service and city pages (P8-T07, 09 §7.3): one `@graph` with the business, the
 * service, the breadcrumb and the FAQs. Written into the page with `jsonLdHtml` (escaped).
 */

export type Crumb = { name: string; path: string };
export type Faq = { q: string; a: string };

export type ServiceGraphInput = {
  siteUrl: string;
  locale: Locale;
  business: { name: string; phone: string; address: string; cities: string[] };
  service: { name: string; description: string; feeRupees: number; path: string };
  /** The city the page is about; null = the service page (all cities). */
  city: string | null;
  crumbs: Crumb[];
  faqs: Faq[];
};

const STATE = { "@type": "State", name: "Bihar", containedInPlace: { "@type": "Country", name: "India" } };
const cityPlace = (name: string) => ({ "@type": "City", name, containedInPlace: STATE });

export function serviceGraph(input: ServiceGraphInput): Record<string, unknown> {
  const { siteUrl, locale, business, service, city, crumbs, faqs } = input;
  const abs = (path: string) => `${siteUrl}/${locale}${path}`;
  const businessId = `${siteUrl}/#business`;
  const graph: Record<string, unknown>[] = [
    {
      "@type": "LocalBusiness",
      "@id": businessId,
      name: business.name,
      url: `${siteUrl}/${locale}`,
      ...(business.phone ? { telephone: business.phone } : {}),
      ...(business.address ? { address: { "@type": "PostalAddress", streetAddress: business.address, addressRegion: "Bihar", addressCountry: "IN" } } : {}),
      areaServed: business.cities.map(cityPlace),
    },
    {
      "@type": "Service",
      name: city ? `${service.name} · ${city}` : service.name,
      serviceType: service.name,
      description: service.description,
      url: abs(service.path),
      provider: { "@id": businessId },
      areaServed: city ? cityPlace(city) : business.cities.map(cityPlace),
      offers: { "@type": "Offer", price: service.feeRupees.toFixed(2), priceCurrency: "INR", url: abs(service.path) },
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: abs(c.path) })),
    },
  ];
  if (faqs.length) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}
