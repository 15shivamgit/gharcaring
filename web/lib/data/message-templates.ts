import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { messageTemplates, profiles } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { isNotificationType, type NoticeOverride, type NotificationType } from "@/lib/notifications/catalog";

/*
 * Notification templates (AC-T08, 09 §6.6): the active staff edits, read by the push sender and the
 * notification centres through a 1-minute in-memory cache (a save in this process clears it), and
 * the lists for Communication → Notifications and the editor (`comms.templates`).
 */

export const TEMPLATE_CACHE_MS = 60_000;
type TemplateCache = { at: number; map: Map<NotificationType, NoticeOverride> };
// On globalThis: the webpack build (Hostinger) can load this module more than once per process, and a
// save would then clear only its own copy.
const g = globalThis as unknown as { gharcareTemplateCache?: TemplateCache };

/** Clears the cache (a save, a restore, back to default). */
export function clearTemplateCache(): void {
  g.gharcareTemplateCache = undefined;
}

/** The active templates by type, in both languages. Types without one aren't in the map. */
export async function activeTemplateOverrides(now = Date.now()): Promise<Map<NotificationType, NoticeOverride>> {
  const cache = g.gharcareTemplateCache;
  if (cache && now >= cache.at && now - cache.at < TEMPLATE_CACHE_MS) return cache.map;
  const rows = await requireDb()
    .select({ event: messageTemplates.event, titleEn: messageTemplates.titleEn, titleHi: messageTemplates.titleHi, bodyEn: messageTemplates.bodyEn, bodyHi: messageTemplates.bodyHi })
    .from(messageTemplates)
    .where(and(eq(messageTemplates.isActive, true), eq(messageTemplates.channel, "push")));
  const map = new Map<NotificationType, NoticeOverride>();
  for (const r of rows) {
    if (isNotificationType(r.event)) map.set(r.event, { en: { title: r.titleEn, body: r.bodyEn }, hi: { title: r.titleHi, body: r.bodyHi } });
  }
  g.gharcareTemplateCache = { at: now, map };
  return map;
}

export type ActiveTemplate = { version: number; titleEn: string; createdAt: Date };

/** The active version of each edited type (Communication → Notifications). */
export async function listActiveTemplates(actor: Actor): Promise<Map<NotificationType, ActiveTemplate>> {
  if (!hasPermission(actor, "comms.templates")) throw new AppError("FORBIDDEN");
  const rows = await requireDb()
    .select({ event: messageTemplates.event, version: messageTemplates.version, titleEn: messageTemplates.titleEn, createdAt: messageTemplates.createdAt })
    .from(messageTemplates)
    .where(and(eq(messageTemplates.isActive, true), eq(messageTemplates.channel, "push")));
  const out = new Map<NotificationType, ActiveTemplate>();
  for (const r of rows) if (isNotificationType(r.event)) out.set(r.event, { version: r.version, titleEn: r.titleEn, createdAt: r.createdAt });
  return out;
}

export type TemplateVersion = {
  id: string;
  version: number;
  isActive: boolean;
  titleEn: string;
  titleHi: string;
  bodyEn: string;
  bodyHi: string;
  note: string | null;
  by: string | null;
  createdAt: Date;
};

/** Every saved version of a type, newest first (the editor). */
export async function listTemplateVersions(actor: Actor, type: NotificationType): Promise<TemplateVersion[]> {
  if (!hasPermission(actor, "comms.templates")) throw new AppError("FORBIDDEN");
  return requireDb()
    .select({
      id: messageTemplates.id,
      version: messageTemplates.version,
      isActive: messageTemplates.isActive,
      titleEn: messageTemplates.titleEn,
      titleHi: messageTemplates.titleHi,
      bodyEn: messageTemplates.bodyEn,
      bodyHi: messageTemplates.bodyHi,
      note: messageTemplates.note,
      by: profiles.fullName,
      createdAt: messageTemplates.createdAt,
    })
    .from(messageTemplates)
    .leftJoin(profiles, eq(profiles.id, messageTemplates.updatedBy))
    .where(and(eq(messageTemplates.event, type), eq(messageTemplates.channel, "push")))
    .orderBy(desc(messageTemplates.version))
    .limit(50);
}
