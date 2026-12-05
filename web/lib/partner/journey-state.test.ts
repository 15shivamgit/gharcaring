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
