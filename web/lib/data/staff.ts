import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { rolePermissions, staffMembers } from "@/lib/db/schema";
import type { StaffAccess } from "@/lib/auth/actor";

/**
 * A staff member's role, cities and their role's permissions, straight from MySQL (AC-T01).
 * getSession() calls this once per request for admins, so a role change or a deactivation applies
 * on their next request. No row or inactive → null (no permissions at all).
 */
export async function loadStaffAccess(userId: string): Promise<StaffAccess | null> {
  const db = requireDb();
  const [row] = await db
    .select({ role: staffMembers.staffRole, cities: staffMembers.cities, isActive: staffMembers.isActive })
    .from(staffMembers)
    .where(eq(staffMembers.userId, userId))
    .limit(1);
  if (!row?.isActive) return null;
  const granted = await db.select({ permission: rolePermissions.permission }).from(rolePermissions).where(eq(rolePermissions.staffRole, row.role));
  const cities = Array.isArray(row.cities) ? row.cities.filter((c): c is string => typeof c === "string" && c.length > 0) : [];
  return { role: row.role, cities, permissions: granted.map((g) => g.permission) };
}
