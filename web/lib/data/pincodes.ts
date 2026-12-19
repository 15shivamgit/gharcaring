import "server-only";
import { and, asc, count, eq, inArray, like, or, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { servicePincodes, type ServicePincode } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { cityScope, hasPermission } from "@/lib/auth/permissions";
import { writeAudit } from "@/lib/services/audit";
import { PIN_RE, parsePincodeLines, type PincodeRow, type SkipReason } from "@/lib/areas/pincode-import";

/*
 * PIN codes we serve (03 `service_pincodes`, P4-T05): the public check reads the active ones
 * (cached, lib/areas/cached.ts); staff with `areas.edit` search, switch and import the PINs of
 * their cities at /admin/areas. Every change is audited.
 */

/** How many rows the admin list shows at once. */
export const ADMIN_PINCODE_ROWS = 100;

/** Active PINs → city (public; for the cached lookup). */
export async function listActivePincodes(): Promise<{ pincode: string; city: string }[]> {
  return requireDb()
    .select({ pincode: servicePincodes.pincode, city: servicePincodes.city })
    .from(servicePincodes)
    .where(eq(servicePincodes.isActive, true));
}

function scopeWhere(actor: Actor) {
  const cities = cityScope(actor);
  return cities ? inArray(servicePincodes.city, cities) : undefined;
}

/** PINs in the staff member's cities matching `q` (a PIN's start or a city's name), up to 100. */
export async function listPincodesForAdmin(actor: Actor, q = ""): Promise<{ rows: ServicePincode[]; active: number; total: number }> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const query = q.trim().slice(0, 64);
  const match = query ? or(like(servicePincodes.pincode, `${query.replace(/[%_\\]/g, "")}%`), eq(servicePincodes.city, query)) : undefined;
  const [rows, [totals]] = await Promise.all([
    db
      .select()
      .from(servicePincodes)
      .where(and(scopeWhere(actor), match))
      .orderBy(asc(servicePincodes.pincode))
      .limit(ADMIN_PINCODE_ROWS),
    db
      .select({ total: count(), active: sql<number>`COALESCE(SUM(${servicePincodes.isActive}), 0)` })
      .from(servicePincodes)
      .where(scopeWhere(actor)),
  ]);
  return { rows, active: Number(totals?.active ?? 0), total: totals?.total ?? 0 };
}

/** Switches one PIN on or off. Another city's (or an unknown) PIN answers NOT_FOUND. */
export async function setPincodeActive(actor: Actor, pincode: string, isActive: boolean): Promise<void> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  if (!PIN_RE.test(pincode)) throw new AppError("NOT_FOUND");
  await requireDb().transaction(async (tx) => {
    const [row] = await tx.select().from(servicePincodes).where(eq(servicePincodes.pincode, pincode)).for("update");
    if (!row || !hasPermission(actor, "areas.edit", row.city)) throw new AppError("NOT_FOUND");
    if (row.isActive === isActive) return;
    await tx.update(servicePincodes).set({ isActive }).where(eq(servicePincodes.pincode, pincode));
    await writeAudit(tx, actor, { action: "pincode.update", targetTable: "service_pincodes", targetId: pincode, payload: { before: { isActive: row.isActive }, after: { isActive } } });
  });
}

export type ImportSkip = { line: number; reason: SkipReason | "scope" };
export type ImportResult = { added: number; updated: number; skipped: ImportSkip[] };

/**
 * Adds new PINs and updates known ones from lines `pincode,city[,active]` (09 §6.4). Lines for a
 * city outside the staff member's scope — or a known PIN of such a city — are skipped (`scope`).
 * TOO_MANY when over 2000 lines; nothing is written then.
 */
export async function importPincodes(actor: Actor, text: string): Promise<ImportResult> {
  if (!hasPermission(actor, "areas.edit")) throw new AppError("FORBIDDEN");
  const parsed = parsePincodeLines(text);
  if (parsed.tooMany) throw new AppError("VALIDATION", "tooMany");

  const skipped: ImportSkip[] = [...parsed.skipped];
  const lineOf = new Map<string, number>();
  for (const [i, raw] of text.replace(/^\uFEFF/, "").split(/\r?\n/).entries()) {
    const pin = raw.split(/[,;\t]/)[0]?.replace(/["\s]/g, "");
    if (pin && !lineOf.has(pin)) lineOf.set(pin, i + 1);
  }

  let added = 0;
  let updated = 0;
  await requireDb().transaction(async (tx) => {
    const pins = parsed.rows.map((r) => r.pincode);
    const known = pins.length
      ? new Map((await tx.select().from(servicePincodes).where(inArray(servicePincodes.pincode, pins)).for("update")).map((r) => [r.pincode, r]))
      : new Map<string, ServicePincode>();

    const fresh: PincodeRow[] = [];
    for (const row of parsed.rows) {
      const current = known.get(row.pincode);
      if (!hasPermission(actor, "areas.edit", row.city) || (current && !hasPermission(actor, "areas.edit", current.city))) {
        skipped.push({ line: lineOf.get(row.pincode)!, reason: "scope" });
        continue;
      }
      if (!current) {
        fresh.push(row);
      } else if (current.city !== row.city || current.isActive !== row.isActive) {
        await tx.update(servicePincodes).set({ city: row.city, isActive: row.isActive }).where(eq(servicePincodes.pincode, row.pincode));
        updated++;
      }
    }
    for (let i = 0; i < fresh.length; i += 500) await tx.insert(servicePincodes).values(fresh.slice(i, i + 500));
    added = fresh.length;
    if (added || updated) {
      await writeAudit(tx, actor, { action: "pincode.import", targetTable: "service_pincodes", targetId: null, payload: { added, updated, skipped: skipped.length } });
    }
  });
  skipped.sort((a, b) => a.line - b.line);
  return { added, updated, skipped };
}
