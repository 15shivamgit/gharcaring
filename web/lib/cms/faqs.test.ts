import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import type { Messages } from "@/lib/i18n/messages";
import { builtinFaqs, FAQ_CATEGORIES, faqProblems, faqsFor, groupFaqs, type FaqItem } from "./faqs";
import type { TokenValues } from "./tokens";

// AC-T12 (09 §7.3 "How AC-T12 builds it"): built-in questions, publish checks, the public lists.

const values = (online: boolean): TokenValues => ({
  tokens: { warranty_days: "30", late_cancel_fee: "₹49", inspection_fee_from: "₹149", support_phone: null },
  conditions: { "payment.online_enabled": online },
  labels: { warranty_days: "Warranty (days)", support_phone: "Support phone" },
});
const both = { en: values(true), hi: values(true) };
const builtin = builtinFaqs(en as Messages, hi as Messages);

const item = (over: Partial<FaqItem>): FaqItem => ({
  id: "f",
  category: "booking",
  qEn: "Q?",
  qHi: "सवाल?",
  aEn: "A.",
  aHi: "जवाब।",
  showOn: ["faq"],
  serviceId: null,
  sort: 0,
  isPublished: true,
  ...over,
});

describe("built-in FAQs", () => {
  it("today's questions in both languages, every category, with their places", () => {
    expect(builtin).toHaveLength(Object.values(en.faq.sections).reduce((n, s) => n + Object.keys(s.items).length, 0));
    expect(new Set(builtin.map((f) => f.category))).toEqual(new Set(FAQ_CATEGORIES));
    expect(builtin.every((f) => f.isPublished && f.qEn && f.qHi && f.aEn && f.aHi && f.showOn.includes("faq"))).toBe(true);
    expect(builtin.filter((f) => f.showOn.includes("home")).map((f) => f.id)).toEqual(["builtin:booking-how", "builtin:fees-inspection", "builtin:cancel-how", "builtin:payment-warranty"]);
    expect(builtin.filter((f) => f.showOn.includes("service")).map((f) => f.id)).toEqual(["builtin:fees-inspection", "builtin:fees-estimate", "builtin:payment-warranty"]);
    expect(builtin.find((f) => f.id === "builtin:booking-change")!.sort).toBe(2);
  });

  it("all of them would pass the publish checks", () => {
    for (const f of builtin) expect(faqProblems(f, both)).toEqual([]);
  });
});

describe("faqProblems", () => {
  it("names empty texts, no place, broken tokens and placeholders per language", () => {
    expect(faqProblems(item({}), both)).toEqual([]);
    expect(faqProblems(item({ qEn: " ", aHi: "", showOn: [] }), both)).toEqual(["qEn", "aHi", "showOn"]);
    expect(faqProblems(item({ aEn: "{{nope}}", qHi: "{{#if x}}" }), both)).toEqual(["tokensEn", "tokensHi"]);
    expect(faqProblems(item({ qEn: "[OWNER: q]", aHi: "{{support_phone}}" }), both)).toEqual(["placeholdersEn", "placeholdersHi"]);
  });
});

describe("faqsFor / groupFaqs", () => {
  const items = [
    item({ id: "a", category: "fees", sort: 1, qEn: "Fee from {{inspection_fee_from}}?", aEn: "**{{warranty_days}}** days.{{#if payment.online_enabled}} Pay online.{{/if}}" }),
    item({ id: "b", category: "fees", sort: 0, showOn: ["faq", "service"], serviceId: "svc-1" }),
    item({ id: "c", category: "booking", sort: 5, showOn: ["home", "service"] }),
    item({ id: "d", category: "safety", isPublished: false }),
  ];

  it("published ones for the place, by category then order, tokens filled", () => {
    const faq = faqsFor(items, "faq", values(true), "en");
    expect(faq.map((f) => f.id)).toEqual(["b", "a"]);
    expect(faq[1]).toEqual({ id: "a", category: "fees", q: "Fee from ₹149?", a: "**30** days. Pay online.", text: "30 days. Pay online." });
    expect(faqsFor(items, "faq", values(false), "en")[1]!.a).toBe("**30** days.");
    expect(faqsFor(items, "home", values(true), "hi").map((f) => [f.id, f.q])).toEqual([["c", "सवाल?"]]);
    expect(faqsFor(items, "faq", values(true), "en", { drafts: true }).map((f) => f.id)).toEqual(["b", "a", "d"]);
  });

  it("a service page: those for every service and those for this one", () => {
    expect(faqsFor(items, "service", values(true), "en", { serviceId: "svc-1" }).map((f) => f.id)).toEqual(["c", "b"]);
    expect(faqsFor(items, "service", values(true), "en", { serviceId: "svc-2" }).map((f) => f.id)).toEqual(["c"]);
    expect(faqsFor(items, "service", values(true), "en").map((f) => f.id)).toEqual(["c"]);
  });

  it("groups by category in the fixed order, leaving empty ones out", () => {
    const groups = groupFaqs(faqsFor(items, "faq", values(true), "en", { drafts: true }));
    expect(groups.map((g) => [g.category, g.items.map((i) => i.id)])).toEqual([
      ["fees", ["b", "a"]],
      ["safety", ["d"]],
    ]);
  });
});
