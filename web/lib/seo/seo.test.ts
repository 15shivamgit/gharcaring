import { describe, expect, it, vi } from "vitest";
import { seoAlternates } from "./alternates";
import { serviceGraph, type ServiceGraphInput } from "./structured-data";

describe("canonical and hreflang (P8-T07)", () => {
  it("the page in its own language, both languages and x-default English", () => {
    expect(seoAlternates("hi", "/begusarai/ac-repair")).toEqual({
      canonical: "/hi/begusarai/ac-repair",
      languages: { en: "/en/begusarai/ac-repair", hi: "/hi/begusarai/ac-repair", "x-default": "/en/begusarai/ac-repair" },
    });
    expect(seoAlternates("en", "").canonical).toBe("/en");
  });
});

const input: ServiceGraphInput = {
  siteUrl: "https://gharcare.in",
  locale: "en",
  business: { name: "GharCare", phone: "+919800000000", address: "Main Road, Begusarai", cities: ["Begusarai", "Patna"] },
  service: { name: "AC Repair", description: "Cooling problems", feeRupees: 199, path: "/begusarai/ac-repair" },
  city: "Begusarai",
  crumbs: [
    { name: "Home", path: "" },
    { name: "AC Repair", path: "/services/ac-repair" },
    { name: "Begusarai", path: "/begusarai/ac-repair" },
  ],
  faqs: [{ q: "How much?", a: "₹199" }],
};

type Node = Record<string, unknown>;
const node = (graph: Record<string, unknown>, type: string) => (graph["@graph"] as Node[]).find((n) => n["@type"] === type);

describe("JSON-LD graph", () => {
  it("business, service in the city, breadcrumb and FAQs", () => {
    const graph = serviceGraph(input);
    expect(graph["@context"]).toBe("https://schema.org");
    expect(node(graph, "LocalBusiness")).toMatchObject({
      "@id": "https://gharcare.in/#business",
      url: "https://gharcare.in/en",
      telephone: "+919800000000",
      address: { "@type": "PostalAddress", streetAddress: "Main Road, Begusarai", addressCountry: "IN" },
    });
    expect((node(graph, "LocalBusiness")!.areaServed as Node[]).map((c) => c.name)).toEqual(["Begusarai", "Patna"]);
    expect(node(graph, "Service")).toMatchObject({
      name: "AC Repair · Begusarai",
      serviceType: "AC Repair",
      provider: { "@id": "https://gharcare.in/#business" },
      areaServed: { "@type": "City", name: "Begusarai" },
      offers: { price: "199.00", priceCurrency: "INR", url: "https://gharcare.in/en/begusarai/ac-repair" },
    });
    expect(node(graph, "BreadcrumbList")!.itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Home", item: "https://gharcare.in/en" },
      { "@type": "ListItem", position: 2, name: "AC Repair", item: "https://gharcare.in/en/services/ac-repair" },
      { "@type": "ListItem", position: 3, name: "Begusarai", item: "https://gharcare.in/en/begusarai/ac-repair" },
    ]);
    expect(node(graph, "FAQPage")!.mainEntity).toEqual([{ "@type": "Question", name: "How much?", acceptedAnswer: { "@type": "Answer", text: "₹199" } }]);
  });

  it("service page: every city, no phone or address when unset, no FAQs", () => {
    const graph = serviceGraph({ ...input, city: null, faqs: [], business: { ...input.business, phone: "", address: "" } });
    const business = node(graph, "LocalBusiness")!;
    expect(business).not.toHaveProperty("telephone");
    expect(business).not.toHaveProperty("address");
    expect(node(graph, "Service")).toMatchObject({ name: "AC Repair" });
    expect((node(graph, "Service")!.areaServed as Node[]).length).toBe(2);
    expect(node(graph, "FAQPage")).toBeUndefined();
  });
});

describe("site address", () => {
  it("from NEXT_PUBLIC_SITE_URL without a trailing slash, else localhost", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://gharcare.in//");
    expect((await import("./site-url")).siteUrl).toBe("https://gharcare.in");
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", undefined);
    expect((await import("./site-url")).siteUrl).toBe("http://localhost:3000");
    vi.unstubAllEnvs();
  });
});
