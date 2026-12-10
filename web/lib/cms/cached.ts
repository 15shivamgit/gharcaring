import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { draftMode } from "next/headers";
import { getDb } from "@/lib/db/client";
import { readBlocks, readCmsSettings, readPage } from "@/lib/data/cms";
import type { CmsPageType } from "@/lib/db/schema/enums";
import type { Locale } from "@/lib/i18n/config";
import { localize } from "./localize";
import { blockTag, CMS_SETTINGS_TAG, pageTag } from "./tags";

/*
 * What public pages read from the CMS (AC-T09, 09 §7.3), cached per page under its own tag:
 * publishing a page's blocks expires `cms:<page>` only (updateTag in the publish action). Outside
 * Draft Mode only published content is returned; in Draft Mode (staff preview) the drafts, and
 * nothing is cached. Both languages come back as one (lib/cms/localize.ts).
 */

export type CmsBlockView = { type: string; data: Record<string, unknown> };

export async function getBlocks(page: string, locale: Locale): Promise<CmsBlockView[]> {
  "use cache";
  cacheLife("settings");
  cacheTag(blockTag(page));
  const { isEnabled } = await draftMode();
  if (!getDb()) return [];
  const rows = await readBlocks(page, { draft: isEnabled });
  return rows.map((r) => ({ type: r.type, data: localize(r.content.data, locale) as Record<string, unknown> }));
}

export type CmsPageView = {
  slug: string;
  type: CmsPageType;
  title: string;
  body: string;
  seoTitle: string | null;
  seoDescription: string | null;
  publishedAt: Date | null;
};

export async function getPage(slug: string, locale: Locale): Promise<CmsPageView | null> {
  "use cache";
  cacheLife("settings");
  cacheTag(pageTag(slug));
  const { isEnabled } = await draftMode();
  if (!getDb()) return null;
  const row = await readPage(slug, { draft: isEnabled });
  if (!row) return null;
  const c = localize(row.content, locale) as { title: string; body: string; seoTitle?: string; seoDescription?: string };
  return { slug: row.slug, type: row.type, title: c.title, body: c.body, seoTitle: c.seoTitle || null, seoDescription: c.seoDescription || null, publishedAt: row.publishedAt };
}

export async function getCmsSettings(): Promise<Record<string, unknown>> {
  "use cache";
  cacheLife("settings");
  cacheTag(CMS_SETTINGS_TAG);
  return getDb() ? readCmsSettings() : {};
}
