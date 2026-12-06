import { describe, expect, it } from "vitest";
import { NEGATIVE_TAGS, POSITIVE_TAGS, REVIEW_WINDOW_MS, reviewBlock, roundedMean, tagsForRating } from "./rules";

// P6-T06: who may review when, the tags for a rating, and the shown average (06 §14).

describe("tagsForRating", () => {
  it("4–5 stars: the good ones; 1–3 stars: what went wrong", () => {
    expect([4, 5].map(tagsForRating)).toEqual([POSITIVE_TAGS, POSITIVE_TAGS]);
    expect([1, 2, 3].map(tagsForRating)).toEqual([NEGATIVE_TAGS, NEGATIVE_TAGS, NEGATIVE_TAGS]);
    expect(POSITIVE_TAGS).toEqual(["punctual", "polite", "skilled", "clean_work", "fair_price"]);
    expect(NEGATIVE_TAGS).toEqual(["late", "rude", "poor_work", "messy", "overpriced"]);
  });
});

describe("reviewBlock", () => {
  const completedAt = new Date("2026-12-01T10:00:00Z");
  const done = { status: "completed" as const, completedAt };
  const after = (ms: number) => new Date(completedAt.getTime() + ms);

  it("a completed booking, not reviewed, up to 30 days after: allowed", () => {
    expect(reviewBlock(done, { reviewed: false, now: after(0) })).toBeNull();
    expect(reviewBlock(done, { reviewed: false, now: after(REVIEW_WINDOW_MS) })).toBeNull();
  });

  it("why not: not completed, reviewed already, too late or no completion time", () => {
    expect(reviewBlock({ status: "in_repair", completedAt: null }, { reviewed: false, now: after(0) })).toBe("not_completed");
    expect(reviewBlock(done, { reviewed: true, now: after(0) })).toBe("reviewed");
    expect(reviewBlock(done, { reviewed: false, now: after(REVIEW_WINDOW_MS + 1) })).toBe("window_closed");
    expect(reviewBlock({ status: "completed", completedAt: null }, { reviewed: false })).toBe("window_closed");
  });

  it("defaults to now", () => {
    expect(reviewBlock({ status: "completed", completedAt: new Date() }, { reviewed: false })).toBeNull();
  });
});

describe("roundedMean", () => {
  it.each([
    [0, 0, 0],
    [5, 1, 5],
    [9, 2, 4.5],
    [13, 3, 4.3], // 4.333…
    [14, 3, 4.7], // 4.666…
    [17, 4, 4.3], // 4.25: half up
    [21, 20, 1.1], // 1.05: half up, where floats would say 1.0
    [3, 2, 1.5],
  ])("%i stars over %i reviews → %d", (total, n, expected) => {
    expect(roundedMean(total, n)).toBe(expected);
  });
});
