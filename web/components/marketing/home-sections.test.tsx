import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import type { Messages } from "@/lib/i18n/messages";
import { buildHome, homeDefaults, type HomeBlock } from "@/lib/cms/home";
import type { PublicService } from "@/lib/catalog/model";
import type { HomeContent } from "@/lib/cms/cached";
import { HomeSections } from "./home-sections";

// Home page layout "trust & technician first" (08 §1.1): hero facts from real data, the default
// photo, the services rate card, the app and partner cards side by side.

const tEn = en as unknown as Messages;
const tHi = hi as unknown as Messages;
const defaults = homeDefaults(tEn, tHi);

const service = (slug: string, name: string, fee: number): PublicService => ({
  id: slug,
  slug,
  icon: "ac",
  name: { en: name, hi: `${name} हिं` },
  description: { en: `${name} check`, hi: `${name} जाँच` },
  inspectionFeePaise: fee,
  commonIssues: [],
  rateCard: [],
  kind: "repair",
  buyRates: [],
  featuredLabel: null,
});
const services = [service("ac-repair", "AC Repair", 24900), service("ro-service", "RO Service", 19900)];

function content(blocks: HomeBlock[] = [], locale: "en" | "hi" = "en", media: HomeContent["media"] = {}): HomeContent {
  return { sections: buildHome(blocks, defaults, locale), media };
}

describe("HomeSections", () => {
  it("shows the hero with real facts and the default photo, the services rate card, and the partner and app cards side by side", () => {
    const { container } = render(<HomeSections content={content()} services={services} faqs={[]} testimonials={[]} warrantyDays={30} locale="en" t={tEn} />);

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`${en.home.heroTitle} ${en.home.heroTitleAccent}`);
    const facts = within(screen.getByTestId("hero-facts")).getAllByRole("listitem").map((li) => li.textContent);
    expect(facts).toEqual(["₹199Starting visit fee", "30 daysRepair warranty", "₹0Hidden charges"]);
    expect(screen.getByText(en.home.heroCard.title)).toBeInTheDocument();
    // No hero image in the CMS: the default photo, in two sizes.
    const photo = screen.getByRole("img", { name: en.home.heroImageAlt });
    expect(photo).toHaveAttribute("src", "/images/hero-technician-1200.webp");
    expect(photo.getAttribute("srcset")).toContain("/images/hero-technician-720.webp 720w");

    const cards = within(screen.getByTestId("home-services")).getAllByRole("link");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveAttribute("href", "/en/services/ac-repair");
    expect(cards[0]).toHaveTextContent("AC Repair");
    expect(cards[0]).toHaveTextContent("₹249 visit fee");
    expect(cards[0]).toHaveTextContent("Book AC Repair");
    expect(screen.getByText(en.home.servicesNote)).toBeInTheDocument();

    // The app card is shown by default, next to the partner card.
    const partner = container.querySelector('[data-section="partner_cta"]')!;
    const install = container.querySelector('[data-section="install_cta"]')!;
    expect(partner.parentElement).toBe(install.parentElement);
    expect(partner.parentElement!.className).toContain("md:grid-cols-2");
    expect(install.className).toContain("lg:flex-row");
    expect(within(install as HTMLElement).getByText(en.home.installEyebrow)).toBeInTheDocument();
    expect(within(install as HTMLElement).getByRole("link", { name: en.home.installCta })).toHaveAttribute("href", "/en/app");
    expect(within(partner as HTMLElement).getByRole("link", { name: en.home.partnerCta })).toHaveAttribute("href", "/en/partner");
    // Empty testimonials and FAQs leave their sections out.
    expect(container.querySelector('[data-section="testimonials"]')).toBeNull();
    expect(container.querySelector('[data-section="faq_preview"]')).toBeNull();
  });

  it("a scrap pickup (P8-T18) says Free pickup and doesn't count for the lowest visit fee", () => {
    const scrap = { ...service("scrap-pickup", "Scrap Pickup", 0), kind: "scrap" as const };
    render(<HomeSections content={content()} services={[...services, scrap]} faqs={[]} testimonials={[]} locale="en" t={tEn} />);
    expect(within(screen.getByTestId("hero-facts")).getAllByRole("listitem")[0]).toHaveTextContent("₹199");
    const cards = within(screen.getByTestId("home-services")).getAllByRole("link");
    expect(cards[2]).toHaveTextContent(en.scrap.freePickup);
    expect(cards[2]).not.toHaveTextContent(en.home.visitFee);
  });

  it("a partner card on its own has the row to itself", () => {
    const blocks: HomeBlock[] = [{ type: "install_cta", content: { sort: 99, visible: false, data: defaults.install_cta } }];
    const { container } = render(<HomeSections content={content(blocks)} services={services} faqs={[]} testimonials={[]} locale="en" t={tEn} />);
    const partner = container.querySelector('[data-section="partner_cta"]')!;
    expect(container.querySelector('[data-section="install_cta"]')).toBeNull();
    expect(partner.parentElement!.className).not.toContain("md:grid-cols-2");
    expect(partner.className).toContain("sm:flex-row");
    // Without a warranty setting the fact is left out.
    expect(within(screen.getByTestId("hero-facts")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("leaves out the warranty at 0 days and the fee without services, and says when there are none", () => {
    render(<HomeSections content={content()} services={[]} faqs={[]} testimonials={[]} warrantyDays={0} locale="en" t={tEn} />);
    const facts = within(screen.getByTestId("hero-facts")).getAllByRole("listitem");
    expect(facts.map((li) => li.textContent)).toEqual(["₹0Hidden charges"]);
    expect(screen.getByText(en.services.emptyTitle)).toBeInTheDocument();
    expect(screen.queryByTestId("home-services")).toBeNull();
  });

  it("shows the CMS hero image with the alt text of the page's language (English when Hindi is empty)", () => {
    const id = "11111111-2222-3333-4444-555555555555";
    const hero = { ...defaults.hero, imageId: id };
    const blocks: HomeBlock[] = [{ type: "hero", content: { sort: 0, visible: true, data: hero } }];
    const { unmount } = render(
      <HomeSections content={content(blocks, "hi", { [id]: { width: 800, height: 600, altEn: "Technician", altHi: "टेक्नीशियन" } })} services={services} faqs={[]} testimonials={[]} locale="hi" t={tHi} />,
    );
    expect(screen.getByRole("img", { name: "टेक्नीशियन" })).toHaveAttribute("src", `/api/files/${id}`);
    unmount();
    render(<HomeSections content={content(blocks, "hi", { [id]: { width: 800, height: 600, altEn: "Technician", altHi: "" } })} services={services} faqs={[]} testimonials={[]} locale="hi" t={tHi} />);
    expect(screen.getByRole("img", { name: "Technician" })).toBeInTheDocument();
  });

  it("an image id without its media falls back to the default photo", () => {
    const blocks: HomeBlock[] = [{ type: "hero", content: { sort: 0, visible: true, data: { ...defaults.hero, imageId: "11111111-2222-3333-4444-555555555555" } } }];
    render(<HomeSections content={content(blocks, "hi")} services={services} faqs={[]} testimonials={[]} locale="hi" t={tHi} />);
    expect(screen.getByRole("img", { name: hi.home.heroImageAlt })).toHaveAttribute("src", "/images/hero-technician-1200.webp");
  });

  it("live hero slides take the hero's place", () => {
    const slides = [{ id: "s1", title: "Slide one", subtitle: "", cta: "Go", href: "/en#services", external: false, desktop: { id: "d1", width: 1200, height: 800, alt: "Alt one" }, mobile: null }];
    render(<HomeSections content={content()} services={services} faqs={[]} testimonials={[]} slides={slides} locale="en" t={tEn} />);
    expect(screen.queryByTestId("hero-facts")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(`${en.home.heroTitle} ${en.home.heroTitleAccent}`);
  });

  it("shows testimonials (photo, alt in Hindi or English, city) and the FAQ preview", () => {
    const photo = { id: "p1", width: 48, height: 48, altEn: "Asha", altHi: "आशा" };
    const testimonials = [
      { id: "t1", name: "Asha", city: "Patna", text: "Quick fix", rating: 4, photo },
      { id: "t2", name: "Ravi", city: null, text: "Good", rating: 5, photo: { ...photo, id: "p2", altHi: "" } },
      { id: "t3", name: "Meena", city: null, text: "Fine", rating: 5, photo: null },
    ];
    const faqs = [{ id: "f1", category: "booking" as const, q: "Is it safe?", a: "Yes.", text: "Yes." }];
    const { container } = render(<HomeSections content={content([], "hi")} services={services} faqs={faqs} testimonials={testimonials} locale="hi" t={tHi} />);
    const section = container.querySelector('[data-section="testimonials"]') as HTMLElement;
    expect(within(section).getByRole("img", { name: "आशा" })).toBeInTheDocument();
    expect(within(section).getByRole("img", { name: "Asha" })).toHaveAttribute("src", "/api/files/p2");
    expect(within(section).getByText("· Patna")).toBeInTheDocument();
    expect(within(container.querySelector('[data-section="faq_preview"]') as HTMLElement).getByText("Is it safe?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: hi.home.faqAll })).toHaveAttribute("href", "/hi/faq");
  });
});
