import "server-only";
import { and, eq, inArray, min } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { appSettings, serviceCategories } from "@/lib/db/schema";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { writeAudit } from "@/lib/services/audit";
import { SETTINGS, isSettingKey, resolveSetting, settingPermission, type SettingKey, type Settings } from "@/lib/settings/registry";
import { getAllSettings } from "@/lib/data/settings";

/*
 * Saving the admin Settings page (P4-T10, 03 §4 `saveSettings`, 09 §7.7). The form sends only the
 * keys it changed, each with the value it loaded (`from`) and the new one (`to`):
 *   - every key must be known and its new value valid for the registry schema;
 *   - cross-field rules run on the merged result (late-cancel fee ≤ the smallest active
 *     inspection fee; distance + rating + acceptance weights > 0);
 *   - concurrency per key: if a key's stored value no longer equals `from`, nothing is saved;
 *   - all keys in one transaction, one audit row per key with before / after.
 * Callers expire the `settings` cache tag afterwards (lib/settings/cached.ts).
 */

/** A refused save, with the settings it is about (field errors, or changed by someone else). */
export class SettingsError extends AppError {
  readonly keys: string[];
  constructor(code: ErrorCode, keys: string[]) {
    super(code, `${code}: ${keys.join(", ")}`);
    this.keys = keys;
  }
}

type Change = { from: unknown; to: unknown };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function parseChanges(input: unknown): Map<SettingKey, Change> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new AppError("VALIDATION");
  const changes = new Map<SettingKey, Change>();
  const unknownKeys: string[] = [];
  for (const [key, change] of Object.entries(input)) {
    if (!isSettingKey(key) || !change || typeof change !== "object" || !("to" in change)) {
      unknownKeys.push(key);
      continue;
    }
    changes.set(key, { from: (change as Change).from, to: (change as Change).to });
  }
  if (unknownKeys.length) throw new SettingsError("VALIDATION", unknownKeys);
  if (changes.size === 0) throw new AppError("VALIDATION");
  return changes;
}

/** Cross-field rules on the settings as they would be after the save. */
async function crossFieldProblems(merged: Settings, changed: Set<SettingKey>): Promise<SettingKey[]> {
  const problems: SettingKey[] = [];
  const w = merged.dispatch_score_weights;
  if (changed.has("dispatch_score_weights") && w.distance + w.rating + w.acceptance <= 0) problems.push("dispatch_score_weights");
  if (changed.has("late_cancel_fee_paise")) {
    const [row] = await requireDb()
      .select({ lowest: min(serviceCategories.inspectionFeePaise) })
      .from(serviceCategories)
      .where(and(eq(serviceCategories.isActive, true), eq(serviceCategories.kind, "repair"))); // scrap pickups are free (06 §16)
    const lowest = row?.lowest ?? null;
    if (lowest !== null && merged.late_cancel_fee_paise > Number(lowest)) problems.push("late_cancel_fee_paise");
  }
  return problems;
}

export async function saveSettings(actor: Actor, input: unknown): Promise<{ saved: SettingKey[] }> {
  if (!hasPermission(actor, "settings.edit")) throw new AppError("FORBIDDEN");
  const changes = parseChanges(input);
  // Each key's own permission (09 §7.7 v2).
  if ([...changes.keys()].some((key) => !hasPermission(actor, settingPermission(key)))) throw new AppError("FORBIDDEN");

  const values = new Map<SettingKey, unknown>();
  const invalid: SettingKey[] = [];
  for (const [key, change] of changes) {
    const parsed = SETTINGS[key].schema.safeParse(change.to);
    if (parsed.success) values.set(key, parsed.data);
    else invalid.push(key);
  }
  if (invalid.length) throw new SettingsError("VALIDATION", invalid);

  const current = await getAllSettings();
  const merged = { ...current, ...Object.fromEntries(values) } as Settings;
  const problems = await crossFieldProblems(merged, new Set(values.keys()));
  if (problems.length) throw new SettingsError("VALIDATION", problems);

  const keys = [...values.keys()];
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      // Lock the stored rows (missing ones stay defaults; a parallel insert of the same key then
      // collides on the primary key and this transaction retries).
      const rows = await tx.select().from(appSettings).where(inArray(appSettings.key, keys)).for("update");
      const stored = new Map(rows.map((r) => [r.key, r.value]));
      const changedMeanwhile = keys.filter((key) => !same(resolveSetting(key, stored.get(key)), changes.get(key)!.from));
      if (changedMeanwhile.length) throw new SettingsError("SETTINGS_CHANGED", changedMeanwhile);

      for (const key of keys) {
        const before = resolveSetting(key, stored.get(key));
        const after = values.get(key);
        if (same(before, after)) continue;
        await tx.insert(appSettings).values({ key, value: after }).onDuplicateKeyUpdate({ set: { value: after } });
        await writeAudit(tx, actor, { action: "setting.update", targetTable: "app_settings", targetId: key, payload: { before, after } });
      }
    }),
  );
  return { saved: keys };
}
