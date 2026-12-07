import { eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { adminAuditLog, profiles, staffMembers, user } from "@/lib/db/schema";
import { uuidv7 } from "@/lib/db/ids";
import { isIndianMobileE164, placeholderEmail } from "@/lib/auth/phone";

/*
 * `pnpm db:seed --admin 98765xxxxx [--name "Full Name"]` — creates the first admin (P2-T09).
 * Allowed in production: the app never lets anyone pick the admin role themselves, so this
 * ops-run command is the only way in. Consent is left empty on purpose: at first login the
 * person goes through the normal name + consent step and gives it themselves.
 *
 *   new number          → user + profile with role admin, staff role super_admin (AC-T01)
 *   existing customer   → promoted to admin, staff role super_admin
 *   existing admin      → nothing to do
 *   existing mechanic   → refused (use another number)
 */

type SeedDb = MySql2Database<typeof schema>;
export type SeedAdminResult = "created" | "promoted" | "exists";

export function normalisePhone(input: string): string {
  const digits = input.replace(/[\s-]/g, "");
  const e164 = /^[6-9]\d{9}$/.test(digits) ? `+91${digits}` : digits;
  if (!isIndianMobileE164(e164)) throw new Error(`Not an Indian mobile number: ${input}`);
  return e164;
}

export async function seedAdmin(db: SeedDb, phoneInput: string, name?: string | null): Promise<SeedAdminResult> {
  const phone = normalisePhone(phoneInput);
  const fullName = name?.trim() || null;

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: user.id, role: profiles.role, profileId: profiles.id })
      .from(user)
      .leftJoin(profiles, eq(profiles.id, user.id))
      .where(eq(user.phoneNumber, phone))
      .for("update");

    if (existing?.role === "admin") return "exists";
    if (existing?.role === "mechanic") throw new Error(`${phone} is a technician account; use another number for the admin.`);

    let id: string;
    let result: SeedAdminResult;
    if (!existing) {
      id = uuidv7();
      await tx.insert(user).values({ id, name: phone, email: placeholderEmail(phone), phoneNumber: phone, phoneNumberVerified: true });
      await tx.insert(profiles).values({ id, phone, role: "admin", fullName });
      result = "created";
    } else {
      id = existing.id;
      if (existing.profileId) {
        await tx.update(profiles).set({ role: "admin", ...(fullName ? { fullName } : {}) }).where(eq(profiles.id, id));
      } else {
        await tx.insert(profiles).values({ id, phone, role: "admin", fullName });
      }
      result = "promoted";
    }
    // The first admin is the owner: every permission, every city (AC-T01, 09 §2).
    await tx.insert(staffMembers).values({ userId: id, staffRole: "super_admin", cities: [] }).onDuplicateKeyUpdate({ set: { userId: id } });
    await tx.insert(adminAuditLog).values({
      adminId: id,
      action: "admin.grant",
      targetTable: "profiles",
      targetId: id,
      payload: { via: "seed", previousRole: existing?.role ?? null },
    });
    return result;
  });
}
