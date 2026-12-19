import "server-only";
import { and, count, eq, ne } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { isUuid, uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { profiles, session, staffMembers, twoFactor, user } from "@/lib/db/schema";
import type { StaffRole } from "@/lib/db/schema/enums";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { placeholderEmail } from "@/lib/auth/phone";
import { staffAccessInput, staffDeactivateReason, staffInviteInput } from "@/lib/validation/staff";
import { lockAccountByPhone } from "./assisted-onboarding";
import { writeAudit } from "./audit";

/*
 * Staff & roles (AC-T17, 09 §6.8): invite, change role and cities, deactivate / reactivate, reset
 * two-step sign-in. Super admins only (`staff.manage`). getSession() reads the staff row on every
 * request, so a change applies on the person's next request; deactivating and resetting also
 * delete their sessions, so they are signed out at once.
 */

function guard(actor: Actor) {
  if (!hasPermission(actor, "staff.manage")) throw new AppError("FORBIDDEN");
}

function parse<T>(schema: { safeParse(v: unknown): { success: true; data: T } | { success: false; error: { message: string } } }, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new AppError("VALIDATION", parsed.error.message);
  return parsed.data;
}

/** Invites by phone: creates the account when it's new, or turns a customer's into a staff one. */
export async function inviteStaff(actor: Actor, input: unknown): Promise<{ userId: string; newAccount: boolean }> {
  guard(actor);
  const data = parse(staffInviteInput, input);

  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const found = await lockAccountByPhone(tx, data.phone);
      let id: string;
      let newAccount = false;
      if (!found) {
        id = uuidv7();
        await tx.insert(user).values({ id, name: data.fullName, email: placeholderEmail(data.phone), phoneNumber: data.phone, phoneNumberVerified: true });
        await tx.insert(profiles).values({ id, phone: data.phone, role: "admin", fullName: data.fullName });
        newAccount = true;
      } else if (!found.profileId) {
        id = found.id;
        await tx.insert(profiles).values({ id, phone: data.phone, role: "admin", fullName: data.fullName });
      } else {
        if (found.deletedAt || found.role === "mechanic") throw new AppError("STAFF_NUMBER_IN_USE");
        id = found.id;
        const [existing] = await tx.select({ userId: staffMembers.userId }).from(staffMembers).where(eq(staffMembers.userId, id)).for("update");
        if (existing) throw new AppError("ALREADY_STAFF");
        await tx
          .update(profiles)
          .set({ role: "admin", ...(found.fullName ? {} : { fullName: data.fullName }) })
          .where(eq(profiles.id, id));
      }
      await tx.insert(staffMembers).values({ userId: id, staffRole: data.staffRole, cities: data.cities, invitedBy: actor.userId });
      await writeAudit(tx, actor, {
        action: "staff.invite",
        targetTable: "staff_members",
        targetId: id,
        payload: { after: { staffRole: data.staffRole, cities: data.cities }, newAccount, previousRole: found?.role ?? null },
      });
      return { userId: id, newAccount };
    }),
  );
}

type Locked = { staffRole: StaffRole; cities: string[]; isActive: boolean };

/** Their staff row, locked; refuses changes to one's own access. */
async function lockOther(tx: Tx, actor: Actor, id: string): Promise<Locked> {
  if (!isUuid(id)) throw new AppError("NOT_FOUND");
  if (id === actor.userId) throw new AppError("CANT_CHANGE_SELF");
  const [row] = await tx
    .select({ staffRole: staffMembers.staffRole, cities: staffMembers.cities, isActive: staffMembers.isActive })
    .from(staffMembers)
    .where(eq(staffMembers.userId, id))
    .for("update");
  if (!row) throw new AppError("NOT_FOUND");
  return { ...row, cities: Array.isArray(row.cities) ? row.cities : [] };
}

/** Refuses when `id` is the last active super admin (the console would have nobody to manage it). */
async function keepOneSuperAdmin(tx: Tx, id: string, row: Locked) {
  if (row.staffRole !== "super_admin" || !row.isActive) return;
  const [others] = await tx
    .select({ n: count() })
    .from(staffMembers)
    .where(and(eq(staffMembers.staffRole, "super_admin"), eq(staffMembers.isActive, true), ne(staffMembers.userId, id)));
  if ((others?.n ?? 0) === 0) throw new AppError("LAST_SUPER_ADMIN");
}

async function endSessions(tx: Tx, id: string): Promise<number> {
  const [ended] = await tx.delete(session).where(eq(session.userId, id));
  return ended.affectedRows;
}

/** Role and cities; the audit row keeps the old and new values of what changed. */
export async function updateStaff(actor: Actor, id: string, input: unknown): Promise<void> {
  guard(actor);
  const data = parse(staffAccessInput, input);
  await withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const row = await lockOther(tx, actor, id);
      if (data.staffRole !== "super_admin") await keepOneSuperAdmin(tx, id, row);
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      if (row.staffRole !== data.staffRole) {
        before.staffRole = row.staffRole;
        after.staffRole = data.staffRole;
      }
      if (JSON.stringify([...row.cities].sort((a, b) => a.localeCompare(b))) !== JSON.stringify(data.cities)) {
        before.cities = row.cities;
        after.cities = data.cities;
      }
      if (Object.keys(after).length === 0) return;
      await tx.update(staffMembers).set({ staffRole: data.staffRole, cities: data.cities }).where(eq(staffMembers.userId, id));
      await writeAudit(tx, actor, { action: "staff.update", targetTable: "staff_members", targetId: id, payload: { before, after } });
    }),
  );
}

/** Off: signed out everywhere at once, and "No access" at the next sign-in. On: back as before. */
export async function setStaffActive(actor: Actor, id: string, active: boolean, reason?: unknown): Promise<{ endedSessions: number }> {
  guard(actor);
  const why = active ? null : parse(staffDeactivateReason, reason);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const row = await lockOther(tx, actor, id);
      if (row.isActive === active) return { endedSessions: 0 };
      if (!active) await keepOneSuperAdmin(tx, id, row);
      await tx.update(staffMembers).set({ isActive: active }).where(eq(staffMembers.userId, id));
      const endedSessions = active ? 0 : await endSessions(tx, id);
      await writeAudit(tx, actor, {
        action: active ? "staff.reactivate" : "staff.deactivate",
        targetTable: "staff_members",
        targetId: id,
        payload: active ? null : { reason: why, endedSessions },
      });
      return { endedSessions };
    }),
  );
}

/** A lost phone: the authenticator is removed and the next sign-in sets up a new one. */
export async function resetStaffMfa(actor: Actor, id: string, reason: unknown): Promise<{ endedSessions: number }> {
  guard(actor);
  const why = parse(staffDeactivateReason, reason);
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      await lockOther(tx, actor, id);
      await tx.delete(twoFactor).where(eq(twoFactor.userId, id));
      await tx.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, id));
      const endedSessions = await endSessions(tx, id);
      await writeAudit(tx, actor, { action: "staff.mfa_reset", targetTable: "staff_members", targetId: id, payload: { reason: why, endedSessions } });
      return { endedSessions };
    }),
  );
}
