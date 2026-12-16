import { describe, expect, it } from "vitest";
import {
  addCounts,
  belowThresholds,
  cityTotals,
  DEFAULT_QUALITY_QUERY,
  EMPTY_COUNTS,
  isPaused,
  metricsOf,
  PAUSE_MS,
  parseQualityQuery,
  qualityHref,
  sortQualityRows,
  type RawCounts,
  type Thresholds,
} from "./performance";

// AC-T06 (09 §6.3): partner performance metrics, thresholds, the Quality list's sorting, pauses.

const counts = (over: Partial<RawCounts> = {}): RawCounts => ({ ...EMPTY_COUNTS, ...over });
const T: Thresholds = { minRating: 3.8, maxDropPercent: 15, minAcceptancePercent: 50, minOnTimePercent: 80, maxOutOfRange: 3, minSample: 5 };

describe("metricsOf", () => {
  it("percentages are whole numbers, the rating has one decimal, response is mean seconds", () => {
    const m = metricsOf(
      counts({ offers: 3, accepted: 2, responded: 3, responseSeconds: 100, assigned: 6, dropped: 1, arrivals: 3, onTime: 2, ratings: 3, ratingTotal: 13, completed: 4, revisits: 1, outOfRange: 2, complaints: 1 }),
    );
    expect(m).toEqual({ acceptance: 67, responseSeconds: 33, drop: 17, onTime: 67, rating: 4.3, complaints: 25, revisit: 25, outOfRange: 2, jobs: 4 });
  });

  it("nothing measured yet → null rates (counts stay numbers)", () => {
    expect(metricsOf(EMPTY_COUNTS)).toEqual({ acceptance: null, responseSeconds: null, drop: null, onTime: null, rating: null, complaints: null, revisit: null, outOfRange: 0, jobs: 0 });
  });
});

describe("addCounts / cityTotals", () => {
  it("adds every count; city averages are ratios of totals, not averages of percentages", () => {
    expect(addCounts(counts({ offers: 1, accepted: 1 }), counts({ offers: 9, ratings: 2 }))).toEqual(counts({ offers: 10, accepted: 1, ratings: 2 }));
    const totals = cityTotals([
      { city: "Begusarai", counts: counts({ offers: 2, accepted: 2 }) },
      { city: "Begusarai", counts: counts({ offers: 8, accepted: 0 }) },
      { city: null, counts: counts({ offers: 1 }) },
    ]);
    expect(metricsOf(totals.get("Begusarai")!).acceptance).toBe(20); // not (100 + 0) / 2
    expect(totals.get("")).toEqual(counts({ offers: 1 }));
  });
});

describe("belowThresholds", () => {
  it("flags each threshold once its own count reaches the sample size", () => {
    expect(
      belowThresholds(counts({ ratings: 5, ratingTotal: 18, assigned: 5, dropped: 1, offers: 5, accepted: 2, arrivals: 5, onTime: 3, outOfRange: 4 }), T),
    ).toEqual(["rating", "drop", "acceptance", "onTime", "outOfRange"]);
  });

  it("not below at the threshold itself; too few to judge is never flagged (out-of-range needs no sample)", () => {
    // 3.8 exactly, 15% exactly needs 20 jobs (3/20), 50% and 80% exactly, 3 out-of-range = the limit.
    expect(belowThresholds(counts({ ratings: 5, ratingTotal: 19, assigned: 20, dropped: 3, offers: 10, accepted: 5, arrivals: 5, onTime: 4, outOfRange: 3 }), T)).toEqual([]);
    expect(belowThresholds(counts({ ratings: 4, ratingTotal: 4, assigned: 4, dropped: 4, offers: 4, arrivals: 4 }), T)).toEqual([]);
    expect(belowThresholds(counts({ outOfRange: 4 }), T)).toEqual(["outOfRange"]);
  });
});

describe("Quality list query", () => {
  it("parses sort, direction, city and the flagged switch; anything else falls back", () => {
    expect(parseQualityQuery({ sort: "drop", dir: "desc", city: " Begusarai ", flagged: "1" })).toEqual({ sort: "drop", dir: "desc", city: "Begusarai", flagged: true });
    expect(parseQualityQuery({ sort: ["onTime", "x"], dir: "sideways", city: "  " })).toEqual({ sort: "onTime", dir: "asc", city: null, flagged: false });
    expect(parseQualityQuery({ sort: "toString" })).toEqual(DEFAULT_QUALITY_QUERY);
    expect(parseQualityQuery({ city: "x".repeat(80) }).city).toHaveLength(64);
  });

  it("a header link flips the current column, starts others worst-first (low rates, high drops; name A→Z), keeps city and flagged", () => {
    const q = { sort: "rating" as const, dir: "asc" as const, city: "Patna", flagged: true };
    expect(qualityHref("/en/admin/quality", q, "rating")).toBe("/en/admin/quality?sort=rating&dir=desc&city=Patna&flagged=1");
    expect(qualityHref("/en/admin/quality", { ...q, dir: "desc" }, "rating")).toBe("/en/admin/quality?sort=rating&dir=asc&city=Patna&flagged=1");
    expect(qualityHref("/en/admin/quality", DEFAULT_QUALITY_QUERY, "drop")).toBe("/en/admin/quality?sort=drop&dir=desc");
    expect(qualityHref("/en/admin/quality", DEFAULT_QUALITY_QUERY, "name")).toBe("/en/admin/quality?sort=name&dir=asc");
    expect(qualityHref("/en/admin/quality", DEFAULT_QUALITY_QUERY, "acceptance")).toBe("/en/admin/quality?sort=acceptance&dir=asc");
  });

  it("sorts by a metric either way with empty values last, ties by name; or by name", () => {
    const row = (id: string, name: string | null, rating: number | null) => ({ id, name, metrics: { ...metricsOf(EMPTY_COUNTS), rating } });
    const rows = [row("1", "Mohan", 4.5), row("2", null, null), row("3", "Arjun", 3.1), row("4", "Bablu", 4.5), row("5", "Chhotu", null)];
    expect(sortQualityRows(rows, "rating", "asc").map((r) => r.id)).toEqual(["3", "4", "1", "2", "5"]);
    expect(sortQualityRows(rows, "rating", "desc").map((r) => r.id)).toEqual(["4", "1", "3", "2", "5"]);
    expect(sortQualityRows(rows, "name", "asc").map((r) => r.id)).toEqual(["2", "3", "4", "5", "1"]);
    expect(sortQualityRows([row("b", "Same", 4), row("a", "Same", 4)], "rating", "asc").map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("pauses", () => {
  it("lengths in hours; paused only while the end is in the future", () => {
    expect(Object.values(PAUSE_MS).map((ms) => ms / 3_600_000)).toEqual([4, 24, 72, 168]);
    const now = new Date("2026-12-10T10:00:00Z");
    expect(isPaused(new Date("2026-12-10T10:00:01Z"), now)).toBe(true);
    expect(isPaused(now, now)).toBe(false);
    expect(isPaused(null, now)).toBe(false);
  });
});
