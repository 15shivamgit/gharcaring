import { describe, expect, it } from "vitest";
import { SEED_CATEGORIES } from "@/db/seed/catalog";
import {
  categoryInput,
  categoryToServiceForm,
  rateKeyFrom,
  serviceForm,
  serviceFormToCategory,
  EMPTY_SERVICE_FORM,
} from "./catalog";

// P2-T11: the admin form works in rupees; storage is paise with stable rate card keys.

const ac = categoryInput.parse(SEED_CATEGORIES[0]);
const asForm = () => categoryToServiceForm({ ...ac, featuredLabelEn: ac.featuredLabelEn ?? null, featuredLabelHi: ac.featuredLabelHi ?? null });

describe("rateKeyFrom", () => {
  it("makes a snake_case key from the English name", () => {
    expect(rateKeyFrom("Gas refill (full)")).toBe("gas_refill_full");
    expect(rateKeyFrom("  PCB repair!! ")).toBe("pcb_repair");
    expect(rateKeyFrom("गैस")).toBe("item");
    expect(rateKeyFrom("x".repeat(60))).toHaveLength(36);
  });
});

describe("service form ↔ category", () => {
  it("round-trips a seeded service unchanged", () => {
    const back = serviceFormToCategory(serviceForm.parse(asForm()));
    const { slug: _slug, ...rest } = ac;
    expect(back).toEqual({ ...rest, featuredLabelEn: ac.featuredLabelEn ?? null, featuredLabelHi: ac.featuredLabelHi ?? null });
  });

  it("turns rupees into paise and keeps existing keys; new rows get unique keys", () => {
    const form = asForm();
    form.feeRupees = 249.5;
    form.rateCard = [
      { ...form.rateCard[0]!, minRupees: 100, maxRupees: 150.25 },
      { en: "Gas refill (full)", hi: "गैस", kind: "part", minRupees: 1, maxRupees: 2 },
      { en: "Gas refill (full)", hi: "गैस", kind: "part", minRupees: 1, maxRupees: 2 },
    ];
    const out = serviceFormToCategory(serviceForm.parse(form));
    expect(out.inspectionFeePaise).toBe(24950);
    expect(out.rateCard.map((r) => r.key)).toEqual([ac.rateCard[0]!.key, "gas_refill_full", "gas_refill_full_2"]);
    expect(out.rateCard[0]).toMatchObject({ min_paise: 10000, max_paise: 15025 });
    expect(categoryInput.omit({ slug: true }).safeParse(out).success).toBe(true);
  });

  it("rejects max below min, more than 2 decimals, and featured without a label", () => {
    const form = asForm();
    form.rateCard = [{ en: "A", hi: "A", kind: "part", minRupees: 5, maxRupees: 4 }];
    expect(serviceForm.safeParse(form).error?.issues.map((i) => i.path.join("."))).toEqual(["rateCard.0.maxRupees"]);
    expect(serviceForm.safeParse({ ...asForm(), feeRupees: 1.234 }).success).toBe(false);
    expect(serviceForm.safeParse({ ...asForm(), feeRupees: Number.NaN }).success).toBe(false);
    const featured = serviceForm.safeParse({ ...asForm(), isFeatured: true, featuredLabelEn: " " });
    expect(featured.error?.issues.map((i) => i.path.join("."))).toEqual(["featuredLabelEn"]);
  });

  it("a scrap pickup (P8-T18): no visit fee or rate card, buying rates in paise with stable keys", () => {
    const form = {
      ...asForm(),
      kind: "scrap" as const,
      buyRates: [
        { key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg" as const, rateRupees: 14, marginRupees: 2 },
        { en: "Old AC", hi: "पुराना AC", unit: "piece" as const, rateRupees: 2500.5, marginRupees: 250 },
      ],
    };
    const out = serviceFormToCategory(serviceForm.parse(form));
    expect(out).toMatchObject({ kind: "scrap", inspectionFeePaise: 0, rateCard: [] });
    expect(out.buyRates).toEqual([
      { key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg", rate_paise: 1400, margin_paise: 200 },
      { key: "old_ac", en: "Old AC", hi: "पुराना AC", unit: "piece", rate_paise: 250050, margin_paise: 25000 },
    ]);
    expect(categoryInput.omit({ slug: true }).safeParse(out).success).toBe(true);
    // Back to the form: rupees again.
    const again = categoryToServiceForm({ ...ac, ...out, slug: "scrap-pickup", featuredLabelEn: null, featuredLabelHi: null });
    expect(again.buyRates[1]).toEqual({ key: "old_ac", en: "Old AC", hi: "पुराना AC", unit: "piece", rateRupees: 2500.5, marginRupees: 250 });
    // A repair service drops buying rates.
    expect(serviceFormToCategory(serviceForm.parse({ ...form, kind: "repair" })).buyRates).toEqual([]);
  });

  it("a scrap pickup needs a buying rate; rates stay ≤ ₹10,000 and keys unique", () => {
    const scrap = { ...asForm(), kind: "scrap" as const, buyRates: [] };
    expect(serviceForm.safeParse(scrap).error?.issues.map((i) => i.path.join("."))).toEqual(["buyRates"]);
    const high = { ...scrap, buyRates: [{ en: "Gold", hi: "सोना", unit: "kg" as const, rateRupees: 10_001, marginRupees: 0 }] };
    expect(serviceForm.safeParse(high).error?.issues.map((i) => i.path.join("."))).toEqual(["buyRates.0.rateRupees"]);
    const dup = { key: "x1", en: "X", hi: "X", unit: "kg" as const, rate_paise: 1, margin_paise: 0 };
    expect(categoryInput.safeParse({ ...ac, kind: "scrap", buyRates: [dup, dup] }).success).toBe(false);
  });

  it("the empty form for a new service is hidden and needs filling in", () => {
    expect(EMPTY_SERVICE_FORM.isActive).toBe(false);
    expect(serviceForm.safeParse(EMPTY_SERVICE_FORM).success).toBe(false);
  });
});
