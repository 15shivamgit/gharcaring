import "server-only";
import { asc, desc, eq, max, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/mysql-core";
import { requireDb } from "@/lib/db/client";
import { isUuid } from "@/lib/db/ids";
import { profiles, session, staffMembers, user } from "@/lib/db/schema";
import type { StaffRole } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";

/* Staff & roles (AC-T17, 09 §6.8): super admins only (`staff.manage`). */

export type StaffRow = {
  userId: string;
  name: string | null;
  phone: string;
  staffRole: StaffRole;
  /** Empty = every city. */
  cities: string[];
  isActive: boolean;
  /** Two-step sign-in set up (P8-T04). */
  mfaEnabled: boolean;
  /** Their newest session; null when they have none. */
  lastActiveAt: Date | null;
  invitedByName: string | null;
  createdAt: Date;
};

const inviter = alias(profiles, "inviter");

function rows() {
  const lastActive = requireDb()
    .select({ userId: session.userId, at: max(session.updatedAt).as("at") })
    .from(session)
    .groupBy(session.userId)
    .as("last_active");
  return requireDb()
    .select({
      userId: staffMembers.userId,
      name: profiles.fullName,
      phone: profiles.phone,
      staffRole: staffMembers.staffRole,
      cities: staffMembers.cities,
      isActive: staffMembers.isActive,
      mfaEnabled: user.twoFactorEnabled,
      lastActiveAt: lastActive.at,
      invitedByName: inviter.fullName,
      createdAt: staffMembers.createdAt,
    })
    .from(staffMembers)
    .innerJoin(profiles, eq(profiles.id, staffMembers.userId))
    .innerJoin(user, eq(user.id, staffMembers.userId))
    .leftJoin(lastActive, eq(lastActive.userId, staffMembers.userId))
    .leftJoin(inviter, eq(inviter.id, staffMembers.invitedBy))
    .$dynamic();
}

function shape(row: Awaited<ReturnType<ReturnType<typeof rows>["execute"]>>[number]): StaffRow {
  const at = row.lastActiveAt as Date | string | null;
  return {
    ...row,
    cities: Array.isArray(row.cities) ? row.cities : [],
    lastActiveAt: at === null ? null : at instanceof Date ? at : new Date(`${at.replace(" ", "T")}Z`),
  };
}

/** Everyone on staff: active ones first, then by name. */
export async function listStaff(actor: Actor): Promise<StaffRow[]> {
  if (!hasPermission(actor, "staff.manage")) throw new AppError("FORBIDDEN");
  const found = await rows().orderBy(desc(staffMembers.isActive), asc(sql`coalesce(${profiles.fullName}, ${profiles.phone})`));
  return found.map(shape);
}

export async function getStaffMember(actor: Actor, id: string): Promise<StaffRow> {
  if (!hasPermission(actor, "staff.manage")) throw new AppError("FORBIDDEN");
  if (!isUuid(id)) throw new AppError("NOT_FOUND");
  const [row] = await rows().where(eq(staffMembers.userId, id)).limit(1);
  if (!row) throw new AppError("NOT_FOUND");
  return shape(row);
}
