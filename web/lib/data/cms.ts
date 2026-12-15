import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, like, or } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { cmsBlocks, cmsBlockVersions, cmsHeroSlides, cmsPages, cmsPageVersions, cmsPopups, cmsSettings, cmsTestimonials, files, mediaAssets, profiles, type BlockContent, type PageContent } from "@/lib/db/schema";
import type { CmsPageType } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { CONSENT_SETTINGS_KEY } from "@/lib/legal/consent";

/*
 * CMS reads (AC-T09, 09 §7). Public pages go through lib/cms/cached.ts, which asks these readers
 * for published content only, or for drafts when Draft Mode is on (only staff with `cms.edit` can
 * turn it on: app/api/cms/preview). The media library and version lists need `cms.edit`.
 */

export type BlockRow = { id: string; type: string; content: BlockContent };

/** A page's visible blocks in order (with `withHidden`, hidden ones too): published content, or the drafts in preview. */
export async function readBlocks(page: string, { draft, withHidden = false }: { draft: boolean; withHidden?: boolean }): Promise<BlockRow[]> {
  const rows = await requireDb()
    .select({ id: cmsBlocks.id, type: cmsBlocks.type, draft: cmsBlocks.draft, published: cmsBlocks.published })
    .from(cmsBlocks)
    .where(draft ? eq(cmsBlocks.page, page) : and(eq(cmsBlocks.page, page), isNotNull(cmsBlocks.published)));
  return rows
    .map((r) => ({ id: r.id, type: r.type, content: (draft ? r.draft : r.published)! }))
    .filter((r) => withHidden || r.content.visible)
    .sort((a, b) => a.content.sort - b.content.sort || a.type.localeCompare(b.type));
}

export type PageRow = { id: string; slug: string; type: CmsPageType; content: PageContent; publishedAt: Date | null };

/** A page's published content (or its draft in preview); null when there is none or it is archived. */
export async function readPage(slug: string, { draft }: { draft: boolean }): Promise<PageRow | null> {
  const [row] = await requireDb().select().from(cmsPages).where(eq(cmsPages.slug, slug)).limit(1);
  if (!row || row.status === "archived") return null;
  const content = draft ? row.draft : row.published;
  return content ? { id: row.id, slug: row.slug, type: row.type, content, publishedAt: row.publishedAt } : null;
}

/** Site-wide CMS values by key (they have no draft; the form comes with AC-T10). */
export async function readCmsSettings(): Promise<Record<string, unknown>> {
  const rows = await requireDb().select({ key: cmsSettings.key, value: cmsSettings.value }).from(cmsSettings);
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export type DraftBlock = { id: string; type: string; draft: BlockContent; status: "draft" | "published" | "archived"; updatedAt: Date };

/** A page's blocks as the editor loads them: drafts with their state and lock (`cms.edit`). */
export async function listDraftBlocks(actor: Actor, page: string): Promise<DraftBlock[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select({ id: cmsBlocks.id, type: cmsBlocks.type, draft: cmsBlocks.draft, status: cmsBlocks.status, updatedAt: cmsBlocks.updatedAt })
    .from(cmsBlocks)
    .where(eq(cmsBlocks.page, page));
}

/** Site settings rows with their lock, for the form (`cms.edit`). */
export async function listCmsSettingRows(actor: Actor): Promise<{ key: string; value: unknown; updatedAt: Date }[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  return requireDb().select({ key: cmsSettings.key, value: cmsSettings.value, updatedAt: cmsSettings.updatedAt }).from(cmsSettings);
}

export type MediaInfo = { width: number; height: number; altEn: string; altHi: string };

/** Size and alt texts of site images (public: shown with the content that uses them). */
export async function readMediaInfo(ids: string[]): Promise<Map<string, MediaInfo>> {
  if (ids.length === 0) return new Map();
  const rows = await requireDb()
    .select({ id: mediaAssets.fileId, width: mediaAssets.width, height: mediaAssets.height, altEn: mediaAssets.altEn, altHi: mediaAssets.altHi })
    .from(mediaAssets)
    .where(inArray(mediaAssets.fileId, ids));
  return new Map(rows.map(({ id, ...info }) => [id, info]));
}

export type MediaOption = { id: string; name: string; width: number; height: number; altEn: string };

/** The images an editor can pick (newest first), without "used in" (`cms.edit`). */
export async function listMediaOptions(actor: Actor): Promise<MediaOption[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select({ id: mediaAssets.fileId, name: mediaAssets.name, width: mediaAssets.width, height: mediaAssets.height, altEn: mediaAssets.altEn })
    .from(mediaAssets)
    .orderBy(desc(mediaAssets.createdAt), desc(mediaAssets.fileId))
    .limit(200);
}

export type ContentVersion = { id: string; publishedAt: Date; note: string | null; by: string | null };

/** A block's published versions, newest first (`cms.edit`). */
export async function listBlockVersions(actor: Actor, blockId: string): Promise<ContentVersion[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select({ id: cmsBlockVersions.id, publishedAt: cmsBlockVersions.publishedAt, note: cmsBlockVersions.note, by: profiles.fullName })
    .from(cmsBlockVersions)
    .leftJoin(profiles, eq(profiles.id, cmsBlockVersions.publishedBy))
    .where(eq(cmsBlockVersions.blockId, blockId))
    .orderBy(desc(cmsBlockVersions.publishedAt), desc(cmsBlockVersions.id));
}

export type PageVersion = ContentVersion & { reconsent: boolean; data: PageContent; reviewedByName: string | null; reviewedOn: string | null };

/** How many of a page's versions the editor lists. */
export const PAGE_VERSIONS_SHOWN = 20;

/** A page's published versions, newest first, with their content for "Changes" (`cms.edit`). */
export async function listPageVersions(actor: Actor, pageId: string): Promise<PageVersion[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select({
      id: cmsPageVersions.id,
      publishedAt: cmsPageVersions.publishedAt,
      note: cmsPageVersions.note,
      by: profiles.fullName,
      reconsent: cmsPageVersions.reconsent,
      data: cmsPageVersions.data,
      reviewedByName: cmsPageVersions.reviewedByName,
      reviewedOn: cmsPageVersions.reviewedOn,
    })
    .from(cmsPageVersions)
    .leftJoin(profiles, eq(profiles.id, cmsPageVersions.publishedBy))
    .where(eq(cmsPageVersions.pageId, pageId))
    .orderBy(desc(cmsPageVersions.publishedAt), desc(cmsPageVersions.id))
    .limit(PAGE_VERSIONS_SHOWN);
}

export type AdminPageRow = {
  slug: string;
  type: CmsPageType;
  titleEn: string;
  status: "draft" | "published" | "archived";
  publishAt: Date | null;
  publishedAt: Date | null;
  /** For the placeholder count (AC-T24). */
  draft: PageContent;
  published: PageContent | null;
};

/** Every saved content page for the Pages list (`cms.edit`); fixed pages never saved aren't rows yet. */
export async function listPagesForAdmin(actor: Actor): Promise<AdminPageRow[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select({
      slug: cmsPages.slug,
      type: cmsPages.type,
      draft: cmsPages.draft,
      published: cmsPages.published,
      status: cmsPages.status,
      publishAt: cmsPages.publishAt,
      publishedAt: cmsPages.publishedAt,
    })
    .from(cmsPages)
    .orderBy(asc(cmsPages.slug));
  return rows.map((row) => ({ ...row, titleEn: row.draft.titleEn }));
}

export type EditorPage = {
  id: string;
  slug: string;
  type: CmsPageType;
  draft: PageContent;
  status: "draft" | "published" | "archived";
  publishAt: Date | null;
  scheduledNote: string | null;
  scheduledBy: string | null;
  requiresReconsent: boolean;
  publishedAt: Date | null;
  updatedAt: Date;
};

/** A page as the editor loads it, with its schedule and who set it (`cms.edit`); null when not saved yet. */
export async function readPageForEditor(actor: Actor, slug: string): Promise<EditorPage | null> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  const [row] = await requireDb()
    .select({
      id: cmsPages.id,
      slug: cmsPages.slug,
      type: cmsPages.type,
      draft: cmsPages.draft,
      status: cmsPages.status,
      publishAt: cmsPages.publishAt,
      scheduledNote: cmsPages.scheduledNote,
      scheduledBy: profiles.fullName,
      requiresReconsent: cmsPages.requiresReconsent,
      publishedAt: cmsPages.publishedAt,
      updatedAt: cmsPages.updatedAt,
    })
    .from(cmsPages)
    .leftJoin(profiles, eq(profiles.id, cmsPages.scheduledBy))
    .where(eq(cmsPages.slug, slug))
    .limit(1);
  return row ?? null;
}

/** The slugs of the custom pages that are live (public: sitemap, static params). */
export async function readPublishedPageSlugs(): Promise<string[]> {
  const rows = await requireDb()
    .select({ slug: cmsPages.slug })
    .from(cmsPages)
    .where(and(isNotNull(cmsPages.published), inArray(cmsPages.status, ["draft", "published"])))
    .orderBy(asc(cmsPages.slug));
  return rows.map((r) => r.slug);
}

/** The stored re-consent versions (public: every app page compares with it). */
export async function readConsentValue(): Promise<unknown> {
  const [row] = await requireDb().select({ value: cmsSettings.value }).from(cmsSettings).where(eq(cmsSettings.key, CONSENT_SETTINGS_KEY)).limit(1);
  return row?.value ?? null;
}

/** Where a site image is used: a block, page or setting whose draft or published content holds its id. */
export type MediaUse = { kind: "block" | "page" | "setting" | "testimonial" | "slide" | "popup"; name: string; live: boolean };

/**
 * Uses of each id. CMS content is small (tens of rows), so the JSON is read once and searched
 * here rather than with one JSON_SEARCH per image.
 */
export async function mediaUsage(ids: string[]): Promise<Map<string, MediaUse[]>> {
  const usage = new Map<string, MediaUse[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return usage;
  const db = requireDb();
  const [blocks, pages, settings, testimonials, slides, popups] = await Promise.all([
    db.select({ page: cmsBlocks.page, type: cmsBlocks.type, draft: cmsBlocks.draft, published: cmsBlocks.published }).from(cmsBlocks).orderBy(asc(cmsBlocks.page), asc(cmsBlocks.type)),
    db.select({ slug: cmsPages.slug, draft: cmsPages.draft, published: cmsPages.published }).from(cmsPages).orderBy(asc(cmsPages.slug)),
    db.select({ key: cmsSettings.key, value: cmsSettings.value }).from(cmsSettings).orderBy(asc(cmsSettings.key)),
    db
      .select({ name: cmsTestimonials.name, photo: cmsTestimonials.photoAssetId, live: cmsTestimonials.isPublished })
      .from(cmsTestimonials)
      .where(isNotNull(cmsTestimonials.photoAssetId))
      .orderBy(asc(cmsTestimonials.sort)),
    db
      .select({ title: cmsHeroSlides.titleEn, desktop: cmsHeroSlides.desktopAssetId, mobile: cmsHeroSlides.mobileAssetId, live: cmsHeroSlides.isPublished })
      .from(cmsHeroSlides)
      .orderBy(asc(cmsHeroSlides.sort)),
    db
      .select({ title: cmsPopups.titleEn, image: cmsPopups.imageAssetId, live: cmsPopups.isPublished })
      .from(cmsPopups)
      .where(isNotNull(cmsPopups.imageAssetId))
      .orderBy(asc(cmsPopups.createdAt)),
  ]);
  // A hero slide's images (AC-T18): live while the slide is published.
  const slideSources = slides.map((s) => {
    const ids = [s.desktop, s.mobile].filter((x) => x !== null).join(" ");
    return { kind: "slide" as const, name: s.title || "—", draft: s.live ? "" : ids, live: s.live ? ids : "" };
  });
  const sources = [
    ...blocks.map((b) => ({ kind: "block" as const, name: `${b.page} · ${b.type}`, draft: JSON.stringify(b.draft), live: JSON.stringify(b.published ?? null) })),
    ...pages.map((p) => ({ kind: "page" as const, name: p.slug, draft: JSON.stringify(p.draft), live: JSON.stringify(p.published ?? null) })),
    ...settings.map((s) => ({ kind: "setting" as const, name: s.key, draft: "", live: JSON.stringify(s.value) })),
    // A testimonial's photo (AC-T12): live while the testimonial is published.
    ...testimonials.map((t) => ({ kind: "testimonial" as const, name: t.name || "—", draft: t.live ? "" : t.photo!, live: t.live ? t.photo! : "" })),
    ...slideSources,
    // A popup's picture (AC-T22): live while the popup is published.
    ...popups.map((p) => ({ kind: "popup" as const, name: p.title || "—", draft: p.live ? "" : p.image!, live: p.live ? p.image! : "" })),
  ];
  for (const id of ids) {
    for (const s of sources) {
      const live = s.live.includes(id);
      if (live || s.draft.includes(id)) usage.get(id)!.push({ kind: s.kind, name: s.name, live });
    }
  }
  return usage;
}

export type MediaItem = {
  id: string;
  name: string;
  width: number;
  height: number;
  sizeBytes: number;
  altEn: string;
  altHi: string;
  createdAt: Date;
  uses: MediaUse[];
};

export const MEDIA_PAGE_SIZE = 60;

/** The media library, newest first, filtered by name or alt text (`cms.edit`). */
export async function listMedia(actor: Actor, { q = "" }: { q?: string } = {}): Promise<MediaItem[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  const search = q.trim().slice(0, 80);
  const pattern = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await requireDb()
    .select({
      id: mediaAssets.fileId,
      name: mediaAssets.name,
      width: mediaAssets.width,
      height: mediaAssets.height,
      sizeBytes: files.sizeBytes,
      altEn: mediaAssets.altEn,
      altHi: mediaAssets.altHi,
      createdAt: mediaAssets.createdAt,
    })
    .from(mediaAssets)
    .innerJoin(files, eq(files.id, mediaAssets.fileId))
    .where(search ? or(like(mediaAssets.name, pattern), like(mediaAssets.altEn, pattern), like(mediaAssets.altHi, pattern)) : undefined)
    .orderBy(desc(mediaAssets.createdAt), desc(mediaAssets.fileId))
    .limit(MEDIA_PAGE_SIZE);
  const usage = await mediaUsage(rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, uses: usage.get(r.id)! }));
}
