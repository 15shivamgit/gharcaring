import "server-only";
import { asc } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { cmsMenus, cmsPages, type CmsMenu } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { MENU_KEYS, menuDefault, type MenuContent, type MenuKey, type MenuTargets } from "@/lib/cms/menus";
import { FIXED_PAGES } from "@/lib/cms/pages";
import { sameJson } from "@/lib/cms/json";
import { listActiveCategories } from "@/lib/data/catalog";
import { readPublishedPageSlugs } from "@/lib/data/cms";
import { loadMessages } from "@/lib/i18n/messages";

/*
 * Menu reads (AC-T19, 09 §7.10). The public site reads the published copies through the cache
 * (lib/cms/cached.ts); the editor reads every menu with its draft and the pages and services it
 * can link to.
 */

/** Every stored menu by key. */
export async function readMenus(): Promise<Map<MenuKey, CmsMenu>> {
  const rows = await requireDb().select().from(cmsMenus);
  return new Map(rows.map((r) => [r.key as MenuKey, r]));
}

/** What a published menu may link to right now: built-in and published pages, active services. */
export async function readMenuTargets(): Promise<MenuTargets> {
  const [published, services] = await Promise.all([readPublishedPageSlugs(), listActiveCategories()]);
  return {
    pages: new Set([...FIXED_PAGES.map((p) => p.slug), ...published]),
    services: services.map((s) => ({ slug: s.slug, en: s.nameEn, hi: s.nameHi })),
  };
}

export type MenuState = "default" | "changed" | "published";

export type AdminMenu = {
  key: MenuKey;
  /** What the editor starts from: the draft, else the published copy, else the default. */
  content: MenuContent;
  state: MenuState;
  /** The `updatedAt` to send back (null: no row yet). */
  updatedAt: Date | null;
  publishedAt: Date | null;
};

/** Pages the editor can pick: built-in ones and every custom page, with whether it is live. */
export type MenuPageOption = { slug: string; titleEn: string; titleHi: string; live: boolean };
export type MenuServiceOption = { slug: string; nameEn: string; nameHi: string };

/** The Menus tab (`cms.edit`): every menu, and the pages and services to link to. */
export async function listMenusForAdmin(actor: Actor): Promise<{ menus: AdminMenu[]; pages: MenuPageOption[]; services: MenuServiceOption[] }> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  const [rows, pageRows, services, en, hi] = await Promise.all([
    readMenus(),
    requireDb().select({ slug: cmsPages.slug, draft: cmsPages.draft, published: cmsPages.published, status: cmsPages.status }).from(cmsPages).orderBy(asc(cmsPages.slug)),
    listActiveCategories(),
    loadMessages("en"),
    loadMessages("hi"),
  ]);
  const menus = MENU_KEYS.map((key): AdminMenu => {
    const row = rows.get(key);
    const fallback = menuDefault(key, en, hi);
    if (!row) return { key, content: fallback, state: "default", updatedAt: null, publishedAt: null };
    // Never published: the site shows the default, so a draft equal to it has nothing to publish.
    const live = row.published ?? fallback;
    const state: MenuState = !sameJson(row.draft, live) ? "changed" : row.published ? "published" : "default";
    return { key, content: row.draft, state, updatedAt: row.updatedAt, publishedAt: row.publishedAt };
  });
  const stored = new Map(pageRows.map((p) => [p.slug, p]));
  const fixed = FIXED_PAGES.map((p): MenuPageOption => {
    const row = stored.get(p.slug);
    const content = row?.published ?? row?.draft;
    return { slug: p.slug, titleEn: content?.titleEn || en.cmsPages[p.key].title, titleHi: content?.titleHi || hi.cmsPages[p.key].title, live: true };
  });
  const custom = pageRows
    .filter((p) => !FIXED_PAGES.some((f) => f.slug === p.slug))
    .map((p): MenuPageOption => {
      const content = p.published ?? p.draft;
      return { slug: p.slug, titleEn: content.titleEn, titleHi: content.titleHi, live: p.published !== null && p.status !== "archived" };
    });
  return { menus, pages: [...fixed, ...custom], services: services.map((s) => ({ slug: s.slug, nameEn: s.nameEn, nameHi: s.nameHi })) };
}
