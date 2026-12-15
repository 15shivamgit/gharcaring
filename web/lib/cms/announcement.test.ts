import { describe, expect, it } from "vitest";
import type { TokenValues } from "./tokens";
import { announcementProblems, announcementSchema, announcementView, EMPTY_ANNOUNCEMENT, parseAnnouncement, type Announcement } from "./announcement";

// AC-T22 (09 §7.13 "How AC-T22 builds it"): the announcement bar's lines.

const values: TokenValues = {
  tokens: { support_phone: "+91 98765 43210", cities_served: "Begusarai and Patna", inspection_fee_from: "₹99", warranty_days: null },
  conditions: {},
  labels: { support_phone: "Support phone", cities_served: "Cities served", inspection_fee_from: "Lowest inspection fee", warranty_days: "Warranty (days)" },
};
const unknown: TokenValues = { ...values, tokens: { ...values.tokens, cities_served: null, inspection_fee_from: null } };
const templates = {
  cities: { en: "Now serving {{cities_served}}", hi: "अब {{cities_served}} में सेवा" },
  fee: { en: "Inspection from {{inspection_fee_from}}", hi: "जाँच फ़ीस {{inspection_fee_from}} से" },
};
const line = (over: Partial<Announcement["lines"][number]> = {}) => ({ id: "l1", en: "Call {{support_phone}}", hi: "कॉल करें {{support_phone}}", link: null, ...over });

describe("announcement value", () => {
  it("accepts up to 5 lines in all, trims, turns an empty link into none", () => {
    const r = announcementSchema.parse({ lines: [{ id: "a", en: "  Hi  ", hi: " नमस्ते ", link: "  " }, { id: "b", en: "x", hi: "y", link: "/services/ac-repair" }], derived: ["cities"] });
    expect(r.lines[0]).toEqual({ id: "a", en: "Hi", hi: "नमस्ते", link: null });
    expect(r.lines[1]!.link).toBe("/services/ac-repair");
    expect(announcementSchema.parse({ lines: [{ id: "a", en: "", hi: "", link: null }], derived: [] }).lines[0]!.link).toBeNull();
    const six = Array.from({ length: 4 }, (_, i) => line({ id: `l${i}` }));
    expect(announcementSchema.safeParse({ lines: six, derived: ["cities", "fee"] }).error?.issues[0]?.message).toBe("tooMany");
    expect(announcementSchema.safeParse({ lines: Array.from({ length: 6 }, (_, i) => line({ id: `l${i}` })), derived: [] }).success).toBe(false);
  });

  it("refuses bad links, long lines, repeated ids or derived lines, unknown fields", () => {
    expect(announcementSchema.safeParse({ lines: [line({ link: "javascript:alert(1)" })], derived: [] }).success).toBe(false);
    expect(announcementSchema.safeParse({ lines: [line({ en: "x".repeat(101) })], derived: [] }).success).toBe(false);
    expect(announcementSchema.safeParse({ lines: [line(), line()], derived: [] }).success).toBe(false);
    expect(announcementSchema.safeParse({ lines: [], derived: ["fee", "fee"] }).success).toBe(false);
    expect(announcementSchema.safeParse({ lines: [], derived: [], extra: 1 }).success).toBe(false);
  });

  it("a stored value that no longer passes means no bar", () => {
    expect(parseAnnouncement({ lines: [line()], derived: ["fee"] })).toEqual({ lines: [line()], derived: ["fee"] });
    expect(parseAnnouncement("nonsense")).toBe(EMPTY_ANNOUNCEMENT);
    expect(parseAnnouncement(null)).toEqual({ lines: [], derived: [] });
  });
});

describe("announcementProblems", () => {
  it("each own line needs both languages and clean tokens", () => {
    const a = {
      lines: [line(), line({ id: "l2", hi: "" }), line({ id: "l3", en: "{{nope}}", hi: "वारंटी {{warranty_days}} दिन" })],
      derived: [],
    } satisfies Announcement;
    expect(announcementProblems(a, { en: values, hi: values })).toEqual(["lines.1.hi", "lines.2.tokensEn", "lines.2.placeholdersHi"]);
    expect(announcementProblems({ lines: [line()], derived: ["cities"] }, { en: values, hi: values })).toEqual([]);
  });
});

describe("announcementView", () => {
  it("own lines then derived ones, tokens filled, links in the visitor's language", () => {
    const a: Announcement = { lines: [line({ link: "/services/ac-repair" }), line({ id: "l2", en: "Read more", hi: "और पढ़ें", link: "https://example.com/x" })], derived: ["cities", "fee"] };
    expect(announcementView(a, templates, values, "hi")).toEqual([
      { key: "l1", text: "कॉल करें +91 98765 43210", href: "/hi/services/ac-repair", external: false },
      { key: "l2", text: "और पढ़ें", href: "https://example.com/x", external: true },
      { key: "derived-cities", text: "अब Begusarai and Patna में सेवा", href: null, external: false },
      { key: "derived-fee", text: "जाँच फ़ीस ₹99 से", href: null, external: false },
    ]);
  });

  it("a derived line without a value, or an empty line, is left out", () => {
    expect(announcementView({ lines: [line({ en: " " })], derived: ["cities", "fee"] }, templates, unknown, "en")).toEqual([]);
  });
});
