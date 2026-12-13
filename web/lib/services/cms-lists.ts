import "server-only";
import { asc, eq, max } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { cmsFaqs, cmsTestimonials, mediaAssets, reviews, serviceCategories } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { builtinFaqs, faqProblems } from "@/lib/cms/faqs";
import { REVIEW_MIN_STARS, testimonialProblems } from "@/lib/cms/testimonials";
import { CMS_FAQS_TAG, CMS_TESTIMONIALS_TAG } from "@/lib/cms/tags";
import { readTokenValues } from "@/lib/data/token-values";
import { loadMessages } from "@/lib/i18n/messages";
import { faqInput, moveInput, testimonialInput, uuid } from "@/lib/validation/cms";
import { writeAudit } from "./audit";

/*
 * FAQs and testimonials (AC-T12, 09 §7.3 "How AC-T12 builds it"). A row that is not published is
 * the draft (`cms.edit`); a published row is live, so changing, publishing, unpublishing, moving or
 * deleting it needs `cms.publish`. Saves carry the `updatedAt` the editor loaded (CONTENT_CHANGED).
 * Each call answers the cache tag to expire when the live site changed (null otherwise).
 */

type Permission = "cms.edit" | "cms.publish";
const can = (actor: Actor, permission: Permission) => {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
};

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { issues: { path: PropertyKey[]; message: string }[] } } }, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  return r.data;
}

const changedSince = (row: { updatedAt: Date }, loaded: string | null) => loaded === null || row.updatedAt.getTime() !== new Date(loaded).getTime();

export type Saved = { id: string; updatedAt: string; tag: string | null };
export type Changed = { tag: string | null };

// ── FAQs ──────────────────────────────────────────────────────────────────────

const faqContent = (r: { category: string; qEn: string; qHi: string; aEn: string; aHi: string; showOn: string[]; serviceId: string | null; isPublished: boolean }) => ({
  category: r.category,
  qEn: r.qEn,
  qHi: r.qHi,
  aEn: r.aEn,
  aHi: r.aHi,
  showOn: r.showOn,
  serviceId: r.serviceId,
  isPublished: r.isPublished,
});

async function nextSort(tx: Tx, table: typeof cmsFaqs | typeof cmsTestimonials, category?: string): Promise<number> {
  const [row] =
    table === cmsFaqs
      ? await tx
          .select({ top: max(cmsFaqs.sort) })
          .from(cmsFaqs)
          .where(eq(cmsFaqs.category, category!))
      : await tx.select({ top: max(cmsTestimonials.sort) }).from(cmsTestimonials);
  return row?.top == null ? 0 : Number(row.top) + 1;
}

/** Creates or updates an FAQ. Publishing (or a live one) checks the content first (CONTENT_INCOMPLETE). */
export async function saveFaq(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<Saved> {
  can(actor, "cms.edit");
  const { id, loaded, ...c } = parse(faqInput, input);
  if (c.isPublished) {
    can(actor, "cms.publish");
    const problems = faqProblems(c, await readTokenValues());
    if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
  }
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      if (c.serviceId) {
        const [service] = await tx.select({ id: serviceCategories.id }).from(serviceCategories).where(eq(serviceCategories.id, c.serviceId));
        if (!service) throw new AppError("VALIDATION", "serviceId");
      }
      const values = { ...c, updatedBy: actor.userId, updatedAt: now };
      if (!id) {
        const newId = uuidv7();
        await tx.insert(cmsFaqs).values({ id: newId, ...values, sort: await nextSort(tx, cmsFaqs, c.category), createdAt: now });
        await writeAudit(tx, actor, { action: "cms.faq_create", targetTable: "cms_faqs", targetId: newId, payload: { after: c } });
        return { id: newId, updatedAt: now.toISOString(), tag: c.isPublished ? CMS_FAQS_TAG : null };
      }
      const [row] = await tx.select().from(cmsFaqs).where(eq(cmsFaqs.id, id)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (changedSince(row, loaded)) throw new AppError("CONTENT_CHANGED");
      if (row.isPublished) can(actor, "cms.publish");
      const sort = row.category === c.category ? row.sort : await nextSort(tx, cmsFaqs, c.category);
      await tx
        .update(cmsFaqs)
        .set({ ...values, sort })
        .where(eq(cmsFaqs.id, id));
      await writeAudit(tx, actor, { action: "cms.faq_update", targetTable: "cms_faqs", targetId: id, payload: { before: faqContent(row), after: c } });
      return { id, updatedAt: now.toISOString(), tag: row.isPublished || c.isPublished ? CMS_FAQS_TAG : null };
    }),
  );
}

export async function deleteFaq(actor: Actor, id: unknown): Promise<Changed> {
  can(actor, "cms.edit");
  if (!uuid.safeParse(id).success) throw new AppError("NOT_FOUND");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(cmsFaqs)
        .where(eq(cmsFaqs.id, id as string))
        .for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (row.isPublished) can(actor, "cms.publish");
      await tx.delete(cmsFaqs).where(eq(cmsFaqs.id, row.id));
      await writeAudit(tx, actor, { action: "cms.faq_delete", targetTable: "cms_faqs", targetId: row.id, payload: { before: faqContent(row) } });
      return { tag: row.isPublished ? CMS_FAQS_TAG : null };
    }),
  );
}

/**
 * Swaps an item with its neighbour (FAQs within their category). Nothing to swap with: no change.
 * Moving a live item, or past one, needs `cms.publish`.
 */
async function move(actor: Actor, input: unknown, kind: "faq" | "testimonial", now: Date): Promise<Changed> {
  can(actor, "cms.edit");
  const { id, direction } = parse(moveInput, input);
  const table = kind === "faq" ? cmsFaqs : cmsTestimonials;
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx.select({ id: table.id, sort: table.sort, isPublished: table.isPublished }).from(table).where(eq(table.id, id)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      const scope = kind === "faq" ? (await tx.select({ category: cmsFaqs.category }).from(cmsFaqs).where(eq(cmsFaqs.id, id)))[0]!.category : null;
      const list = await tx
        .select({ id: table.id, sort: table.sort, isPublished: table.isPublished })
        .from(table)
        .where(scope === null ? undefined : eq(cmsFaqs.category, scope))
        .orderBy(asc(table.sort), asc(table.createdAt))
        .for("update");
      const at = list.findIndex((r) => r.id === id);
      const other = list[direction === "up" ? at - 1 : at + 1];
      if (!other) return { tag: null };
      if (row.isPublished || other.isPublished) can(actor, "cms.publish");
      // Renumber the whole list in its new order, so equal sorts can't keep two rows in place.
      const order = list.map((r) => r.id);
      const j = order.indexOf(other.id);
      [order[at], order[j]] = [order[j]!, order[at]!];
      for (const [sort, rowId] of order.entries()) await tx.update(table).set({ sort, updatedAt: now }).where(eq(table.id, rowId));
      await writeAudit(tx, actor, { action: `cms.${kind}_move`, targetTable: kind === "faq" ? "cms_faqs" : "cms_testimonials", targetId: id, payload: { direction } });
      const tag = kind === "faq" ? CMS_FAQS_TAG : CMS_TESTIMONIALS_TAG;
      return { tag: row.isPublished || other.isPublished ? tag : null };
    }),
  );
}

export const moveFaq = (actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}) => move(actor, input, "faq", now);
export const moveTestimonial = (actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}) => move(actor, input, "testimonial", now);

/**
 * "Start editing these": copies the built-in questions into the table as published rows (same
 * text, same places), so visitors see no change. Only while the table is empty (CONTENT_CHANGED).
 */
export async function adoptBuiltinFaqs(actor: Actor, { now = new Date() }: { now?: Date } = {}): Promise<{ count: number; tag: string }> {
  can(actor, "cms.publish");
  const [en, hi] = await Promise.all([loadMessages("en"), loadMessages("hi")]);
  const items = builtinFaqs(en, hi);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const existing = await tx.select({ id: cmsFaqs.id }).from(cmsFaqs).limit(1).for("update");
      if (existing.length) throw new AppError("CONTENT_CHANGED");
      await tx.insert(cmsFaqs).values(
        items.map(({ id: _builtin, ...f }) => ({ id: uuidv7(), ...f, updatedBy: actor.userId, updatedAt: now, createdAt: now })),
      );
      await writeAudit(tx, actor, { action: "cms.faq_adopt", targetTable: "cms_faqs", targetId: "builtin", payload: { count: items.length } });
      return { count: items.length, tag: CMS_FAQS_TAG };
    }),
  );
}

// ── Testimonials ──────────────────────────────────────────────────────────────

const testimonialContent = (r: typeof cmsTestimonials.$inferSelect) => ({
  name: r.name,
  city: r.city,
  textEn: r.textEn,
  textHi: r.textHi,
  rating: r.rating,
  photoAssetId: r.photoAssetId,
  reviewId: r.reviewId,
  consent: r.consent,
  isPublished: r.isPublished,
});

/**
 * Creates or updates a testimonial. A linked review must be visible and 4–5★ and gives the
 * rating; the photo must be in the media library. Publishing needs name, both texts and consent.
 */
export async function saveTestimonial(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<Saved> {
  can(actor, "cms.edit");
  const { id, loaded, ...c } = parse(testimonialInput, input);
  if (c.isPublished) {
    can(actor, "cms.publish");
    const problems = testimonialProblems(c);
    if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
  }
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      let rating = c.rating;
      if (c.reviewId) {
        const [review] = await tx.select({ rating: reviews.rating, isHidden: reviews.isHidden }).from(reviews).where(eq(reviews.bookingId, c.reviewId));
        if (!review || review.isHidden || review.rating < REVIEW_MIN_STARS) throw new AppError("VALIDATION", "reviewId");
        rating = review.rating;
      }
      if (c.photoAssetId) {
        const [photo] = await tx.select({ id: mediaAssets.fileId }).from(mediaAssets).where(eq(mediaAssets.fileId, c.photoAssetId));
        if (!photo) throw new AppError("VALIDATION", "photoAssetId");
      }
      const content = { ...c, rating };
      const values = { ...content, updatedBy: actor.userId, updatedAt: now };
      if (!id) {
        const newId = uuidv7();
        await tx.insert(cmsTestimonials).values({ id: newId, ...values, sort: await nextSort(tx, cmsTestimonials), createdAt: now });
        await writeAudit(tx, actor, { action: "cms.testimonial_create", targetTable: "cms_testimonials", targetId: newId, payload: { after: content } });
        return { id: newId, updatedAt: now.toISOString(), tag: c.isPublished ? CMS_TESTIMONIALS_TAG : null };
      }
      const [row] = await tx.select().from(cmsTestimonials).where(eq(cmsTestimonials.id, id)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (changedSince(row, loaded)) throw new AppError("CONTENT_CHANGED");
      if (row.isPublished) can(actor, "cms.publish");
      await tx.update(cmsTestimonials).set(values).where(eq(cmsTestimonials.id, id));
      await writeAudit(tx, actor, { action: "cms.testimonial_update", targetTable: "cms_testimonials", targetId: id, payload: { before: testimonialContent(row), after: content } });
      return { id, updatedAt: now.toISOString(), tag: row.isPublished || c.isPublished ? CMS_TESTIMONIALS_TAG : null };
    }),
  );
}

/** Deletes a testimonial (e.g. consent withdrawn). Its photo stays in the media library. */
export async function deleteTestimonial(actor: Actor, id: unknown): Promise<Changed> {
  can(actor, "cms.edit");
  if (!uuid.safeParse(id).success) throw new AppError("NOT_FOUND");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(cmsTestimonials)
        .where(eq(cmsTestimonials.id, id as string))
        .for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (row.isPublished) can(actor, "cms.publish");
      await tx.delete(cmsTestimonials).where(eq(cmsTestimonials.id, row.id));
      await writeAudit(tx, actor, { action: "cms.testimonial_delete", targetTable: "cms_testimonials", targetId: row.id, payload: { before: testimonialContent(row) } });
      return { tag: row.isPublished ? CMS_TESTIMONIALS_TAG : null };
    }),
  );
}
