import "server-only";
import { eq, inArray } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { cmsSettings } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { sameJson } from "@/lib/cms/json";
import { SITE_SETTING_KEYS, SITE_SETTING_SCHEMAS, type SiteSettingKey } from "@/lib/cms/site-settings";
import { writeAudit } from "./audit";

/*
 * Website → Site settings (AC-T10, 09 §7.1). The values go live at once, so saving needs
 * `cms.publish`. Each group carries the `updatedAt` the form loaded (null = never saved); if one
 * changed since, nothing is saved (`CONTENT_CHANGED`). Only changed groups are written and audited
 * (`cms.settings`, before/after). The caller expires `cms:settings`.
 */

export type SiteSettingsInput = { values: Partial<Record<SiteSettingKey, unknown>>; loaded: Partial<Record<SiteSettingKey, string | null>> };

export async function saveSiteSettings(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<{ changed: SiteSettingKey[] }> {
  if (!hasPermission(actor, "cms.publish")) throw new AppError("FORBIDDEN");
  const { values, loaded } = (input ?? {}) as SiteSettingsInput;
  if (typeof values !== "object" || values === null || typeof loaded !== "object" || loaded === null) throw new AppError("VALIDATION", "values");
  const keys = Object.keys(values) as SiteSettingKey[];
  const parsed = new Map<SiteSettingKey, Record<string, string>>();
  for (const key of keys) {
    if (!SITE_SETTING_KEYS.includes(key)) throw new AppError("VALIDATION", `${key}: unknown`);
    const r = SITE_SETTING_SCHEMAS[key].safeParse(values[key]);
    if (!r.success) throw new AppError("VALIDATION", `${key}.${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
    parsed.set(key, r.data as Record<string, string>);
  }
  if (parsed.size === 0) return { changed: [] };

  try {
    return await withTxRetry(() =>
      requireDb().transaction(async (tx) => {
        const rows = await tx.select().from(cmsSettings).where(inArray(cmsSettings.key, keys)).for("update");
        const changed: SiteSettingKey[] = [];
        for (const key of keys) {
          const row = rows.find((r) => r.key === key);
          const was = loaded[key] ?? null;
          if (row ? was === null || row.updatedAt.getTime() !== new Date(was).getTime() : was !== null) throw new AppError("CONTENT_CHANGED", key);
          const value = parsed.get(key)!;
          if (row && sameJson(row.value, value)) continue;
          if (row) await tx.update(cmsSettings).set({ value, updatedBy: actor.userId, updatedAt: now }).where(eq(cmsSettings.key, key));
          else await tx.insert(cmsSettings).values({ key, value, updatedBy: actor.userId, updatedAt: now });
          await writeAudit(tx, actor, { action: "cms.settings", targetTable: "cms_settings", payload: { key, before: row?.value ?? null, after: value } });
          changed.push(key);
        }
        return { changed };
      }),
    );
  } catch (error) {
    // Two first saves of the same group at once: the second one is "changed meanwhile".
    const e = error as { code?: string; cause?: { code?: string } };
    if (e.code === "ER_DUP_ENTRY" || e.cause?.code === "ER_DUP_ENTRY") throw new AppError("CONTENT_CHANGED");
    throw error;
  }
}
