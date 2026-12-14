import "server-only";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { cmsSettings, files, mediaAssets } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { ACCENT_KEYS, PRESET_KEYS, parseTheme, themeSchema, type FestiveAccent, type Theme, type ThemePreset } from "@/lib/brand/theme";
import { sameJson } from "@/lib/cms/json";
import { imageDimensions } from "@/lib/files/dimensions";
import { detectImageMime } from "@/lib/files/sniff";
import { removeStoredFile, saveFile } from "@/lib/files/storage";
import { writeAudit } from "./audit";

/*
 * Website → Theme (AC-T20, 09 §7.9). The theme goes live when saved, so saving needs
 * `cms.publish`. The form sends the `updatedAt` it loaded (null = never saved; CONTENT_CHANGED).
 * A new app icon comes with the 512 × 512 PNG the browser drew from the chosen picture; the old
 * generated PNG is removed. The caller expires `cms:theme`.
 */

export const THEME_KEY = "theme";
export const APP_ICON_SIDE = 512;
export const APP_ICON_MAX_BYTES = 500_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const themeInput = z
  .object({
    preset: z.enum(PRESET_KEYS as [ThemePreset, ...ThemePreset[]]),
    logoId: z.union([z.literal(""), z.string().regex(UUID)]),
    appIcon: z
      .object({ sourceId: z.string().regex(UUID), background: z.string().regex(/^#[0-9a-f]{6}$/) })
      .strict()
      .nullable(),
    festive: z
      .object({ accent: z.enum(ACCENT_KEYS as [FestiveAccent, ...FestiveAccent[]]), startsAt: z.iso.datetime({ offset: true }).nullable(), endsAt: z.iso.datetime({ offset: true }) })
      .strict()
      .nullable(),
    loaded: z.string().nullable(),
  })
  .strict();

export type SavedTheme = { updatedAt: string; changed: boolean };

/** Checks the PNG the browser made: type, 512 × 512, size. */
function checkIcon(bytes: Uint8Array) {
  if (bytes.byteLength === 0 || detectImageMime(bytes) !== "image/png") throw new AppError("FILE_TYPE_NOT_ALLOWED");
  if (bytes.byteLength > APP_ICON_MAX_BYTES) throw new AppError("FILE_TOO_LARGE");
  const size = imageDimensions(bytes);
  if (size?.width !== APP_ICON_SIDE || size.height !== APP_ICON_SIDE) throw new AppError("VALIDATION", "appIcon: 512 × 512");
}

export async function saveTheme(actor: Actor, input: unknown, icon: Uint8Array | null = null, { now = new Date() }: { now?: Date } = {}): Promise<SavedTheme> {
  if (!hasPermission(actor, "cms.publish")) throw new AppError("FORBIDDEN");
  const r = themeInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  const { loaded, appIcon, ...rest } = r.data;
  if (rest.festive?.startsAt && new Date(rest.festive.startsAt) >= new Date(rest.festive.endsAt)) throw new AppError("VALIDATION", "festive.endsAt: window");
  if (icon) checkIcon(icon);

  // The pictures must be in the media library.
  const ids = [rest.logoId, appIcon?.sourceId].filter((id): id is string => Boolean(id));
  if (ids.length) {
    const found = new Set((await requireDb().select({ id: mediaAssets.fileId }).from(mediaAssets).where(inArray(mediaAssets.fileId, ids))).map((m) => m.id));
    if (rest.logoId && !found.has(rest.logoId)) throw new AppError("VALIDATION", "logoId");
    if (appIcon && !found.has(appIcon.sourceId)) throw new AppError("VALIDATION", "appIcon");
  }

  // A new icon is written first; if the save fails it is removed again.
  const fileId = icon ? uuidv7() : null;
  const path = fileId ? `site-media/app-icon-${fileId}.png` : null;
  if (icon && path) await saveFile(path, icon);
  // The PNG the new one replaces, removed from disk once the save is in.
  const old = { path: null as string | null };
  try {
    const result = await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const [row] = await tx.select().from(cmsSettings).where(eq(cmsSettings.key, THEME_KEY)).for("update");
        if (row ? loaded === null || row.updatedAt.getTime() !== new Date(loaded).getTime() : loaded !== null) throw new AppError("CONTENT_CHANGED");
        const before = row ? parseTheme(row.value) : null;
        // The icon: a new PNG, else the one already made from the same picture; a picture
        // without its PNG can't be saved.
        let next: Theme["appIcon"] = null;
        if (appIcon) {
          if (fileId) next = { sourceId: appIcon.sourceId, fileId, background: appIcon.background };
          else if (before?.appIcon?.sourceId === appIcon.sourceId) next = before.appIcon;
          else throw new AppError("VALIDATION", "appIcon: no icon file");
        }
        const value: Theme = themeSchema.parse({ ...rest, appIcon: next });
        if (row && before && sameJson(before, value)) return { updatedAt: row.updatedAt.toISOString(), changed: false };
        if (fileId && path) await tx.insert(files).values({ id: fileId, ownerId: actor.userId, kind: "cms_media", path, mime: "image/png", sizeBytes: icon!.byteLength });
        if (before?.appIcon && before.appIcon.fileId !== next?.fileId) {
          const [file] = await tx.select({ path: files.path }).from(files).where(eq(files.id, before.appIcon.fileId));
          await tx.delete(files).where(eq(files.id, before.appIcon.fileId));
          old.path = file?.path ?? null;
        }
        if (row) await tx.update(cmsSettings).set({ value, updatedBy: actor.userId, updatedAt: now }).where(eq(cmsSettings.key, THEME_KEY));
        else await tx.insert(cmsSettings).values({ key: THEME_KEY, value, updatedBy: actor.userId, updatedAt: now });
        await writeAudit(tx, actor, { action: "cms.theme", targetTable: "cms_settings", targetId: THEME_KEY, payload: { before, after: value } });
        return { updatedAt: now.toISOString(), changed: true };
      }),
    );
    if (old.path) await removeStoredFile(old.path).catch(() => {});
    return result;
  } catch (error) {
    if (path) await removeStoredFile(path).catch(() => {});
    // Two first saves at once: the second one is "changed meanwhile".
    const e = error as { code?: string; cause?: { code?: string } };
    if (e.code === "ER_DUP_ENTRY" || e.cause?.code === "ER_DUP_ENTRY") throw new AppError("CONTENT_CHANGED");
    throw error;
  }
}
