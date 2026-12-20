/*
 * The booking funnel's maths (P8-T14, 09 §6.7). The unit is a visitor-day per service; the
 * stages are cumulative, so each one is ≤ the one before and drop-off is never negative.
 */

export const FUNNEL_STAGES = ["viewed", "step1", "step2", "step3", "confirmed"] as const;
export type FunnelStage = (typeof FUNNEL_STAGES)[number];
export type FunnelCounts = Record<FunnelStage, number>;

/** The events the funnel reads (lib/analytics/funnel.ts). */
export const FUNNEL_EVENTS = ["service_viewed", "booking_step_viewed", "booking_confirmed"] as const;

export type FunnelStep = {
  stage: FunnelStage;
  n: number;
  /** Share of the first stage, whole %; null when nobody started. */
  ofStart: number | null;
  /** Conversion from the stage before, whole %; null for the first stage or when the one before is 0. */
  fromPrev: number | null;
  /** 100 − fromPrev. */
  dropOff: number | null;
};

/** A whole percent of `part` in `whole`; null when `whole` is 0. */
export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

export const emptyCounts = (): FunnelCounts => ({ viewed: 0, step1: 0, step2: 0, step3: 0, confirmed: 0 });

export function funnelSteps(counts: FunnelCounts): FunnelStep[] {
  return FUNNEL_STAGES.map((stage, i) => {
    const prev = i > 0 ? counts[FUNNEL_STAGES[i - 1]!] : null;
    const fromPrev = prev === null ? null : percent(counts[stage], prev);
    return { stage, n: counts[stage], ofStart: percent(counts[stage], counts.viewed), fromPrev, dropOff: fromPrev === null ? null : 100 - fromPrev };
  });
}

export type FunnelGroup = { key: string; viewed: number; confirmed: number; conversion: number | null };

/** Rows grouped by one dimension, largest first (then by name). */
export function funnelGroups(rows: readonly { key: string; viewed: number; confirmed: number }[]): FunnelGroup[] {
  return rows
    .map((r) => ({ ...r, conversion: percent(r.confirmed, r.viewed) }))
    .sort((a, b) => b.viewed - a.viewed || a.key.localeCompare(b.key));
}
