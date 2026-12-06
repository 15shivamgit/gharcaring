import { describe, expect, it } from "vitest";
import { setReviewHiddenInput, submitReviewInput } from "./review";

// P6-T06: the review form's input (06 §14).

const ok = (input: unknown) => submitReviewInput.parse(input);
const bad = (input: unknown) => expect(submitReviewInput.safeParse(input).success).toBe(false);

describe("submitReviewInput", () => {
  it("stars only; tags default to none; the comment is trimmed, empty → none", () => {
    expect(ok({ rating: 5 })).toEqual({ rating: 5, tags: [], comment: null });
    expect(ok({ rating: 4, tags: ["punctual", "fair_price"], comment: "  Very good work  " })).toEqual({ rating: 4, tags: ["punctual", "fair_price"], comment: "Very good work" });
    expect(ok({ rating: 2, tags: ["late", "messy"], comment: "   " })).toEqual({ rating: 2, tags: ["late", "messy"], comment: null });
    expect(ok({ rating: 3, tags: null, comment: null }).tags).toEqual([]);
    expect(ok({ rating: 1, comment: "x".repeat(500) }).comment).toHaveLength(500);
  });

  it("refused: stars outside 1–5 or not whole, tags of the other kind, repeats, more than 5, a long comment", () => {
    for (const rating of [0, 6, 4.5, "5", null]) bad({ rating });
    bad({ rating: 5, tags: ["late"] });
    bad({ rating: 3, tags: ["punctual"] });
    bad({ rating: 5, tags: ["unknown"] });
    bad({ rating: 5, tags: ["polite", "polite"] });
    bad({ rating: 2, tags: ["late", "rude", "poor_work", "messy", "overpriced", "late"] });
    bad({ rating: 5, comment: "x".repeat(501) });
    bad({ rating: 5, tags: "punctual" });
  });
});

describe("setReviewHiddenInput", () => {
  it("hidden yes/no with an optional reason up to 200 characters", () => {
    expect(setReviewHiddenInput.parse({ hidden: true, reason: " Abusive words " })).toEqual({ hidden: true, reason: "Abusive words" });
    expect(setReviewHiddenInput.parse({ hidden: false })).toEqual({ hidden: false, reason: null });
    expect(setReviewHiddenInput.safeParse({ hidden: "yes" }).success).toBe(false);
    expect(setReviewHiddenInput.safeParse({ hidden: true, reason: "x".repeat(201) }).success).toBe(false);
  });
});
