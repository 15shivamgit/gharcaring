import { describe, expect, it } from "vitest";
import { staffCitiesText, staffCityOptions } from "./staff";

describe("staff cities", () => {
  it("labels our cities in the page's language", () => {
    expect(staffCityOptions("en")[0]).toEqual({ value: "Begusarai", label: "Begusarai" });
    expect(staffCityOptions("hi")[0]).toEqual({ value: "Begusarai", label: "बेगूसराय" });
  });

  it("shows 'all cities' for none, else the labels; an unknown name as it is", () => {
    expect(staffCitiesText([], "en", "All cities")).toBe("All cities");
    expect(staffCitiesText(["Begusarai", "Patna"], "hi", "सभी")).toBe("बेगूसराय, पटना");
    expect(staffCitiesText(["Gaya"], "en", "All cities")).toBe("Gaya");
  });
});
