import "server-only";
import { and, asc, desc, eq, gte, isNotNull } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { bookings, cmsFaqs, cmsTestimonials, reviews, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { CITIES } from "@/lib/catalog/cities";
import { FAQ_CATEGORIES, type FaqCategory, type FaqItem } from "@/lib/cms/faqs";
import { REVIEW_MIN_STARS } from "@/lib/cms/testimonials";

/*
 * FAQ and testimonial reads (AC-T12, 09 §7.3). Public pages go through lib/cms/cached.ts; the
 * admin lists need `cms.edit`. Both tables are small (tens of rows), so they are read whole.
 */

const editor = (actor: Actor) => {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
};

const toFaq = (r: typeof cmsFaqs.$inferSelect): FaqItem => ({
  id: r.id,
  category: (FAQ_CATEGORIES as readonly string[]).includes(r.category) ? (r.category as FaqCategory) : "booking",
  qEn: r.qEn,
  qHi: r.qHi,
  aEn: r.aEn,
  aHi: r.aHi,
  showOn: r.showOn,
  serviceId: r.serviceId,
  sort: r.sort,
  isPublished: r.isPublished,
});

/** Every FAQ row (none = the site shows the built-in questions). */
export async function readFaqs(): Promise<FaqItem[]> {
  const rows = await requireDb().select().from(cmsFaqs).orderBy(asc(cmsFaqs.category), asc(cmsFaqs.sort), asc(cmsFaqs.createdAt));
  return rows.map(toFaq);
}

export type AdminFaq = FaqItem & { updatedAt: string };

export async function listFaqsForAdmin(actor: Actor): Promise<AdminFaq[]> {
  editor(actor);
  const rows = await requireDb().select().from(cmsFaqs).orderBy(asc(cmsFaqs.category), asc(cmsFaqs.sort), asc(cmsFaqs.createdAt));
  return rows.map((r) => ({ ...toFaq(r), updatedAt: r.updatedAt.toISOString() }));
}

export type TestimonialItem = {
  id: string;
  name: string;
  city: string | null;
  textEn: string;
  textHi: string;
  rating: number;
  photoAssetId: string | null;
  reviewId: string | null;
  consent: boolean;
  isPublished: boolean;
  sort: number;
};

const toTestimonial = (r: typeof cmsTestimonials.$inferSelect): TestimonialItem => ({
  id: r.id,
  name: r.name,
  city: r.city,
  textEn: r.textEn,
  textHi: r.textHi,
  rating: r.rating,
  photoAssetId: r.photoAssetId,
  reviewId: r.reviewId,
  consent: r.consent,
  isPublished: r.isPublished,
  sort: r.sort,
});

/** Testimonials to show: the published ones (in Draft Mode all of them), in their order. */
export async function readTestimonials({ drafts = false }: { drafts?: boolean } = {}): Promise<TestimonialItem[]> {
  const rows = await requireDb()
    .select()
    .from(cmsTestimonials)
    .where(drafts ? undefined : eq(cmsTestimonials.isPublished, true))
    .orderBy(asc(cmsTestimonials.sort), asc(cmsTestimonials.createdAt));
  return rows.map(toTestimonial);
}

export type AdminTestimonial = TestimonialItem & { updatedAt: string };

export async function listTestimonialsForAdmin(actor: Actor): Promise<AdminTestimonial[]> {
  editor(actor);
  const rows = await requireDb().select().from(cmsTestimonials).orderBy(asc(cmsTestimonials.sort), asc(cmsTestimonials.createdAt));
  return rows.map((r) => ({ ...toTestimonial(r), updatedAt: r.updatedAt.toISOString() }));
}

/** A review that may become a testimonial: no customer details, only what they wrote. */
export type LinkableReview = { id: string; rating: number; comment: string; serviceEn: string; serviceHi: string; city: string | null; at: string };

/** Recent visible 4–5★ reviews with a comment (the testimonial form's "From a review"). */
export async function listLinkableReviews(actor: Actor, limit = 50): Promise<LinkableReview[]> {
  editor(actor);
  const rows = await requireDb()
    .select({
      id: reviews.bookingId,
      rating: reviews.rating,
      comment: reviews.comment,
      serviceEn: serviceCategories.nameEn,
      serviceHi: serviceCategories.nameHi,
      city: bookings.city,
      at: reviews.createdAt,
    })
    .from(reviews)
    .innerJoin(bookings, eq(bookings.id, reviews.bookingId))
    .innerJoin(serviceCategories, eq(serviceCategories.id, bookings.categoryId))
    .where(and(eq(reviews.isHidden, false), gte(reviews.rating, REVIEW_MIN_STARS), isNotNull(reviews.comment)))
    .orderBy(desc(reviews.createdAt))
    .limit(limit);
  return rows
    .filter((r) => r.comment!.trim() !== "")
    .map((r) => ({
      id: r.id,
      rating: r.rating,
      comment: r.comment!,
      serviceEn: r.serviceEn,
      serviceHi: r.serviceHi,
      city: CITIES.find((c) => c.en.toLowerCase() === r.city?.trim().toLowerCase())?.key ?? null,
      at: r.at.toISOString(),
    }));
}
