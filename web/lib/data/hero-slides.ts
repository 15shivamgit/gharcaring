import "server-only";
import { asc } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { cmsHeroSlides } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { hiddenLiveSlideIds, slideState, type SlideRow, type SlideState } from "@/lib/cms/hero-slides";

/*
 * Hero slide reads (AC-T18, 09 §7.3). The public page reads every slide (a handful) and picks the
 * live ones in code, so the cache can also learn the next start / end time.
 */

const columns = {
  id: cmsHeroSlides.id,
  titleEn: cmsHeroSlides.titleEn,
  titleHi: cmsHeroSlides.titleHi,
  subtitleEn: cmsHeroSlides.subtitleEn,
  subtitleHi: cmsHeroSlides.subtitleHi,
  ctaLabelEn: cmsHeroSlides.ctaLabelEn,
  ctaLabelHi: cmsHeroSlides.ctaLabelHi,
  link: cmsHeroSlides.link,
  desktopAssetId: cmsHeroSlides.desktopAssetId,
  mobileAssetId: cmsHeroSlides.mobileAssetId,
  sort: cmsHeroSlides.sort,
  startsAt: cmsHeroSlides.startsAt,
  endsAt: cmsHeroSlides.endsAt,
  isPublished: cmsHeroSlides.isPublished,
  updatedAt: cmsHeroSlides.updatedAt,
};

/** Every slide in the list's order (public: the page picks the live ones). */
export async function readHeroSlides(): Promise<SlideRow[]> {
  return requireDb().select(columns).from(cmsHeroSlides).orderBy(asc(cmsHeroSlides.sort), asc(cmsHeroSlides.createdAt));
}

export type AdminSlide = SlideRow & { state: SlideState; hidden: boolean };

/** The editor's list (`cms.edit`): each slide with its state and whether it is a live one past the first four. */
export async function listHeroSlidesForAdmin(actor: Actor, now = new Date()): Promise<AdminSlide[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  const rows = await readHeroSlides();
  const hidden = hiddenLiveSlideIds(rows, now);
  return rows.map((r) => ({ ...r, state: slideState(r, now), hidden: hidden.has(r.id) }));
}
