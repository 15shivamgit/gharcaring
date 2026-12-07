import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { profiles, session, user } from "@/lib/db/schema";
import { getAuth } from "@/lib/auth/config";
import {
  getOwnProfile,
  getProfile,
  listProfiles,
  updateOwnProfile,
} from "@/lib/data/profiles";
import { setRole } from "@/lib/services/profiles";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestUser, deleteTestUsers, deleteUserByPhone, randomPhone } from "./helpers";

const db = requireDb();
const created: string[] = [];
let alice: Actor;
let bob: Actor;
let admin: Actor;

async function expectCode(promise: Promise<unknown>, code: AppError["code"]) {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === code);
}

beforeAll(async () => {
  const users = [];
  for (const role of [null, null, "admin"] as const) users.push(await createTestUser(role));
  created.push(...users.map((u) => u.userId));
  [alice, bob, admin] = users.map(({ userId, role, staff }) => ({ userId, role, staff })) as [Actor, Actor, Actor];
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("phone OTP sign-up (Better Auth, test OTP)", () => {
  const phone = randomPhone();
  afterAll(() => deleteUserByPhone(phone));

  it("verifying the test OTP creates user, session and profile", async () => {
    const auth = getAuth();
    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber: phone } });
    const result = await auth.api.verifyPhoneNumber({ body: { phoneNumber: phone, code: "123456" } });

    expect(result?.status).toBe(true);
    const [u] = await db.select().from(user).where(eq(user.phoneNumber, phone));
    expect(u?.phoneNumberVerified).toBe(true);
    expect(u?.email).toMatch(/@phone\.gharcare\.invalid$/);

    const [p] = await db.select().from(profiles).where(eq(profiles.id, u!.id));
    expect(p?.phone).toBe(phone);
    expect(p?.role).toBeNull();
    expect(p?.preferredLocale).toBe("en");

    const sessions = await db.select().from(session).where(eq(session.userId, u!.id));
    expect(sessions.length).toBe(1);
  });

  it("rejects a wrong OTP", async () => {
    const auth = getAuth();
    await auth.api.sendPhoneNumberOTP({ body: { phoneNumber: phone } });
    await expect(
      auth.api.verifyPhoneNumber({ body: { phoneNumber: phone, code: "000000" } }),
    ).rejects.toThrow();
  });

  it("rejects numbers that aren't Indian mobiles", async () => {
    await expect(
      getAuth().api.sendPhoneNumberOTP({ body: { phoneNumber: "+15551234567" } }),
    ).rejects.toThrow();
  });
});

describe("profiles access rules (03-data-model §3a)", () => {
  it("a user can read their own profile", async () => {
    const p = await getOwnProfile(alice);
    expect(p.id).toBe(alice.userId);
  });

  it("a user cannot read another user's profile", async () => {
    await expectCode(getProfile(alice, bob.userId), "FORBIDDEN");
  });

  it("staff can read any profile and list profiles", async () => {
    expect((await getProfile(admin, bob.userId)).id).toBe(bob.userId);
    const list = await listProfiles(admin, { limit: 200 });
    expect(list.some((p) => p.id === alice.userId)).toBe(true);
  });

  it("non-staff cannot list profiles", async () => {
    await expectCode(listProfiles(alice), "FORBIDDEN");
  });

  it("updates own name, locale and consent", async () => {
    const p = await updateOwnProfile(alice, {
      fullName: "  Ravi Kumar ",
      preferredLocale: "hi",
      consentVersion: "2026-12",
    });
    expect(p.fullName).toBe("Ravi Kumar");
    expect(p.preferredLocale).toBe("hi");
    expect(p.consentVersion).toBe("2026-12");
    expect(p.consentAt).toBeInstanceOf(Date);
    expect(p.localeChosenAt).toBeNull(); // onboarding in a language isn't choosing one (P3-T12)
  });

  it("an explicit language choice stamps locale_chosen_at (FR-M-17, P3-T12)", async () => {
    const p = await updateOwnProfile(alice, { preferredLocale: "en", localeChosen: true });
    expect(p.preferredLocale).toBe("en");
    expect(p.localeChosenAt).toBeInstanceOf(Date);
    await expectCode(updateOwnProfile(alice, { localeChosen: false }), "VALIDATION");
    await expectCode(updateOwnProfile(alice, { localeChosenAt: null }), "VALIDATION"); // not settable directly
  });

  it("cannot change role or phone through a profile update", async () => {
    await expectCode(updateOwnProfile(alice, { role: "admin" }), "VALIDATION");
    await expectCode(updateOwnProfile(alice, { phone: "+919999999999" }), "VALIDATION");
    expect((await getOwnProfile(alice)).role).toBeNull();
  });
});

describe("setRole service", () => {
  it("sets the role once", async () => {
    const p = await setRole(bob, "customer");
    expect(p.role).toBe("customer");
    expect((await getOwnProfile(bob)).role).toBe("customer");
  });

  it("fails the second time", async () => {
    await expectCode(setRole(bob, "mechanic"), "ROLE_ALREADY_SET");
  });

  it("never allows admin (or unknown roles)", async () => {
    await expectCode(setRole(alice, "admin"), "ROLE_NOT_ALLOWED");
    await expectCode(setRole(alice, "superuser"), "ROLE_NOT_ALLOWED");
    expect((await getOwnProfile(alice)).role).toBeNull();
  });

  it("two parallel calls: exactly one wins", async () => {
    const results = await Promise.allSettled([setRole(alice, "customer"), setRole(alice, "mechanic")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});
