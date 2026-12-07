import "server-only";
import type { z } from "zod";
import { and, count, eq, sum } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { bookingEvents, bookings, mechanics, reviews } from "@/lib/db/schema";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { reviewBlock, roundedMean, type ReviewBlock, type ReviewTag } from "@/lib/reviews/rules";
import { setReviewHiddenInput, submitReviewInput, type SubmitReviewInput } from "@/lib/validation/review";
import { writeAudit } from "./audit";

/*
 * Reviews (P6-T06, 06 §14, 03 §4). Each function is one transaction: lock the booking → (the
 * review) → the technician's row, write, then recompute `rating_avg` / `rating_count` from the
 * visible (not hidden) reviews — never incremented, so the numbers can't drift.
 *
 *   submitReview     the booking's customer, once, within 30 days of completion
 *   setReviewHidden  staff moderation: a hidden review stops counting (audited)
 */

type Clock = { now?: Date };
export type Rating = { ratingAvg: number; ratingCount: number };
export type SubmittedReview = Rating & { bookingId: string; mechanicId: string; rating: number; tags: ReviewTag[]; comment: string | null };
export type HiddenResult = Rating & { bookingId: string; hidden: boolean; changed: boolean };

const BLOCKED: Record<ReviewBlock, ErrorCode> = {
  not_completed: "NOT_ALLOWED",
  reviewed: "ALREADY_REVIEWED",
  window_closed: "REVIEW_WINDOW_CLOSED",
};

function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  return parsed.data;
}

/** The technician's row is locked first (the last lock in the order), then their visible reviews counted. */
async function recomputeRating(tx: Tx, mechanicId: string): Promise<Rating> {
  await tx.select({ id: mechanics.id }).from(mechanics).where(eq(mechanics.id, mechanicId)).for("update");
  const [row] = await tx
    .select({ total: sum(reviews.rating), n: count() })
    .from(reviews)
    .where(and(eq(reviews.mechanicId, mechanicId), eq(reviews.isHidden, false)));
  const ratingCount = Number(row?.n ?? 0);
  const ratingAvg = roundedMean(Number(row?.total ?? 0), ratingCount);
  await tx.update(mechanics).set({ ratingAvg, ratingCount }).where(eq(mechanics.id, mechanicId));
  return { ratingAvg, ratingCount };
}

export async function submitReview(actor: Actor, bookingId: string, input: SubmitReviewInput, { now = new Date() }: Clock = {}): Promise<SubmittedReview> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const data = parse(submitReviewInput, input);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!booking || booking.customerId !== actor.userId) throw new AppError("NOT_FOUND");
      const [existing] = await tx.select({ id: reviews.bookingId }).from(reviews).where(eq(reviews.bookingId, bookingId)).limit(1);
      const block = reviewBlock(booking, { reviewed: Boolean(existing), now });
      if (block) throw new AppError(BLOCKED[block]);
      const mechanicId = booking.mechanicId;
      if (!mechanicId) throw new AppError("NOT_ALLOWED"); // a completed booking always has one

      await tx.insert(reviews).values({
        bookingId,
        customerId: actor.userId,
        mechanicId,
        rating: data.rating,
        tags: data.tags,
        comment: data.comment,
        createdAt: now,
        updatedAt: now,
      });
      const rating = await recomputeRating(tx, mechanicId);
      await tx.insert(bookingEvents).values({ bookingId, actorType: "customer", actorId: actor.userId, event: "reviewed", payload: { rating: data.rating }, createdAt: now });
      return { bookingId, mechanicId, rating: data.rating, tags: data.tags, comment: data.comment, ...rating };
    }),
  );
}

export async function setReviewHidden(actor: Actor, bookingId: string, hidden: unknown, reason?: string | null): Promise<HiddenResult> {
  if (!hasPermission(actor, "quality.reviews_moderate")) throw new AppError("FORBIDDEN");
  const data = parse(setReviewHiddenInput, { hidden, reason });
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // Booking → review → technician: the same lock order as submitReview.
      const [b] = await tx.select({ city: bookings.city }).from(bookings).where(eq(bookings.id, bookingId)).for("update");
      if (!b || !hasPermission(actor, "quality.reviews_moderate", b.city)) throw new AppError("NOT_FOUND"); // another city's: not found (09 §2)
      const [review] = await tx.select().from(reviews).where(eq(reviews.bookingId, bookingId)).for("update");
      if (!review) throw new AppError("NOT_FOUND");
      if (review.isHidden === data.hidden) {
        const [m] = await tx.select({ ratingAvg: mechanics.ratingAvg, ratingCount: mechanics.ratingCount }).from(mechanics).where(eq(mechanics.id, review.mechanicId));
        return { bookingId, hidden: data.hidden, changed: false, ratingAvg: m?.ratingAvg ?? 0, ratingCount: m?.ratingCount ?? 0 };
      }

      await tx.update(reviews).set({ isHidden: data.hidden }).where(eq(reviews.bookingId, bookingId));
      const rating = await recomputeRating(tx, review.mechanicId);
      await writeAudit(tx, actor, {
        action: data.hidden ? "review.hide" : "review.unhide",
        targetTable: "reviews",
        targetId: bookingId,
        payload: { reason: data.reason, rating: review.rating },
      });
      return { bookingId, hidden: data.hidden, changed: true, ...rating };
    }),
  );
}
