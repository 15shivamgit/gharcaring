import { describe, expect, it } from "vitest";
import { cityName, testimonialProblems } from "./testimonials";

// AC-T12 (09 §7.3): a testimonial is published only with a name, both texts and consent.

describe("testimonials", () => {
  it("testimonialProblems names what is missing", () => {
    expect(testimonialProblems({ name: "Ravi K.", textEn: "Quick and clean.", textHi: "जल्दी और साफ़।", rating: 5, consent: true })).toEqual([]);
    expect(testimonialProblems({ name: " ", textEn: "", textHi: "x", rating: 4, consent: false })).toEqual(["name", "textEn", "consent"]);
  });

  it("cityName shows a city key in the page's language", () => {
    expect(cityName("patna", "en")).toBe("Patna");
    expect(cityName("patna", "hi")).toBe("पटना");
    expect(cityName("atlantis", "en")).toBeNull();
    expect(cityName(null, "hi")).toBeNull();
  });
});
