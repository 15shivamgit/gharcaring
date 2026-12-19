import { describe, expect, it } from "vitest";
import { groupOf, isTravelling, shownGroup, LIVE_MAP_STATUSES, parseLiveMapStatus, statusesOf } from "./live-map";

// P5-T07 (07 §8): the live map's status groups and filter.

describe("live map rules", () => {
  it("every unfinished status, waiting first; finished ones have no group", () => {
    expect(LIVE_MAP_STATUSES).toEqual(["pending", "assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"]);
    expect(LIVE_MAP_STATUSES.map(groupOf)).toEqual(["waiting", "assigned", "travelling", "travelling", "working", "working", "working"]);
    expect(groupOf("completed")).toBeNull();
    expect(groupOf("cancelled")).toBeNull();
    expect(shownGroup("pending")).toBe("waiting");
    expect(shownGroup("completed")).toBe("assigned");
  });

  it("the filter: a group's statuses, or all; anything else is all", () => {
    expect(statusesOf("all")).toBe(LIVE_MAP_STATUSES);
    expect(statusesOf("travelling")).toEqual(["on_the_way", "arrived"]);
    expect(["waiting", "assigned", "travelling", "working"].map(parseLiveMapStatus)).toEqual(["waiting", "assigned", "travelling", "working"]);
    expect([null, undefined, "", "all", "completed", 3].map(parseLiveMapStatus)).toEqual(["all", "all", "all", "all", "all", "all"]);
  });

  it("travelling = a live point to follow", () => {
    expect(isTravelling("on_the_way")).toBe(true);
    expect(isTravelling("arrived")).toBe(true);
    expect(isTravelling("assigned")).toBe(false);
    expect(isTravelling("inspecting")).toBe(false);
  });
});
