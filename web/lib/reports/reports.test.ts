import { describe, expect, it } from "vitest";
import { daysIn, daysOf, parseReportFilters, reportCities, reportRange, weekStart, REPORT_MAX_DAYS } from "./filters";
import { emptyCounts, funnelGroups, funnelSteps, percent } from "./funnel";
import { mapsWeeks } from "./maps";

// P8-T14 (09 §6.7): the report filters, the funnel's maths and the maps trigger.

const NOW = new Date("2026-12-20T06:00:00Z"); // 20 Dec, 11:30 IST

describe("parseReportFilters", () => {
  it("defaults to the 7 days ending today, nothing else picked", () => {
    expect(parseReportFilters({}, NOW)).toEqual({ from: "2026-12-14", to: "2026-12-20", city: null, service: null, source: null, locale: null, bookingSource: null });
  });

  it("reads every filter and refuses odd values", () => {
    const f = parseReportFilters({ from: "2026-12-01", to: "2026-12-10", city: " Patna ", service: "ac-repair", source: "google", lang: "hi", bookingSource: "phone" }, NOW);
    expect(f).toEqual({ from: "2026-12-01", to: "2026-12-10", city: "Patna", service: "ac-repair", source: "google", locale: "hi", bookingSource: "phone" });
    const odd = parseReportFilters({ from: "2026-13-01", to: "2027-01-01", city: 5, service: "ac repair", source: "a?b", lang: "fr", bookingSource: "fax" }, NOW);
    expect(odd).toEqual({ from: "2026-12-14", to: "2026-12-20", city: null, service: null, source: null, locale: null, bookingSource: null });
  });

  it("puts from back to to, and keeps the range within 180 days", () => {
    expect(parseReportFilters({ from: "2026-12-15", to: "2026-12-10" }, NOW)).toMatchObject({ from: "2026-12-10", to: "2026-12-10" });
    const long = parseReportFilters({ from: "2025-01-01", to: "2026-12-20" }, NOW);
    expect(daysIn(long.from, long.to)).toBe(REPORT_MAX_DAYS);
    expect(long.from).toBe("2026-06-24");
  });
});

describe("dates and cities", () => {
  it("ranges, days and weeks are IST", () => {
    expect(reportRange("2026-12-01", "2026-12-02")).toEqual({ start: new Date("2026-11-30T18:30:00Z"), end: new Date("2026-12-02T18:30:00Z") });
    expect(daysOf("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(daysIn("2026-12-01", "2026-12-07")).toBe(7);
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday → the Monday before
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(weekStart("2026-12-16")).toBe("2026-12-14");
  });

  it("a city counts only inside the scope", () => {
    expect(reportCities(null, null)).toBeNull();
    expect(reportCities(null, "Patna")).toEqual(["Patna"]);
    expect(reportCities(["Begusarai"], "Patna")).toEqual(["Begusarai"]);
    expect(reportCities(["Begusarai", "Patna"], "Patna")).toEqual(["Patna"]);
  });
});

describe("funnel", () => {
  it("share, conversion and drop-off per stage", () => {
    expect(funnelSteps({ viewed: 200, step1: 100, step2: 50, step3: 40, confirmed: 30 })).toEqual([
      { stage: "viewed", n: 200, ofStart: 100, fromPrev: null, dropOff: null },
      { stage: "step1", n: 100, ofStart: 50, fromPrev: 50, dropOff: 50 },
      { stage: "step2", n: 50, ofStart: 25, fromPrev: 50, dropOff: 50 },
      { stage: "step3", n: 40, ofStart: 20, fromPrev: 80, dropOff: 20 },
      { stage: "confirmed", n: 30, ofStart: 15, fromPrev: 75, dropOff: 25 },
    ]);
  });

  it("nobody: no percentages", () => {
    expect(funnelSteps(emptyCounts()).map((s) => [s.ofStart, s.fromPrev, s.dropOff])).toEqual([
      [null, null, null],
      [null, null, null],
      [null, null, null],
      [null, null, null],
      [null, null, null],
    ]);
    expect(percent(1, 3)).toBe(33);
  });

  it("groups: largest first, ties by name", () => {
    expect(
      funnelGroups([
        { key: "b", viewed: 5, confirmed: 1 },
        { key: "a", viewed: 5, confirmed: 0 },
        { key: "c", viewed: 9, confirmed: 3 },
      ]),
    ).toEqual([
      { key: "c", viewed: 9, confirmed: 3, conversion: 33 },
      { key: "a", viewed: 5, confirmed: 0, conversion: 0 },
      { key: "b", viewed: 5, confirmed: 1, conversion: 20 },
    ]);
  });
});

describe("mapsWeeks (ADR-006 trigger 1)", () => {
  const w = (over: Partial<Parameters<typeof mapsWeeks>[0][number]>) => ({ city: "Begusarai", week: "2026-12-14", found: 0, notFound: 0, noResults: 0, errors: 0, ...over });

  it("red only with 30+ searched pins and more than 15% not found", () => {
    const [few, under, over] = mapsWeeks([w({ week: "2026-12-14", found: 20, notFound: 9 }), w({ week: "2026-12-07", found: 51, notFound: 9 }), w({ week: "2026-11-30", found: 50, notFound: 10 })]);
    expect(few).toMatchObject({ searched: 29, notFoundPercent: 31, red: false });
    expect(under).toMatchObject({ searched: 60, notFoundPercent: 15, red: false });
    expect(over).toMatchObject({ searched: 60, notFoundPercent: 17, red: true });
  });

  it("red when errors pass 2% of searched pins; nothing searched → no percent", () => {
    expect(mapsWeeks([w({ found: 100, errors: 3 })])[0]).toMatchObject({ errorPercent: 3, red: true });
    expect(mapsWeeks([w({ found: 100, errors: 2 })])[0]!.red).toBe(false);
    expect(mapsWeeks([w({ noResults: 4, errors: 1 })])[0]).toMatchObject({ searched: 0, notFoundPercent: null, errorPercent: null, red: false });
  });

  it("newest week first, then by city", () => {
    const rows = mapsWeeks([w({ city: "Patna", week: "2026-12-07" }), w({ city: "Patna", week: "2026-12-14" }), w({ city: "Begusarai", week: "2026-12-14" })]);
    expect(rows.map((r) => `${r.week} ${r.city}`)).toEqual(["2026-12-14 Begusarai", "2026-12-14 Patna", "2026-12-07 Patna"]);
  });
});
