/**
 * Performance budgets for the Lighthouse audit (P8-T06), copied from guides/04 §1.
 * Change them there first, then here.
 */

/** Framework baseline: React + Next.js runtime JS every page loads (gzip, measured at P0). */
export const FRAMEWORK_JS_KB = 186;

export type BudgetKind = "public" | "app";

export type Budget = {
  /** Lighthouse mobile performance score (0–100). */
  performance: number;
  /** Lighthouse accessibility score (0–100). */
  accessibility: number;
  /**
   * Lab LCP in ms (Lighthouse's simulated number). The field target in guides/04 §1 is the p75
   * number; signed-in pages get a looser lab limit, see ADR-037.
   */
  lcpMs: number;
  /** LCP the unthrottled browser saw: catches a real slowdown the simulated number hides (ADR-037). */
  observedLcpMs: number;
  cls: number;
  /** Our client JS on top of the framework baseline (gzip, first load). */
  extraJsKb: number;
  /** Total page weight on a first visit. */
  pageKb: number;
  /** Web font files on first paint. */
  fonts: number;
};

export const BUDGETS: Record<BudgetKind, Budget> = {
  public: { performance: 90, accessibility: 95, lcpMs: 2500, observedLcpMs: 1500, cls: 0.05, extraJsKb: 25, pageKb: 500, fonts: 2 },
  app: { performance: 80, accessibility: 95, lcpMs: 4500, observedLcpMs: 1500, cls: 0.1, extraJsKb: 60, pageKb: 800, fonts: 2 },
};
