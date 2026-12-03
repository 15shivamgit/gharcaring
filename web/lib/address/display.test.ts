import { describe, expect, it } from "vitest";
import { cityChoice, cityFromChoice, displayCity, displayLabel, labelChoice, labelFromChoice } from "./display";

const t = { home: "घर", office: "ऑफ़िस" };

describe("address labels", () => {
  it("round-trips presets and custom text", () => {
    expect(labelChoice("Home")).toBe("home");
    expect(labelChoice("Office")).toBe("office");
    expect(labelChoice("Parents")).toBe("other");
    expect(labelChoice(undefined)).toBe("home");
    expect(labelFromChoice("office", "ignored")).toBe("Office");
    expect(labelFromChoice("other", "Parents")).toBe("Parents");
  });

  it("translates presets only", () => {
    expect(displayLabel("Home", t)).toBe("घर");
    expect(displayLabel("Parents", t)).toBe("Parents");
  });
});

describe("address cities", () => {
  it("maps known cities to keys and back to the English name", () => {
    expect(cityChoice("Begusarai")).toBe("begusarai");
    expect(cityChoice("patna")).toBe("patna");
    expect(cityChoice("Bakhri")).toBe("other");
    expect(cityChoice(null)).toBe("begusarai");
    expect(cityFromChoice("patna", "x")).toBe("Patna");
    expect(cityFromChoice("other", "Bakhri")).toBe("Bakhri");
  });

  it("shows known cities in the page language", () => {
    expect(displayCity("Begusarai", "hi")).toBe("बेगूसराय");
    expect(displayCity("Begusarai", "en")).toBe("Begusarai");
    expect(displayCity("Bakhri", "hi")).toBe("Bakhri");
  });
});
