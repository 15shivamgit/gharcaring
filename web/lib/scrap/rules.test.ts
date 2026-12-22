import { describe, expect, it } from "vitest";
import type { ScrapRate } from "@/lib/db/schema";
import { amountFor, gramsToKg, kgToGrams, priceScrap, SCRAP_MAX_GRAMS, SCRAP_MAX_LINES, totalGrams, validQty } from "./rules";

// P8-T18 (06 §16): the weigh screen and the server price a scrap pickup the same way.

const rates: ScrapRate[] = [
  { key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg", rate_paise: 1400, margin_paise: 200 },
  { key: "copper", en: "Copper", hi: "ताँबा", unit: "kg", rate_paise: 42000, margin_paise: 3000 },
  { key: "old_ac", en: "Old AC", hi: "पुराना AC", unit: "piece", rate_paise: 250000, margin_paise: 25000 },
];

describe("scrap rules", () => {
  it("reads kg as grams, up to 3 decimals, with a comma or a dot", () => {
    expect(kgToGrams("12.5")).toBe(12500);
    expect(kgToGrams(" 0,250 ")).toBe(250);
    expect(kgToGrams("7")).toBe(7000);
    expect(kgToGrams("1.2345")).toBeNull();
    expect(kgToGrams("-1")).toBeNull();
    expect(kgToGrams("abc")).toBeNull();
    expect(kgToGrams("")).toBeNull();
  });

  it("writes grams as kg without trailing zeros", () => {
    expect(gramsToKg(12500)).toBe("12.5");
    expect(gramsToKg(7000)).toBe("7");
    expect(gramsToKg(250)).toBe("0.25");
    expect(gramsToKg(1)).toBe("0.001");
  });

  it("prices kg by the gram (rounded) and pieces by the count", () => {
    expect(amountFor("kg", 1400, 12500)).toBe(17500);
    expect(amountFor("kg", 1400, 333)).toBe(466); // 466.2 → 466
    expect(amountFor("piece", 250000, 2)).toBe(500000);
  });

  it("limits quantities: 1 g – 2,000 kg, 1 – 100 pieces, whole numbers", () => {
    expect(validQty("kg", 1)).toBe(true);
    expect(validQty("kg", SCRAP_MAX_GRAMS)).toBe(true);
    expect(validQty("kg", SCRAP_MAX_GRAMS + 1)).toBe(false);
    expect(validQty("kg", 0)).toBe(false);
    expect(validQty("piece", 100)).toBe(true);
    expect(validQty("piece", 101)).toBe(false);
    expect(validQty("piece", 1.5)).toBe(false);
  });

  it("prices an offer from the published rates, with GharCare's margin", () => {
    const priced = priceScrap(rates, [
      { key: "newspaper", qty: 12500 },
      { key: "old_ac", qty: 1 },
    ]);
    expect(priced).toEqual({
      items: [
        { key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg", qty: 12500, rate_paise: 1400, margin_paise: 200, amount_paise: 17500, margin_amount_paise: 2500 },
        { key: "old_ac", en: "Old AC", hi: "पुराना AC", unit: "piece", qty: 1, rate_paise: 250000, margin_paise: 25000, amount_paise: 250000, margin_amount_paise: 25000 },
      ],
      totalPaise: 267500,
      marginPaise: 27500,
    });
    expect(totalGrams(priced!.items)).toBe(12500);
  });

  it("refuses unknown or repeated keys, bad quantities, no lines, too many lines or too much money", () => {
    expect(priceScrap(rates, [])).toBeNull();
    expect(priceScrap(rates, [{ key: "gold", qty: 1 }])).toBeNull();
    expect(priceScrap(rates, [{ key: "copper", qty: 10 }, { key: "copper", qty: 10 }])).toBeNull();
    expect(priceScrap(rates, [{ key: "old_ac", qty: 0 }])).toBeNull();
    expect(priceScrap(rates, Array.from({ length: SCRAP_MAX_LINES + 1 }, () => ({ key: "copper", qty: 1 })))).toBeNull();
    // 2,000 kg of copper = ₹8,40,000: over the ₹1,00,000 limit.
    expect(priceScrap(rates, [{ key: "copper", qty: SCRAP_MAX_GRAMS }])).toBeNull();
  });
});
