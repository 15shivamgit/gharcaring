"use server";

import { refresh, updateTag } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { isAppError, type ErrorCode } from "@/lib/errors";
import { saveSettings, SettingsError } from "@/lib/services/settings";
import { SETTINGS_TAG } from "@/lib/settings/cached";

/*
 * The admin Settings page's Save (P4-T10, 08 `/admin/settings`). Rules live in
 * lib/services/settings.ts; this attaches the session, expires the public settings cache (support
 * number, late-cancel fee, warranty days…) and maps refusals to codes + the settings concerned.
 */

export type SaveSettingsResult = { ok: true } | { ok: false; code: ErrorCode | "generic"; keys?: string[] };

export async function saveSettingsAction(changes: unknown): Promise<SaveSettingsResult> {
  const session = await getSession();
  if (!session) return { ok: false, code: "UNAUTHENTICATED" };
  try {
    await saveSettings(session.actor, changes);
  } catch (error) {
    if (error instanceof SettingsError) return { ok: false, code: error.code, keys: error.keys };
    if (isAppError(error)) return { ok: false, code: error.code };
    console.error("[admin] save settings failed", error instanceof Error ? error.message : error);
    return { ok: false, code: "generic" };
  }
  updateTag(SETTINGS_TAG);
  refresh();
  return { ok: true };
}
