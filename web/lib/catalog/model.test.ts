import { describe, expect, it } from "vitest";
import { SEED_CATEGORIES } from "@/db/seed/catalog";
import { catalogFromSeed, featuredServices, feeServices, isScrap, localized, toPublicService } from "./model";
import { formatDayIST } from "@/lib/utils/dates";

const row = {
  id: "c1",
  slug: "ac-repair",
  icon: "ac",
  nameEn: "AC Repair",
  nameHi: "AC रिपेयर",
  descriptionEn: "Cooling",
  descriptionHi: "ठंडा",
  inspectionFeePaise: 19900,
  commonIssues: [{ en: "Not cooling", hi: "ठंडा नहीं" }],
  rateCard: [],
  kind: "repair" as const,
  buyRates: [{ key: "paper", en: "Paper", hi: "काग़ज़", unit: "kg" as const, rate_paise: 1200, margin_paise: 200 }],
  isFeatured: false,
  featuredLabelEn: "Summer special",
  featuredLabelHi: null,
};

describe("catalog model", () => {
  it("maps a row; a label counts only when featured", () => {
    const s = toPublicService(row);
    expect(s).toMatchObject({ id: "c1", name: { en: "AC Repair", hi: "AC रिपेयर" }, inspectionFeePaise: 19900, featuredLabel: null });
    // Featured with only an English label: Hindi falls back to it.
    expect(toPublicService({ ...row, isFeatured: true }).featuredLabel).toEqual({ en: "Summer special", hi: "Summer special" });
  });

  it("public buying rates never carry GharCare's margin; scrap has no visit fee fact", () => {
    expect(toPublicService(row).buyRates).toEqual([{ key: "paper", en: "Paper", hi: "काग़ज़", unit: "kg", rate_paise: 1200 }]);
    expect(isScrap({ kind: "scrap" })).toBe(true);
    expect(feeServices([{ kind: "scrap" as const }, { kind: "repair" as const }])).toEqual([{ kind: "repair" }]);
  });

  it("seed fallback: active services in sort order, Geyser featured", () => {
    const list = catalogFromSeed(SEED_CATEGORIES);
    expect(list.map((s) => s.slug)).toEqual([
      "ac-repair",
      "fridge-repair",
      "ro-service",
      "geyser-repair",
      "induction-repair",
      "washing-machine-repair",
      "plumber",
      "electrician",
      "carpenter",
      "waste-pickup",
    ]);
    expect(featuredServices(list).map((s) => s.slug)).toEqual(["geyser-repair"]);
    expect(list[0]!.rateCard.length).toBeGreaterThan(0);
  });

  it("localized falls back to English", () => {
    expect(localized({ en: "Fan", hi: "" }, "hi")).toBe("Fan");
    expect(localized({ en: "Fan", hi: "पंखा" }, "hi")).toBe("पंखा");
  });

  it("formatDayIST shows the stored day without shifting it", () => {
    expect(formatDayIST("2026-12-04", "en")).toBe("Fri, 4 Dec");
  });
});
