import "server-only";
import { asc, eq, max } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { cmsHeroSlides, type CmsHeroSlide } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { slideProblems } from "@/lib/cms/hero-slides";
import { CMS_HERO_SLIDES_TAG } from "@/lib/cms/tags";
import { readMediaInfo } from "@/lib/data/cms";
import { readTokenValues } from "@/lib/data/token-values";
import { heroSlideInput, slideOrderInput, uuid } from "@/lib/validation/cms";
import { writeAudit } from "./audit";

/*
 * Hero slides (AC-T18, 09 §7.3 "How AC-T18 builds it"). Like banners: an unpublished slide is the
 * draft (`cms.edit`); publishing, or changing, moving, unpublishing or deleting a published one,
 * needs `cms.publish`. Saves carry the `updatedAt` the editor loaded (CONTENT_CHANGED). Each call
 * answers the cache tag to expire when the live site changed (null otherwise).
 */

const can = (actor: Actor, permission: "cms.edit" | "cms.publish") => {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
};

const content = (r: CmsHeroSlide) => ({
  titleEn: r.titleEn,
  titleHi: r.titleHi,
  subtitleEn: r.subtitleEn,
  subtitleHi: r.subtitleHi,
  ctaLabelEn: r.ctaLabelEn,
  ctaLabelHi: r.ctaLabelHi,
  link: r.link,
  desktopAssetId: r.desktopAssetId,
  mobileAssetId: r.mobileAssetId,
  startsAt: r.startsAt?.toISOString() ?? null,
  endsAt: r.endsAt?.toISOString() ?? null,
  isPublished: r.isPublished,
});

export type SavedSlide = { id: string; updatedAt: string; tag: string | null };

/** Creates (at the end of the list) or updates a slide. Publishing checks it first (CONTENT_INCOMPLETE). */
export async function saveHeroSlide(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedSlide> {
  can(actor, "cms.edit");
  const r = heroSlideInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  const { id, loaded, ...c } = r.data;
  const ids = [c.desktopAssetId, c.mobileAssetId].filter((x): x is string => x !== null);
  const media = await readMediaInfo(ids);
  for (const key of ["desktopAssetId", "mobileAssetId"] as const) {
    const asset = c[key];
    if (asset && !media.has(asset)) throw new AppError("VALIDATION", key);
  }
  if (c.isPublished) {
    can(actor, "cms.publish");
    const problems = slideProblems(c, media, await readTokenValues(), now);
    if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
  }
  const values = { ...c, updatedBy: actor.userId, updatedAt: now };
  const after = { ...c, startsAt: c.startsAt?.toISOString() ?? null, endsAt: c.endsAt?.toISOString() ?? null };
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      if (!id) {
        const newId = uuidv7();
        const [top] = await tx.select({ top: max(cmsHeroSlides.sort) }).from(cmsHeroSlides);
        await tx.insert(cmsHeroSlides).values({ id: newId, ...values, sort: (top?.top ?? -1) + 1, createdAt: now });
        await writeAudit(tx, actor, { action: "cms.slide_create", targetTable: "cms_hero_slides", targetId: newId, payload: { after } });
        return { id: newId, updatedAt: now.toISOString(), tag: c.isPublished ? CMS_HERO_SLIDES_TAG : null };
      }
      const [row] = await tx.select().from(cmsHeroSlides).where(eq(cmsHeroSlides.id, id)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (loaded === null || row.updatedAt.getTime() !== new Date(loaded).getTime()) throw new AppError("CONTENT_CHANGED");
      if (row.isPublished) can(actor, "cms.publish");
      await tx.update(cmsHeroSlides).set(values).where(eq(cmsHeroSlides.id, id));
      await writeAudit(tx, actor, { action: "cms.slide_update", targetTable: "cms_hero_slides", targetId: id, payload: { before: content(row), after } });
      return { id, updatedAt: now.toISOString(), tag: row.isPublished || c.isPublished ? CMS_HERO_SLIDES_TAG : null };
    }),
  );
}

/** Deletes a slide. Its images stay in the media library. */
export async function deleteHeroSlide(actor: Actor, id: unknown): Promise<{ tag: string | null }> {
  can(actor, "cms.edit");
  if (!uuid.safeParse(id).success) throw new AppError("NOT_FOUND");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(cmsHeroSlides)
        .where(eq(cmsHeroSlides.id, id as string))
        .for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (row.isPublished) can(actor, "cms.publish");
      await tx.delete(cmsHeroSlides).where(eq(cmsHeroSlides.id, row.id));
      await writeAudit(tx, actor, { action: "cms.slide_delete", targetTable: "cms_hero_slides", targetId: row.id, payload: { before: content(row) } });
      return { tag: row.isPublished ? CMS_HERO_SLIDES_TAG : null };
    }),
  );
}

/**
 * Puts the slides in the order the editor sent: every id the editor listed, once each (a slide
 * added or deleted meanwhile → CONTENT_CHANGED). Moving a published slide needs `cms.publish`.
 */
export async function reorderHeroSlides(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ tag: string | null }> {
  can(actor, "cms.edit");
  const r = slideOrderInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", "order");
  const order = r.data;
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const rows = await tx
        .select({ id: cmsHeroSlides.id, sort: cmsHeroSlides.sort, isPublished: cmsHeroSlides.isPublished })
        .from(cmsHeroSlides)
        .orderBy(asc(cmsHeroSlides.sort), asc(cmsHeroSlides.createdAt))
        .for("update");
      const before = rows.map((row) => row.id);
      if (before.length !== order.length || !order.every((id) => before.includes(id))) throw new AppError("CONTENT_CHANGED");
      const moved = rows.filter((row, i) => order[i] !== row.id);
      if (moved.length === 0) return { tag: null };
      // Published slides keep their relative order only if each one's index among them is unchanged.
      const live = (ids: string[]) => ids.filter((id) => rows.find((row) => row.id === id)!.isPublished);
      const liveMoved = live(before).join() !== live(order).join();
      if (liveMoved) can(actor, "cms.publish");
      // Renumber 0…n-1 in the new order (rows whose number already fits are left alone).
      for (const [sort, id] of order.entries()) {
        if (rows.find((row) => row.id === id)!.sort !== sort) await tx.update(cmsHeroSlides).set({ sort, updatedAt: now }).where(eq(cmsHeroSlides.id, id));
      }
      await writeAudit(tx, actor, { action: "cms.slide_reorder", targetTable: "cms_hero_slides", payload: { before, after: order } });
      return { tag: liveMoved ? CMS_HERO_SLIDES_TAG : null };
    }),
  );
}
