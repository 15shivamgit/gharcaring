import { describe, expect, it } from "vitest";
import { BADGE_MAX, badgeText, groupByDay } from "./centre";

// P6-T04: the notification centre's day groups and the Alerts badge (08 §1.3).

const labels = { today: "Today", yesterday: "Yesterday" };
// 6 Dec 2026, 00:30 IST = 5 Dec 19:00 UTC: just past midnight in India.
const NOW = new Date("2026-12-05T19:00:00Z");
const at = (iso: string, id: string) => ({ id, createdAt: new Date(iso) });

describe("groupByDay", () => {
  it("India days, newest first: Today, Yesterday, then the date", () => {
    const items = [
      at("2026-12-05T18:45:00Z", "a"), // 6 Dec 00:15 IST → today
      at("2026-12-05T18:00:00Z", "b"), // 5 Dec 23:30 IST → yesterday, though the same UTC day as "a"
      at("2026-12-04T19:00:00Z", "c"), // 5 Dec 00:30 IST → yesterday
      at("2026-12-04T18:00:00Z", "d"), // 4 Dec 23:30 IST
      at("2026-11-20T06:00:00Z", "e"),
    ];
    const groups = groupByDay(items, { now: NOW, locale: "en", ...labels });
    expect(groups.map((g) => [g.day, g.label, g.items.map((i) => i.id).join("")])).toEqual([
      ["2026-12-06", "Today", "a"],
      ["2026-12-05", "Yesterday", "bc"],
      ["2026-12-04", "Fri, 4 Dec", "d"],
      ["2026-11-20", "Fri, 20 Nov", "e"],
    ]);
  });

  it("dates in the reader's language; nothing → no groups", () => {
    const [group] = groupByDay([at("2026-11-20T06:00:00Z", "e")], { now: NOW, locale: "hi", today: "आज", yesterday: "कल" });
    expect(group!.label).toBe("शुक्र, 20 नव॰");
    expect(groupByDay([], { now: NOW, locale: "en", ...labels })).toEqual([]);
  });
});

describe("badgeText", () => {
  it("nothing at 0, then 1–9, then 9+", () => {
    expect([0, -1, 0.5, Number.NaN].map(badgeText)).toEqual([null, null, null, null]);
    expect(badgeText(1)).toBe("1");
    expect(badgeText(BADGE_MAX)).toBe("9");
    expect(badgeText(10)).toBe("9+");
    expect(badgeText(250)).toBe("9+");
  });
});
