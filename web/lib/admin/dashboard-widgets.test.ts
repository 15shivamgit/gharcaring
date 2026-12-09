import { describe, expect, it } from "vitest";
import { dashboardWidgets, pickCity, projectPoints, sparklinePath, topWithOther, trend, weekStart, WIDGET_ROLES } from "./dashboard-widgets";

// AC-T03 (09 §4): widgets per role and the dashboard's small sums.

describe("dashboardWidgets", () => {
  it("follows the 09 §4 table", () => {
    expect([...dashboardWidgets("super_admin")]).toEqual(["kpis", "revenue", "attention", "partnersNow", "todayBreakdown", "weekly"]);
    expect([...dashboardWidgets("ops_manager")]).toEqual(["kpis", "revenue", "attention", "partnersNow", "todayBreakdown", "weekly"]);
    expect([...dashboardWidgets("ops_agent")]).toEqual(["kpis", "attention", "partnersNow"]);
    expect([...dashboardWidgets("finance")]).toEqual(["kpis", "revenue", "finance"]);
    expect([...dashboardWidgets("field_agent")]).toEqual(["fieldAgent"]);
    expect([...dashboardWidgets("content_editor")]).toEqual(["content"]);
    expect(dashboardWidgets(null).size).toBe(0);
    expect(dashboardWidgets(undefined).size).toBe(0);
    expect(WIDGET_ROLES.revenue).not.toContain("ops_agent");
  });
});

describe("trend", () => {
  it("up, down, same, or nothing to compare with", () => {
    expect(trend(56, 50)).toEqual({ kind: "up", percent: 12 });
    expect(trend(40, 50)).toEqual({ kind: "down", percent: 20 });
    expect(trend(5, 5)).toEqual({ kind: "same", percent: 0 });
    expect(trend(1001, 1000)).toEqual({ kind: "same", percent: 0 });
    expect(trend(3, 0)).toEqual({ kind: "none" });
  });
});

describe("sparklinePath", () => {
  it("draws left to right, the highest value at the top", () => {
    expect(sparklinePath([0, 5, 10], 100, 20)).toBe("M0 20 L50 10 L100 0");
    expect(sparklinePath([0, 0], 100, 20)).toBe("M0 20 L100 20");
    expect(sparklinePath([4], 100, 20)).toBe("M50 0");
    expect(sparklinePath([], 100, 20)).toBe("");
  });
});

describe("projectPoints", () => {
  it("keeps the shape, same scale both ways, centred", () => {
    const pts = projectPoints(
      [
        { lat: 25, lng: 86, kind: "online" },
        { lat: 25.1, lng: 86, kind: "job" },
      ],
      200,
      100,
      10,
    );
    // Only a north–south spread: the height sets the scale, both dots sit on the centre line.
    expect(pts).toEqual([
      { kind: "online", x: 100, y: 90 },
      { kind: "job", x: 100, y: 10 },
    ]);
    const wide = projectPoints(
      [
        { lat: 0, lng: 0, kind: "a" },
        { lat: 0, lng: 1, kind: "a" },
      ],
      200,
      100,
      10,
    );
    expect(wide.map((p) => [p.x, p.y])).toEqual([
      [10, 50],
      [190, 50],
    ]);
    expect(projectPoints([{ lat: 25, lng: 86, kind: "a" }], 200, 100, 10)).toEqual([{ kind: "a", x: 100, y: 50 }]);
    expect(projectPoints([], 200, 100, 10)).toEqual([]);
  });
});

describe("weekStart", () => {
  it("is the Monday of that week", () => {
    expect(weekStart("2026-12-09")).toBe("2026-12-07"); // Wednesday
    expect(weekStart("2026-12-07")).toBe("2026-12-07"); // Monday
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // Sunday
  });
});

describe("pickCity", () => {
  it("only a city the staff member may pick", () => {
    expect(pickCity("Patna", ["Begusarai", "Patna"])).toBe("Patna");
    expect(pickCity("Munger", ["Begusarai"])).toBeNull();
    expect(pickCity(["Patna"], ["Patna"])).toBeNull();
    expect(pickCity(undefined, ["Patna"])).toBeNull();
    expect(pickCity("", ["Patna"])).toBeNull();
  });
});

describe("topWithOther", () => {
  it("biggest first, the rest summed", () => {
    expect(topWithOther([{ n: 1 }, { n: 5 }, { n: 3 }], 2)).toEqual({ rows: [{ n: 5 }, { n: 3 }], other: 1 });
    expect(topWithOther([{ n: 1 }], 2)).toEqual({ rows: [{ n: 1 }], other: null });
  });
});
