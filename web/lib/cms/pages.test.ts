import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import type { Messages } from "@/lib/i18n/messages";
import type { Actor } from "@/lib/auth/actor";
import { attentionCount, canOverridePlaceholders, FIXED_PAGES, fixedPage, guardProblems, pageDefault, pageDefaults, pageProblems, RESERVED_SLUGS, slugProblem } from "./pages";
import { buildTokenValues, type TokenSources } from "./token-values";
import { templateErrors } from "./tokens";

// AC-T11 (09 §7.3): fixed pages, custom page slugs and the checks before publishing.

const full = { titleEn: "Careers", titleHi: "करियर", bodyEn: "Join us", bodyHi: "हमसे जुड़ें" };

describe("fixed pages", () => {
  it("six pages with their type; defaults in both languages from messages", () => {
    expect(FIXED_PAGES.map((p) => `${p.slug}:${p.type}`)).toEqual(["about:info", "contact:info", "privacy:legal", "terms:legal", "refund-policy:legal", "partner-terms:legal"]);
    expect(fixedPage("privacy")?.key).toBe("privacy");
    expect(fixedPage("careers")).toBeUndefined();
    const d = pageDefaults("refund-policy", en as Messages, hi as Messages)!;
    expect(d.titleEn).toBe("Refund & Cancellation Policy");
    expect(d.titleHi).toBe("रिफ़ंड और कैंसिलेशन पॉलिसी");
    expect(d.bodyEn).toContain("5–7 working days");
    expect(pageDefaults("careers", en as Messages, hi as Messages)).toBeNull();
    expect(pageDefault("about", hi as Messages)?.title).toBe("GharCare के बारे में");
    expect(pageDefault("careers", en as Messages)).toBeNull();
    // Every default passes the publish checks, so a fixed page can be published as it is.
    for (const page of FIXED_PAGES) expect(pageProblems(pageDefaults(page.slug, en as Messages, hi as Messages)!)).toEqual([]);
  });
});

describe("slugProblem", () => {
  it("a custom page needs a clean slug that no page or screen uses", () => {
    expect(slugProblem("careers")).toBeNull();
    expect(slugProblem("Careers")).toBe("slug");
    expect(slugProblem("a/b")).toBe("slug");
    expect(slugProblem("privacy")).toBe("taken");
    expect(slugProblem("admin")).toBe("taken");
    expect(slugProblem("services")).toBe("taken");
  });

  it("every route folder under app/[locale] is reserved", () => {
    const folders = readdirSync(join(process.cwd(), "app/[locale]"), { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("(") && !d.name.startsWith("["))
      .map((d) => d.name);
    const marketing = readdirSync(join(process.cwd(), "app/[locale]/(marketing)"), { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("["))
      .map((d) => d.name);
    for (const name of [...folders, ...marketing]) {
      expect(RESERVED_SLUGS.includes(name as never) || fixedPage(name) !== undefined, name).toBe(true);
    }
  });
});

describe("pageProblems", () => {
  it("title and body in both languages; search texts within what results show", () => {
    expect(pageProblems(full)).toEqual([]);
    expect(pageProblems({ ...full, titleHi: " ", bodyEn: "" })).toEqual(["titleHi", "bodyEn"]);
    expect(pageProblems({ ...full, seoTitleEn: "x".repeat(60), seoDescriptionHi: "x".repeat(160) })).toEqual([]);
    expect(pageProblems({ ...full, seoTitleHi: "x".repeat(61), seoDescriptionEn: "x".repeat(161) })).toEqual(["seoDescriptionEn", "seoTitleHi"]);
  });
});

// AC-T24 (09 §7.8): the placeholder guard on pages and the default texts' tokens.
const sources: TokenSources = {
  settings: {
    support_phone: "+919876543210",
    support_whatsapp: "",
    warranty_days: 30,
    late_cancel_fee_paise: 4900,
    late_cancel_fee_next_booking: false,
    business_name: "GharCare",
    business_address: "",
    business_gstin: "",
    grievance_name: "",
    grievance_email: "",
    grievance_phone: "",
  },
  site: { email: "", hours: "" },
  services: [],
  onlinePayments: false,
};
const values = { en: buildTokenValues(sources, "en"), hi: buildTokenValues(sources, "hi") };

describe("guardProblems and attentionCount", () => {
  it("token errors and placeholders per language, in the body (filled in) or the title", () => {
    expect(guardProblems(full, values)).toEqual([]);
    const c = { ...full, titleHi: "[OWNER: title]", bodyEn: "{{grievance.name}} {{nope}} {{#if x}}", bodyHi: "{{business.address}}" };
    expect(guardProblems(c, values)).toEqual(["tokensEn", "placeholdersEn", "placeholdersHi"]);
    // unknown:nope, unknown:x, unclosed, [OWNER: Grievance officer name], then Hindi: the title and the address.
    expect(attentionCount(c, values)).toBe(6);
    expect(attentionCount(full, values)).toBe(0);
  });

  it("every default text uses known tokens and needs no owner input with today's defaults", () => {
    for (const { slug } of FIXED_PAGES) {
      const d = pageDefaults(slug, en as Messages, hi as Messages)!;
      expect(templateErrors(d.bodyEn, values.en), slug).toEqual([]);
      expect(templateErrors(d.bodyHi, values.hi), slug).toEqual([]);
      expect(attentionCount(d, values), slug).toBe(0);
    }
    expect(pageDefaults("terms", en as Messages, hi as Messages)!.bodyEn).toContain("{{warranty_days}}");
  });
});

describe("canOverridePlaceholders", () => {
  const actor = (role: string) => ({ userId: "u", role: "admin", staff: { role, cities: [] } }) as unknown as Actor;
  it("a super_admin, only where CMS_ALLOW_PLACEHOLDERS=on", () => {
    expect(canOverridePlaceholders(actor("super_admin"), { CMS_ALLOW_PLACEHOLDERS: " on " })).toBe(true);
    expect(canOverridePlaceholders(actor("content_editor"), { CMS_ALLOW_PLACEHOLDERS: "on" })).toBe(false);
    expect(canOverridePlaceholders(actor("super_admin"), {})).toBe(false);
    expect(canOverridePlaceholders(actor("super_admin"))).toBe(false);
  });
});
