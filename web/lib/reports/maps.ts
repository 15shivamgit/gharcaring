import { percent } from "./funnel";

/*
 * Maps quality per city and week (P8-T14, ADR-006 trigger 1, 05 §4 "Ola quality baseline"):
 * red when a week has ≥ 30 searched pins and more than 15% of them `not_found`, or when lookup
 * errors exceed 2% of the searched pins (there is no event per search, so pins stand in).
 */

export const MAPS_MIN_PINS = 30;
export const MAPS_NOT_FOUND_LIMIT = 15;
export const MAPS_ERROR_LIMIT = 2;

export type MapsWeekInput = { city: string; week: string; found: number; notFound: number; noResults: number; errors: number };
export type MapsWeek = MapsWeekInput & {
  searched: number;
  notFoundPercent: number | null;
  errorPercent: number | null;
  red: boolean;
};

function exceeds(part: number, whole: number, limit: number): boolean {
  return whole > 0 && (part / whole) * 100 > limit;
}

export function mapsWeeks(rows: readonly MapsWeekInput[]): MapsWeek[] {
  return rows
    .map((r) => {
      const searched = r.found + r.notFound;
      const red = (searched >= MAPS_MIN_PINS && exceeds(r.notFound, searched, MAPS_NOT_FOUND_LIMIT)) || exceeds(r.errors, searched, MAPS_ERROR_LIMIT);
      return { ...r, searched, notFoundPercent: percent(r.notFound, searched), errorPercent: percent(r.errors, searched), red };
    })
    .sort((a, b) => b.week.localeCompare(a.week) || a.city.localeCompare(b.city));
}
