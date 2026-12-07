import "server-only";
import { and, count, desc, eq, gte, isNull } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, mechanics, profiles, reviews, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { maskPhone } from "@/lib/auth/phone";
import { RATE_PROMPT_DAYS } from "@/lib/reviews/rules";

/*
 * Review reads (P6-T07; 03 §3a `reviews`, 06 §14). The author sees their own review (hidden or
 * not); the technician sees their visible reviews, never who wrote them; staff see everything.
 * Writes are only `submitReview` / `setReviewHidden` (lib/services/reviews.ts).
 */

export const OWN_REVIEWS_LIMIT = 50;
export const ADMIN_REVIEWS_LIMIT = 20;

export type OwnReview = { rating: number; tags: string[]; comment: string | null; isHidden: boolean; createdAt: Date };

/** The customer's own review of their booking, or null (also for someone else's booking). */
export async function getOwnReview(actor: Actor, bookingId: string): Promise<OwnReview | null> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const [row] = await requireDb()
    .select({ rating: reviews.rating, tags: reviews.tags, comment: reviews.comment, isHidden: reviews.isHidden, createdAt: reviews.createdAt })
    .from(reviews)
    .where(and(eq(reviews.bookingId, bookingId), eq(reviews.customerId, actor.userId)))
    .limit(1);
  return row ?? null;
}

export type RatePrompt = {
  bookingId: string;
  code: string;
  category: { nameEn: string; nameHi: string; icon: string };
  mechanicName: string | null;
  completedAt: Date;
};

/**
 * The home card's visit (08 §1.3): the customer's latest booking completed in the last 7 days
 * that has no review yet, or null.
 */
export async function getRatePrompt(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<RatePrompt | null> {
  if (actor.role !== "customer") throw new AppError("FORBIDDEN");
  const since = new Date(now.getTime() - RATE_PROMPT_DAYS * 24 * 60 * 60_000);
  const [row] = await requireDb()
    .select({
      bookingId: bookings.id,
      code: bookings.code,
      category: { nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi, icon: serviceCategories.icon },
      mechanicName: profiles.fullName,
      completedAt: bookings.completedAt,
    })
    .from(bookings)
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .leftJoin(profiles, eq(profiles.id, bookings.mechanicId))
    .leftJoin(reviews, eq(reviews.bookingId, bookings.id))
    .where(and(eq(bookings.customerId, actor.userId), eq(bookings.status, "completed"), gte(bookings.completedAt, since), isNull(reviews.bookingId)))
    .orderBy(desc(bookings.completedAt))
    .limit(1);
  return row && row.completedAt ? { ...row, completedAt: row.completedAt } : null;
}

export type ReviewItem = {
  bookingId: string;
  rating: number;
  tags: string[];
  comment: string | null;
  createdAt: Date;
  category: { nameEn: string; nameHi: string };
};

export type OwnReviews = {
  ratingAvg: number;
  ratingCount: number;
  /** How many visible reviews gave each number of stars. */
  stars: Record<1 | 2 | 3 | 4 | 5, number>;
  reviews: ReviewItem[];
};

/** The technician's own visible reviews (FR-M-15): summary, stars 5 → 1, the latest 50. No customer details. */
export async function getOwnReviews(actor: Actor, { limit = OWN_REVIEWS_LIMIT }: { limit?: number } = {}): Promise<OwnReviews> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const db = requireDb();
  const visible = and(eq(reviews.mechanicId, actor.userId), eq(reviews.isHidden, false));
  const [[me], byStars, rows] = await Promise.all([
    db.select({ ratingAvg: mechanics.ratingAvg, ratingCount: mechanics.ratingCount }).from(mechanics).where(eq(mechanics.id, actor.userId)),
    db.select({ rating: reviews.rating, n: count() }).from(reviews).where(visible).groupBy(reviews.rating),
    db
      .select({
        bookingId: reviews.bookingId,
        rating: reviews.rating,
        tags: reviews.tags,
        comment: reviews.comment,
        createdAt: reviews.createdAt,
        category: { nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi },
      })
      .from(reviews)
      .innerJoin(bookings, eq(bookings.id, reviews.bookingId))
      .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
      .where(visible)
      .orderBy(desc(reviews.createdAt))
      .limit(limit),
  ]);
  if (!me) throw new AppError("NOT_FOUND");
  const stars = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const s of byStars) stars[s.rating as keyof typeof stars] = Number(s.n);
  return { ratingAvg: me.ratingAvg, ratingCount: me.ratingCount, stars, reviews: rows };
}

/** The technician's own average and count (the profile's Ratings & reviews row). */
export async function getOwnRating(actor: Actor): Promise<{ ratingAvg: number; ratingCount: number }> {
  if (actor.role !== "mechanic") throw new AppError("FORBIDDEN");
  const [me] = await requireDb().select({ ratingAvg: mechanics.ratingAvg, ratingCount: mechanics.ratingCount }).from(mechanics).where(eq(mechanics.id, actor.userId));
  if (!me) throw new AppError("NOT_FOUND");
  return me;
}

export type AdminReviewItem = ReviewItem & { code: string; isHidden: boolean; customerName: string | null; customerPhone: string };

/** A technician's latest reviews for staff, hidden ones included (09, 08 §1.5 partner page). */
export async function listReviewsForAdmin(actor: Actor, mechanicId: string, { limit = ADMIN_REVIEWS_LIMIT }: { limit?: number } = {}): Promise<AdminReviewItem[]> {
  // Shown on the partner page, which loads the partner through its city-scoped reader first.
  if (!hasPermission(actor, "partner.view")) throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select({
      bookingId: reviews.bookingId,
      code: bookings.code,
      rating: reviews.rating,
      tags: reviews.tags,
      comment: reviews.comment,
      isHidden: reviews.isHidden,
      createdAt: reviews.createdAt,
      category: { nameEn: serviceCategories.nameEn, nameHi: serviceCategories.nameHi },
      customerName: profiles.fullName,
      customerPhone: profiles.phone,
    })
    .from(reviews)
    .innerJoin(bookings, eq(bookings.id, reviews.bookingId))
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .innerJoin(profiles, eq(profiles.id, reviews.customerId))
    .where(eq(reviews.mechanicId, mechanicId))
    .orderBy(desc(reviews.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, customerPhone: maskPhone(r.customerPhone) }));
}
