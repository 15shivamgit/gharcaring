import { describe, expect, it } from "vitest";
import { beginJourney, journeyActive } from "./journey-state";

// P5-T03: the location beacon pauses while any journey is tracked.

describe("journey state", () => {
  it("active while at least one journey is tracked; ending twice counts once", () => {
    expect(journeyActive()).toBe(false);
    const endA = beginJourney();
    const endB = beginJourney();
    expect(journeyActive()).toBe(true);
    endA();
    endA();
    expect(journeyActive()).toBe(true);
    endB();
    expect(journeyActive()).toBe(false);
  });
});

describe("the shared fix (P5-T04)", () => {
  it("tells every listener about a new fix until it unsubscribes", async () => {
    const { currentFix, publishFix, subscribeFix } = await import("./journey-state");
    const heard: unknown[] = [];
    const stop = subscribeFix(() => heard.push(currentFix()));
    expect(currentFix()).toBeNull();
    const fix = { lat: 25.4, lng: 86.1, heading: null, at: 1 };
    publishFix(fix);
    stop();
    publishFix(null);
    expect(heard).toEqual([fix]);
    expect(currentFix()).toBeNull();
  });
});
