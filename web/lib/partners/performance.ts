/*
 * Partner performance (AC-T06, 09 §6.3 "How AC-T06 builds it"). Pure: lib/data/mechanic-performance.ts
 * reads the raw 30-day counts, this module turns them into the metrics, the city averages (ratios of
 * totals), the threshold flags, the Quality list's sorting and the pause lengths.
 */

export const PERFORMANCE_WINDOW_DAYS = 30;
export const PERFORMANCE_WINDOW_MS = PERFORMANCE_WINDOW_DAYS * 24 * 60 * 60_000;

/** What one technician (or a whole city) did in the window. */
export type RawCounts = {
  /** Offers that ended as accepted, rejected or expired. */
  offers: number;
  accepted: number;
  /** Accepted and rejected offers, and their response seconds added up. */
  responded: number;
  responseSeconds: number;
  /** Jobs given to them (assigned / reassigned to them) and jobs taken off them. */
  assigned: number;
  dropped: number;
  /** Their bookings that reached `arrived`, and of those, before the slot ended. */
  arrivals: number;
  onTime: number;
  /** Visible reviews: count and the ratings added up. */
  ratings: number;
  ratingTotal: number;
  /** Jobs completed, and warranty re-visits of their jobs. */
  completed: number;
  revisits: number;
  /** Their bookings flagged `estimate_out_of_range`. */
  outOfRange: number;
  /** Complaints raised about their jobs (P8-T03). */
  complaints: number;
};

export const EMPTY_COUNTS: Readonly<RawCounts> = Object.freeze({
  offers: 0,
  accepted: 0,
  responded: 0,
  responseSeconds: 0,
  assigned: 0,
  dropped: 0,
  arrivals: 0,
  onTime: 0,
  ratings: 0,
  ratingTotal: 0,
  completed: 0,
  revisits: 0,
  outOfRange: 0,
  complaints: 0,
});

export function addCounts(a: RawCounts, b: RawCounts): RawCounts {
  const sum = { ...EMPTY_COUNTS };
  for (const key of Object.keys(sum) as (keyof RawCounts)[]) sum[key] = a[key] + b[key];
  return sum;
}

/** The metrics shown: percentages are whole numbers, the rating has one decimal; null = nothing to measure yet. */
export type Metrics = {
  acceptance: number | null;
  responseSeconds: number | null;
  drop: number | null;
  onTime: number | null;
  rating: number | null;
  complaints: number | null;
  revisit: number | null;
  outOfRange: number;
  jobs: number;
};

const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

export function metricsOf(c: RawCounts): Metrics {
  return {
    acceptance: percent(c.accepted, c.offers),
    responseSeconds: c.responded > 0 ? Math.round(c.responseSeconds / c.responded) : null,
    drop: percent(c.dropped, c.assigned),
    onTime: percent(c.onTime, c.arrivals),
    rating: c.ratings > 0 ? Math.round((c.ratingTotal / c.ratings) * 10) / 10 : null,
    complaints: percent(c.complaints, c.completed),
    revisit: percent(c.revisits, c.completed),
    outOfRange: c.outOfRange,
    jobs: c.completed,
  };
}

export type Thresholds = {
  minRating: number;
  maxDropPercent: number;
  minAcceptancePercent: number;
  minOnTimePercent: number;
  maxOutOfRange: number;
  minSample: number;
};

export const FLAG_KEYS = ["rating", "drop", "acceptance", "onTime", "outOfRange"] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];

/**
 * Which thresholds they are past. A rate counts only once its own count reaches `minSample`; the
 * exact ratio is compared, not the rounded one shown.
 */
export function belowThresholds(c: RawCounts, t: Thresholds): FlagKey[] {
  const flags: FlagKey[] = [];
  if (c.ratings >= t.minSample && c.ratingTotal / c.ratings < t.minRating) flags.push("rating");
  if (c.assigned >= t.minSample && (c.dropped / c.assigned) * 100 > t.maxDropPercent) flags.push("drop");
  if (c.offers >= t.minSample && (c.accepted / c.offers) * 100 < t.minAcceptancePercent) flags.push("acceptance");
  if (c.arrivals >= t.minSample && (c.onTime / c.arrivals) * 100 < t.minOnTimePercent) flags.push("onTime");
  if (c.outOfRange > t.maxOutOfRange) flags.push("outOfRange");
  return flags;
}

/** Ratios of totals per city (a technician with no city counts under ""). */
export function cityTotals(rows: readonly { city: string | null; counts: RawCounts }[]): Map<string, RawCounts> {
  const totals = new Map<string, RawCounts>();
  for (const row of rows) {
    const key = row.city ?? "";
    totals.set(key, addCounts(totals.get(key) ?? EMPTY_COUNTS, row.counts));
  }
  return totals;
}

// ── The Quality list (`/admin/quality`) ──

export const QUALITY_SORTS = ["name", "jobs", "acceptance", "responseSeconds", "drop", "onTime", "rating", "complaints", "revisit", "outOfRange"] as const;
export type QualitySort = (typeof QUALITY_SORTS)[number];
export type SortDir = "asc" | "desc";

export type QualityQuery = { sort: QualitySort; dir: SortDir; city: string | null; flagged: boolean };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Worst first by default: lowest rating on top. */
export const DEFAULT_QUALITY_QUERY: QualityQuery = { sort: "rating", dir: "asc", city: null, flagged: false };

export function parseQualityQuery(params: Params): QualityQuery {
  const sort = one(params.sort);
  const dir = one(params.dir);
  const city = one(params.city)?.trim();
  return {
    sort: (QUALITY_SORTS as readonly string[]).includes(sort ?? "") ? (sort as QualitySort) : DEFAULT_QUALITY_QUERY.sort,
    dir: dir === "asc" || dir === "desc" ? dir : DEFAULT_QUALITY_QUERY.dir,
    city: city ? city.slice(0, 64) : null,
    flagged: one(params.flagged) === "1",
  };
}

/** A column's first click: worst first (low rates, high drops), names A→Z. */
const FIRST_DIR: Record<QualitySort, SortDir> = {
  name: "asc",
  jobs: "desc",
  acceptance: "asc",
  responseSeconds: "desc",
  drop: "desc",
  onTime: "asc",
  rating: "asc",
  complaints: "desc",
  revisit: "desc",
  outOfRange: "desc",
};

/** The query string for a column header: the same column flips the direction. */
export function qualityHref(base: string, q: QualityQuery, sort: QualitySort): string {
  const dir: SortDir = q.sort === sort ? (q.dir === "asc" ? "desc" : "asc") : FIRST_DIR[sort];
  const params = new URLSearchParams({ sort, dir });
  if (q.city) params.set("city", q.city);
  if (q.flagged) params.set("flagged", "1");
  return `${base}?${params.toString()}`;
}

export type QualityRowLike = { name: string | null; id: string; metrics: Metrics };

/** Sorted copy; empty values (nothing measured yet) always go last, then by name. */
export function sortQualityRows<T extends QualityRowLike>(rows: readonly T[], sort: QualitySort, dir: SortDir): T[] {
  const sign = dir === "asc" ? 1 : -1;
  const byName = (a: T, b: T) => (a.name ?? "").localeCompare(b.name ?? "") || a.id.localeCompare(b.id);
  return [...rows].sort((a, b) => {
    if (sort === "name") return sign * byName(a, b);
    const x = a.metrics[sort];
    const y = b.metrics[sort];
    if (x === null || y === null) return x === y ? byName(a, b) : x === null ? 1 : -1;
    return sign * (x - y) || byName(a, b);
  });
}

// ── Pause from dispatch ──

export const PAUSE_LENGTHS = ["4h", "1d", "3d", "7d"] as const;
export type PauseLength = (typeof PAUSE_LENGTHS)[number];
const HOUR = 60 * 60_000;
export const PAUSE_MS: Record<PauseLength, number> = { "4h": 4 * HOUR, "1d": 24 * HOUR, "3d": 72 * HOUR, "7d": 168 * HOUR };

/** Paused right now (a pause in the past has no effect). */
export function isPaused(until: Date | null, now: Date): until is Date {
  return until !== null && until.getTime() > now.getTime();
}
