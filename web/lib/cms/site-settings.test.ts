import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { mergeSiteSettings, publicSiteSettings, SITE_SETTING_KEYS, SITE_SETTING_SCHEMAS, siteSettingDefaults } from "./site-settings";

// AC-T10 (09 §7.1): site settings — rules, defaults, merge over today's texts, public values.

const defaults = siteSettingDefaults(en, hi);

describe("site setting rules", () => {
  it("defaults pass; links must be https, emails valid, texts short, no extra keys", () => {
    for (const key of SITE_SETTING_KEYS) expect(SITE_SETTING_SCHEMAS[key].safeParse(defaults[key]).success).toBe(true);
    const social = SITE_SETTING_SCHEMAS.social;
    expect(social.safeParse({ facebook: "https://facebook.com/gharcare", instagram: "", youtube: "", x: "" }).success).toBe(true);
    expect(social.safeParse({ facebook: "http://facebook.com/x", instagram: "", youtube: "", x: "" }).success).toBe(false);
    expect(social.safeParse({ facebook: "javascript:alert(1)", instagram: "", youtube: "", x: "" }).success).toBe(false);
    expect(SITE_SETTING_SCHEMAS.contact.safeParse({ ...defaults.contact, email: "not-an-email" }).success).toBe(false);
    expect(SITE_SETTING_SCHEMAS.seo.safeParse({ ...defaults.seo, titleEn: "x".repeat(61) }).success).toBe(false);
    expect(SITE_SETTING_SCHEMAS.seo.safeParse({ ...defaults.seo, ogImageId: "abc" }).success).toBe(false);
    expect(SITE_SETTING_SCHEMAS.site.safeParse({ ...defaults.site, extra: "x" }).success).toBe(false);
  });
});

describe("mergeSiteSettings", () => {
  it("saved values win; both-empty texts use today's; one language is kept; broken rows are ignored", () => {
    const merged = mergeSiteSettings(
      {
        contact: { email: "help@gharcare.in", addressEn: "Main Road, Begusarai", addressHi: "", hoursEn: "", hoursHi: "" },
        footer: { textEn: "", textHi: "" },
        site: { taglineEn: 5 },
      },
      defaults,
    );
    expect(merged.contact).toEqual({ email: "help@gharcare.in", addressEn: "Main Road, Begusarai", addressHi: "", hoursEn: "", hoursHi: "" });
    expect(merged.footer).toEqual(defaults.footer);
    expect(merged.site).toEqual(defaults.site);
  });
});

describe("publicSiteSettings", () => {
  it("one language (Hindi falls back to English) and only the social links set", () => {
    const values = mergeSiteSettings(
      {
        contact: { email: "help@gharcare.in", addressEn: "Main Road", addressHi: "", hoursEn: "9–7", hoursHi: "सुबह 9–शाम 7" },
        social: { facebook: "https://facebook.com/gc", instagram: "", youtube: "https://youtube.com/@gc", x: "" },
        seo: { ...defaults.seo, ogImageId: "0193a5b2-7c1d-7e00-8000-000000000001" },
      },
      defaults,
    );
    const site = publicSiteSettings(values, "hi");
    expect(site).toMatchObject({ tagline: hi.common.tagline, footerText: hi.footer.about, email: "help@gharcare.in", address: "Main Road", hours: "सुबह 9–शाम 7", seoTitle: hi.meta.homeTitle });
    expect(site.ogImageId).toBe("0193a5b2-7c1d-7e00-8000-000000000001");
    expect(site.social).toEqual([
      { name: "facebook", href: "https://facebook.com/gc" },
      { name: "youtube", href: "https://youtube.com/@gc" },
    ]);
    expect(publicSiteSettings(defaults, "en")).toMatchObject({ seoDescription: en.meta.homeDescription, email: "", social: [] });
  });
});
