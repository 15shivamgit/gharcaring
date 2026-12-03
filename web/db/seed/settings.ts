import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { appSettings } from "@/lib/db/schema";
import { SETTINGS, isSettingKey } from "@/lib/settings/registry";

type SeedDb = MySql2Database<typeof schema>;

/**
 * `pnpm db:seed --set key=value` (P2-T12): sets one app setting from the command line, until the
 * admin Settings page exists (AC-T07). The value is read as JSON when it parses (numbers,
 * arrays, objects), otherwise as plain text; then validated against the registry.
 * Returns the stored value. Throws on an unknown key or an invalid value.
 */
export async function setSettingFromCli(db: SeedDb, assignment: string): Promise<{ key: string; value: unknown }> {
  const eq = assignment.indexOf("=");
  if (eq <= 0) throw new Error(`Expected key=value, got "${assignment}"`);
  const key = assignment.slice(0, eq).trim();
  const raw = assignment.slice(eq + 1);
  if (!isSettingKey(key)) throw new Error(`Unknown setting "${key}". Known: ${Object.keys(SETTINGS).join(", ")}`);
  let candidate: unknown = raw;
  try {
    candidate = JSON.parse(raw);
  } catch {
    // plain text
  }
  // "+919876543210" parses as a JSON number; phone-like settings are strings.
  if (typeof candidate === "number" && SETTINGS[key].schema.safeParse(raw).success) candidate = raw;
  const parsed = SETTINGS[key].schema.safeParse(candidate);
  if (!parsed.success) throw new Error(`Invalid value for ${key}: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
  await db.insert(appSettings).values({ key, value: parsed.data }).onDuplicateKeyUpdate({ set: { value: parsed.data } });
  return { key, value: parsed.data };
}
