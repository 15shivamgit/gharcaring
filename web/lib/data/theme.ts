import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { cmsSettings } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { DEFAULT_THEME, parseTheme, type Theme } from "@/lib/brand/theme";
import { findFile } from "@/lib/data/files";
import { readStoredFile } from "@/lib/files/storage";

/*
 * The theme (AC-T20, 09 §7.9): one `cms_settings` row, key `theme`. The site reads it through
 * the cache (lib/cms/cached.ts `getTheme`); the Theme tab reads it with its `updatedAt`.
 */

const THEME_KEY = "theme";

/** The saved theme and when it was saved (null: never; the default applies). */
export async function readTheme(): Promise<{ theme: Theme; updatedAt: Date | null }> {
  const [row] = await requireDb().select().from(cmsSettings).where(eq(cmsSettings.key, THEME_KEY)).limit(1);
  return row ? { theme: parseTheme(row.value), updatedAt: row.updatedAt } : { theme: DEFAULT_THEME, updatedAt: null };
}

/** The Theme tab (`cms.edit`; saving needs `cms.publish`). */
export async function loadThemeForAdmin(actor: Actor): Promise<{ theme: Theme; loaded: string | null }> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  const { theme, updatedAt } = await readTheme();
  return { theme, loaded: updatedAt?.toISOString() ?? null };
}

/** The app icon's 512 × 512 PNG, or null when it's gone. */
export async function readAppIconPng(fileId: string): Promise<Buffer | null> {
  const file = await findFile(fileId);
  if (file?.kind !== "cms_media" || file.mime !== "image/png") return null;
  return readStoredFile(file.path);
}
