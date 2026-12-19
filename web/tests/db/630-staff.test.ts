import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray, ne } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, mechanics, profiles, session, staffMembers, twoFactor, user } from "@/lib/db/schema";
import { getStaffMember, listStaff } from "@/lib/data/admin-staff";
import { loadStaffAccess } from "@/lib/data/staff";
import { inviteStaff, resetStaffMfa, setStaffActive, updateStaff } from "@/lib/services/staff";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestStaff, createTestUser, deleteTestUsers, randomPhone } from "./helpers";

// AC-T17 (09 §6.8): Staff & roles — invite by phone, role and cities, deactivate / reactivate,
// reset two-step sign-in, and the guards (own access, the last super admin).

const db = requireDb();
const created: string[] = [];
let owner: Actor;
let manager: Actor & { phone: string };

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function audits(targetId: string) {
  return db.select({ action: adminAuditLog.action, payload: adminAuditLog.payload, adminId: adminAuditLog.adminId }).from(adminAuditLog).where(eq(adminAuditLog.targetId, targetId)).orderBy(adminAuditLog.id);
}

async function signIn(userId: string) {
  await db.insert(session).values({ id: uuidv7(), token: uuidv7(), userId, expiresAt: new Date(Date.now() + 86_400_000) });
}

const ten = (e164: string) => e164.slice(3);

beforeAll(async () => {
  owner = await createTestStaff("super_admin");
  manager = await createTestStaff("ops_manager");
  created.push(owner.userId, manager.userId);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("inviting staff", () => {
  it("a new number: account, admin profile and staff row, invited by this admin; listed without two-step sign-in", async () => {
    const phone = randomPhone();
    const { userId, newAccount } = await inviteStaff(owner, { phone: ten(phone), fullName: " Desk Agent ", staffRole: "ops_agent", cities: ["Patna", "Begusarai"] });
    created.push(userId);
    expect(newAccount).toBe(true);
    const [account] = await db.select({ phone: user.phoneNumber, verified: user.phoneNumberVerified }).from(user).where(eq(user.id, userId));
    expect(account).toEqual({ phone, verified: true });
    const [profile] = await db.select({ role: profiles.role, fullName: profiles.fullName, consentAt: profiles.consentAt }).from(profiles).where(eq(profiles.id, userId));
    expect(profile).toEqual({ role: "admin", fullName: "Desk Agent", consentAt: null });
    expect(await loadStaffAccess(userId)).toMatchObject({ role: "ops_agent", cities: ["Begusarai", "Patna"] });
    expect(await audits(userId)).toEqual([
      { action: "staff.invite", adminId: owner.userId, payload: { after: { staffRole: "ops_agent", cities: ["Begusarai", "Patna"] }, newAccount: true, previousRole: null } },
    ]);

    const row = await getStaffMember(owner, userId);
    expect(row).toMatchObject({ name: "Desk Agent", phone, staffRole: "ops_agent", isActive: true, mfaEnabled: false, lastActiveAt: null });
    await signIn(userId);
    expect((await getStaffMember(owner, userId)).lastActiveAt).toBeInstanceOf(Date);
    const list = await listStaff(owner);
    expect(list.find((r) => r.userId === userId)).toMatchObject({ staffRole: "ops_agent" });
    expect(list.findIndex((r) => !r.isActive)).not.toBe(0); // active ones first
  });

  it("a customer's number becomes a staff account (their name kept); a profile-less sign-up too", async () => {
    const customer = await createTestUser("customer");
    created.push(customer.userId);
    await db.update(profiles).set({ fullName: "Ravi Kumar" }).where(eq(profiles.id, customer.userId));
    const out = await inviteStaff(owner, { phone: customer.phone, fullName: "Someone Else", staffRole: "finance", cities: [] });
    expect(out).toEqual({ userId: customer.userId, newAccount: false });
    const [p] = await db.select({ role: profiles.role, fullName: profiles.fullName }).from(profiles).where(eq(profiles.id, customer.userId));
    expect(p).toEqual({ role: "admin", fullName: "Ravi Kumar" });
    expect((await audits(customer.userId)).at(-1)?.payload).toMatchObject({ newAccount: false, previousRole: "customer" });

    const bare = await createTestUser(null);
    created.push(bare.userId);
    await db.delete(profiles).where(eq(profiles.id, bare.userId));
    await inviteStaff(owner, { phone: bare.phone, fullName: "New Desk", staffRole: "ops_agent", cities: [] });
    const [q] = await db.select({ role: profiles.role, fullName: profiles.fullName }).from(profiles).where(eq(profiles.id, bare.userId));
    expect(q).toEqual({ role: "admin", fullName: "New Desk" });
  });

  it("refuses a technician, a deleted account, someone already on staff, bad input and non-owners", async () => {
    const tech = await createTestUser("mechanic");
    const gone = await createTestUser("customer");
    const orphan = await createTestUser("admin");
    created.push(tech.userId, gone.userId, orphan.userId);
    await db.insert(mechanics).values({ id: tech.userId, status: "approved", languages: ["hi"] });
    await db.update(profiles).set({ deletedAt: new Date() }).where(eq(profiles.id, gone.userId));
    const input = (phone: string) => ({ phone, fullName: "Test Staff", staffRole: "ops_agent", cities: [] });
    await rejects(inviteStaff(owner, input(tech.phone)), "STAFF_NUMBER_IN_USE");
    await rejects(inviteStaff(owner, input(gone.phone)), "STAFF_NUMBER_IN_USE");
    await rejects(inviteStaff(owner, input(manager.phone)), "ALREADY_STAFF");
    // An admin profile that lost its staff row gets a new one.
    await db.delete(staffMembers).where(eq(staffMembers.userId, orphan.userId));
    await inviteStaff(owner, { ...input(orphan.phone), staffRole: "content_editor" });
    expect(await loadStaffAccess(orphan.userId)).toMatchObject({ role: "content_editor" });

    await rejects(inviteStaff(owner, { ...input(randomPhone()), cities: ["Delhi"] }), "VALIDATION");
    await rejects(inviteStaff(manager, input(randomPhone())), "FORBIDDEN");
    await rejects(listStaff(manager), "FORBIDDEN");
    await rejects(getStaffMember(manager, owner.userId), "FORBIDDEN");
    await rejects(getStaffMember(owner, "nope"), "NOT_FOUND");
    await rejects(getStaffMember(owner, uuidv7()), "NOT_FOUND");
  });
});

describe("changing someone's access", () => {
  it("role and cities, audited with before / after; nothing changed → no entry", async () => {
    const agent = await createTestStaff("ops_agent", ["Begusarai"]);
    created.push(agent.userId);
    await updateStaff(owner, agent.userId, { staffRole: "ops_manager", cities: ["Begusarai", "Patna"] });
    expect(await loadStaffAccess(agent.userId)).toMatchObject({ role: "ops_manager", cities: ["Begusarai", "Patna"] });
    await updateStaff(owner, agent.userId, { staffRole: "ops_manager", cities: ["Patna", "Begusarai"] });
    await updateStaff(owner, agent.userId, { staffRole: "finance", cities: ["Begusarai", "Patna"] });
    expect((await audits(agent.userId)).map((a) => a.payload)).toEqual([
      { before: { staffRole: "ops_agent", cities: ["Begusarai"] }, after: { staffRole: "ops_manager", cities: ["Begusarai", "Patna"] } },
      { before: { staffRole: "ops_manager" }, after: { staffRole: "finance" } },
    ]);
    await rejects(updateStaff(owner, owner.userId, { staffRole: "finance", cities: [] }), "CANT_CHANGE_SELF");
    await rejects(updateStaff(owner, uuidv7(), { staffRole: "finance", cities: [] }), "NOT_FOUND");
    await rejects(updateStaff(owner, "nope", { staffRole: "finance", cities: [] }), "NOT_FOUND");
    await rejects(updateStaff(owner, agent.userId, { staffRole: "boss", cities: [] }), "VALIDATION");
    await rejects(updateStaff(manager, agent.userId, { staffRole: "finance", cities: [] }), "FORBIDDEN");
  });

  it("deactivate signs them out at once and takes every permission; reactivate gives it back", async () => {
    const agent = await createTestStaff("ops_agent");
    created.push(agent.userId);
    await signIn(agent.userId);
    await signIn(agent.userId);
    await rejects(setStaffActive(owner, agent.userId, false, " "), "VALIDATION");
    expect(await setStaffActive(owner, agent.userId, false, "Left the company")).toEqual({ endedSessions: 2 });
    expect(await loadStaffAccess(agent.userId)).toBeNull();
    expect(await db.select().from(session).where(eq(session.userId, agent.userId))).toEqual([]);
    expect(await setStaffActive(owner, agent.userId, false, "again")).toEqual({ endedSessions: 0 }); // already off
    expect((await getStaffMember(owner, agent.userId)).isActive).toBe(false);
    await setStaffActive(owner, agent.userId, true);
    expect(await loadStaffAccess(agent.userId)).toMatchObject({ role: "ops_agent" });
    expect((await audits(agent.userId)).map((a) => [a.action, a.payload])).toEqual([
      ["staff.deactivate", { reason: "Left the company", endedSessions: 2 }],
      ["staff.reactivate", null],
    ]);
    await rejects(setStaffActive(owner, owner.userId, false, "me"), "CANT_CHANGE_SELF");
    await rejects(setStaffActive(manager, agent.userId, false, "x"), "FORBIDDEN");
  });

  it("reset two-step sign-in removes the authenticator and signs them out", async () => {
    const agent = await createTestStaff("finance");
    created.push(agent.userId);
    await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, agent.userId));
    await db.insert(twoFactor).values({ id: uuidv7(), secret: "x", backupCodes: "y", userId: agent.userId });
    await signIn(agent.userId);
    expect((await getStaffMember(owner, agent.userId)).mfaEnabled).toBe(true);
    await rejects(resetStaffMfa(owner, agent.userId, ""), "VALIDATION");
    expect(await resetStaffMfa(owner, agent.userId, "Lost phone")).toEqual({ endedSessions: 1 });
    expect(await db.select().from(twoFactor).where(eq(twoFactor.userId, agent.userId))).toEqual([]);
    expect((await getStaffMember(owner, agent.userId)).mfaEnabled).toBe(false);
    expect((await audits(agent.userId)).at(-1)).toMatchObject({ action: "staff.mfa_reset", payload: { reason: "Lost phone", endedSessions: 1 } });
    await rejects(resetStaffMfa(owner, owner.userId, "me"), "CANT_CHANGE_SELF");
  });

  it("the last active super admin can't be demoted or deactivated", async () => {
    const last = await createTestStaff("super_admin");
    created.push(last.userId);
    // Only `last` stays an active super admin for this test (the files run one at a time).
    const others = await db
      .select({ id: staffMembers.userId })
      .from(staffMembers)
      .where(and(eq(staffMembers.staffRole, "super_admin"), eq(staffMembers.isActive, true), ne(staffMembers.userId, last.userId)));
    const ids = others.map((o) => o.id);
    await db.update(staffMembers).set({ isActive: false }).where(inArray(staffMembers.userId, ids));
    try {
      await rejects(updateStaff(owner, last.userId, { staffRole: "ops_manager", cities: [] }), "LAST_SUPER_ADMIN");
      await rejects(setStaffActive(owner, last.userId, false, "x"), "LAST_SUPER_ADMIN");
      await updateStaff(owner, last.userId, { staffRole: "super_admin", cities: ["Patna"] }); // still a super admin: fine
    } finally {
      await db.update(staffMembers).set({ isActive: true }).where(inArray(staffMembers.userId, ids));
    }
    await updateStaff(owner, last.userId, { staffRole: "ops_manager", cities: [] }); // another one exists again
    expect(await loadStaffAccess(last.userId)).toMatchObject({ role: "ops_manager" });
  });
});
