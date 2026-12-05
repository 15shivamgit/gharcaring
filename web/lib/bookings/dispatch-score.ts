/*
 * Dispatch score (06-module-booking §4, P4-T07). Pure, so it can be unit-tested and explained:
 *
 *   score = w.distance   × (1 − distance_km / radius_km)
 *         + w.rating     × rating / 5           (4.0 until 5 reviews)
 *         + w.acceptance × accepted / offers    (last 30 days; 0.8 until 5 answered offers)
 *         + w.inHouse    if in-house and dispatch_prefer_in_house is on (ADR-028)
 */

export type ScoreWeights = { distance: number; rating: number; acceptance: number; inHouse: number };

export const NEW_MECHANIC_RATING = 4;
export const MIN_REVIEWS_FOR_RATING = 5;
export const ACCEPTANCE_PRIOR = 0.8;
export const MIN_OFFERS_FOR_ACCEPTANCE = 5;

export type CandidateFacts = {
  mechanicId: string;
  distanceKm: number;
  ratingAvg: number;
  ratingCount: number;
  /** Offers accepted, rejected or let expire in the last 30 days. */
  offers30d: number;
  accepted30d: number;
  inHouse: boolean;
};

export type ScoreOptions = { radiusKm: number; weights: ScoreWeights; preferInHouse: boolean };

export function dispatchScore(c: CandidateFacts, { radiusKm, weights, preferInHouse }: ScoreOptions): number {
  const distance = Math.min(1, Math.max(0, 1 - c.distanceKm / radiusKm));
  const rating = (c.ratingCount >= MIN_REVIEWS_FOR_RATING ? c.ratingAvg : NEW_MECHANIC_RATING) / 5;
  const acceptance = c.offers30d >= MIN_OFFERS_FOR_ACCEPTANCE ? c.accepted30d / c.offers30d : ACCEPTANCE_PRIOR;
  const bonus = c.inHouse && preferInHouse ? weights.inHouse : 0;
  return weights.distance * distance + weights.rating * rating + weights.acceptance * acceptance + bonus;
}

/** Scores closer than this are equal (floating-point sums). */
const SAME_SCORE = 1e-9;

/** Best first; equal scores → nearer first, then by id (stable). */
export function rankCandidates<T extends CandidateFacts>(list: readonly T[], options: ScoreOptions): (T & { score: number })[] {
  return list
    .map((c) => ({ ...c, score: dispatchScore(c, options) }))
    .sort((a, b) =>
      Math.abs(b.score - a.score) > SAME_SCORE ? b.score - a.score : a.distanceKm - b.distanceKm || a.mechanicId.localeCompare(b.mechanicId),
    );
}
