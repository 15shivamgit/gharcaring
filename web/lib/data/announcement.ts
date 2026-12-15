import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { cmsSettings } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { ANNOUNCEMENT_KEY, EMPTY_ANNOUNCEMENT, parseAnnouncement, type Announcement } from "@/lib/cms/announcement";

/*
 * The announcement bar (AC-T22, 09 §7.13): one `cms_settings` row, key `announcement`. The site
 * reads it through the cache (lib/cms/cached.ts `getAnnouncement`); the editor with its `updatedAt`.
 */

/** The saved bar and when it was saved (null: never; no bar). */
export async function readAnnouncement(): Promise<{ value: Announcement; updatedAt: Date | null }> {
  const [row] = await requireDb().select().from(cmsSettings).where(eq(cmsSettings.key, ANNOUNCEMENT_KEY)).limit(1);
  return row ? { value: parseAnnouncement(row.value), updatedAt: row.updatedAt } : { value: EMPTY_ANNOUNCEMENT, updatedAt: null };
}

/** The editor (`cms.edit`; saving needs `cms.publish`). */
export async function loadAnnouncementForAdmin(actor: Actor): Promise<{ value: Announcement; loaded: string | null }> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  const { value, updatedAt } = await readAnnouncement();
  return { value, loaded: updatedAt?.toISOString() ?? null };
}
