"use server";

import { refresh } from "next/cache";
import { adminAction } from "@/lib/auth/admin-action";
import { expireTags } from "@/lib/cache/expire-tags";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { saveSettings, SettingsError } from "@/lib/services/settings";
import { SETTINGS_TAG } from "@/lib/settings/cached";

/*
 * The admin Settings page's Save (P4-T10, 08 `/admin/settings`). Rules live in
 * lib/services/settings.ts; this attaches the session, expires the public settings cache (support
 * number, late-cancel fee, warranty days…) and maps refusals to codes + the settings concerned.
 */

export type SaveSettingsResult = { ok: true } | { ok: false; code: ErrorCode | "generic"; keys?: string[] };

export const saveSettingsAction = adminAction("settings.edit", async (actor, changes: unknown): Promise<SaveSettingsResult> => {
  try {
    await saveSettings(actor, changes);
  } catch (error) {
    if (error instanceof SettingsError) return { ok: false, code: error.code, keys: error.keys };
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin] save settings failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  expireTags(SETTINGS_TAG);
  refresh();
  return { ok: true };
});
