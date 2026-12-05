import { describe, expect, it } from "vitest";
import { dispatchScore, rankCandidates, type CandidateFacts } from "./dispatch-score";

// The dispatch score (06-module-booking §4, P4-T07).

const W = { distance: 0.6, rating: 0.3, acceptance: 0.1, inHouse: 0.2 };
const OPTS = { radiusKm: 10, weights: W, preferInHouse: true };
const base: CandidateFacts = { mechanicId: "a", distanceKm: 2, ratingAvg: 0, ratingCount: 0, offers30d: 0, accepted30d: 0, inHouse: false };

describe("dispatchScore", () => {
  it("adds distance, rating and acceptance by weight", () => {
    // 0.6 × 0.8 + 0.3 × 4.5/5 + 0.1 × 8/10
    expect(dispatchScore({ ...base, ratingAvg: 4.5, ratingCount: 12, offers30d: 10, accepted30d: 8 }, OPTS)).toBeCloseTo(0.48 + 0.27 + 0.08, 10);
  });

  it("counts a new mechanic as 4.0 stars and 0.8 acceptance until there is enough history", () => {
    expect(dispatchScore({ ...base, ratingAvg: 1, ratingCount: 4, offers30d: 4, accepted30d: 0 }, OPTS)).toBeCloseTo(0.48 + 0.24 + 0.08, 10);
  });

  it("gives in-house technicians the bonus only while the setting is on", () => {
    expect(dispatchScore({ ...base, inHouse: true }, OPTS) - dispatchScore(base, OPTS)).toBeCloseTo(0.2, 10);
    expect(dispatchScore({ ...base, inHouse: true }, { ...OPTS, preferInHouse: false })).toBeCloseTo(dispatchScore(base, OPTS), 10);
  });

  it("never lets distance go below zero or above one", () => {
    expect(dispatchScore({ ...base, distanceKm: 15 }, OPTS)).toBeCloseTo(0.24 + 0.08, 10);
    expect(dispatchScore({ ...base, distanceKm: 0 }, OPTS)).toBeCloseTo(0.6 + 0.24 + 0.08, 10);
  });
});

describe("rankCandidates", () => {
  it("puts an in-house technician 1 km further ahead of a partner while the setting is on, not when off", () => {
    const partner = { ...base, mechanicId: "partner", distanceKm: 1 };
    const inHouse = { ...base, mechanicId: "in-house", distanceKm: 2, inHouse: true };
    expect(rankCandidates([partner, inHouse], OPTS).map((c) => c.mechanicId)).toEqual(["in-house", "partner"]);
    expect(rankCandidates([partner, inHouse], { ...OPTS, preferInHouse: false }).map((c) => c.mechanicId)).toEqual(["partner", "in-house"]);
  });

  it("breaks ties by distance, then id", () => {
    const far = { ...base, mechanicId: "a", distanceKm: 3, ratingAvg: 5, ratingCount: 10 }; // 0.42 + 0.3 + 0.08
    const near = { ...base, mechanicId: "b", distanceKm: 2 }; // 0.48 + 0.24 + 0.08
    expect(rankCandidates([far, near], OPTS).map((c) => c.mechanicId)).toEqual(["b", "a"]);
    expect(rankCandidates([{ ...base, mechanicId: "z" }, { ...base, mechanicId: "y" }], OPTS).map((c) => c.mechanicId)).toEqual(["y", "z"]);
  });
});
