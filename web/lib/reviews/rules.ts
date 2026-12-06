import type { BookingStatus } from "@/lib/db/schema/enums";

/*
 * Review rules (P6-T06, 06 §14). Pure: shared by `submitReview` (lib/services/reviews.ts), the
 * input check (lib/validation/review.ts) and the rating screens (P6-T07).
 */

/** A completed booking can be reviewed for this long after `completed_at`. */
export const REVIEW_WINDOW_DAYS = 30;
export const REVIEW_WINDOW_MS = REVIEW_WINDOW_DAYS * 24 * 60 * 60_000;
/** The home card asks about visits completed this recently (the rate page itself takes 30 days). */
export const RATE_PROMPT_DAYS = 7;
export const REVIEW_COMMENT_MAX = 500;
export const REVIEW_MAX_TAGS = 5;
export const HIDE_REASON_MAX = 200;

/** Tags offered with 4–5 stars. */
export const POSITIVE_TAGS = ["punctual", "polite", "skilled", "clean_work", "fair_price"] as const;
/** Tags offered with 1–3 stars. */
export const NEGATIVE_TAGS = ["late", "rude", "poor_work", "messy", "overpriced"] as const;
export type ReviewTag = (typeof POSITIVE_TAGS)[number] | (typeof NEGATIVE_TAGS)[number];

/** The tags that go with a rating (1–5 whole stars). */
export function tagsForRating(rating: number): readonly ReviewTag[] {
  return rating >= 4 ? POSITIVE_TAGS : NEGATIVE_TAGS;
}

/**
 * The shown rating: total stars ÷ reviews, to one decimal, half up (like `decimal(2,1)`). Whole
 * numbers only, so it is exact: no float error and no 4-decimal AVG rounding. 0 with no reviews.
 */
export function roundedMean(totalStars: number, reviews: number): number {
  return reviews ? Math.floor((20 * totalStars + reviews) / (2 * reviews)) / 10 : 0;
}

export type ReviewBlock = "not_completed" | "window_closed" | "reviewed";

/** Why this booking can't be reviewed now, or null when it can. */
export function reviewBlock(
  booking: { status: BookingStatus; completedAt: Date | null },
  { reviewed, now = new Date() }: { reviewed: boolean; now?: Date },
): ReviewBlock | null {
  if (booking.status !== "completed") return "not_completed";
  if (reviewed) return "reviewed";
  if (!booking.completedAt || now.getTime() - booking.completedAt.getTime() > REVIEW_WINDOW_MS) return "window_closed";
  return null;
}
