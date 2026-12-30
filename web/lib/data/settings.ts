import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { appSettings } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { writeAudit } from "@/lib/services/audit";
import {
  SETTINGS,
  defaultSettings,
  isSettingKey,
  resolveSetting,
  type SettingKey,
  type SettingValue,
  type Settings,
} from "@/lib/settings/registry";

/*
 * App settings (03-data-model §3 app_settings). Reads are server-side only (they feed services
 * and pages); writes are admin only and validated against the registry.
 */

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const [row] = await requireDb().select().from(appSettings).where(eq(appSettings.key, key)).limit(1);
  return resolveSetting(key, row?.value);
}

export async function getAllSettings(): Promise<Settings> {
  const rows = await requireDb().select().from(appSettings);
  const out = defaultSettings() as Record<SettingKey, unknown>;
  for (const row of rows) {
    if (isSettingKey(row.key)) out[row.key] = resolveSetting(row.key, row.value);
  }
  return out as Settings;
}

/** The values the admin Settings page starts from (P4-T10): every key, stored or default. */
export async function getSettingsForAdmin(actor: Actor): Promise<Settings> {
  if (!hasPermission(actor, "settings.edit")) throw new AppError("FORBIDDEN");
  return getAllSettings();
}

/**
 * Writes one setting (admin; scripts and tests — the Settings page uses `saveSettings`). Callers in a Server Action must also expire the public settings
 * cache: expireTags(SETTINGS_TAG) from lib/settings/cached.ts (AC-T07's Settings page will).
 */
export async function setSetting(actor: Actor, key: string, value: unknown): Promise<void> {
  if (!hasPermission(actor, "settings.edit")) throw new AppError("FORBIDDEN");
  if (!isSettingKey(key)) throw new AppError("VALIDATION", `Unknown setting ${key}`);
  const parsed = SETTINGS[key].schema.safeParse(value);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  await requireDb().transaction(async (tx) => {
    await tx
      .insert(appSettings)
      .values({ key, value: parsed.data })
      .onDuplicateKeyUpdate({ set: { value: parsed.data } });
    await writeAudit(tx, actor, { action: "setting.update", targetTable: "app_settings", targetId: key, payload: { value: parsed.data } });
  });
}
