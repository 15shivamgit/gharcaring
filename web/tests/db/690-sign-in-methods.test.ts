import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { account, profiles, session, user, verification } from "@/lib/db/schema";
import { getAuth } from "@/lib/auth/config";
import { attachSignInIdentity, IDENTITY_ONLY_TTL_MS, purgeIdentityOnlyUsers } from "@/lib/services/sign-in-identities";
import { createTestStaff, createTestUser, deleteTestUsers, deleteUserByPhone, randomPhone } from "./helpers";

// P8-T16 (ADR-038, guides/05 §4): e-mail codes and Google identities reach no data until a mobile
// number is verified; the identity then joins that number's account (never a staff account); staff
// sessions only come from the phone OTP / two-factor; bad addresses are refused before the database.

const db = requireDb();
const OTP = process.env.AUTH_TEST_OTP ?? "123456";
const users: string[] = [];
const phones: string[] = [];
const emails: string[] = [];

const email = () => {
  const value = `e2e-${uuidv7().slice(-12)}@example.test`;
  emails.push(value);
  return value;
};

/** The cookies a response set, as a Cookie header (merged over `base`). */
function cookiesFrom(headers: Headers, base = ""): string {
  const jar = new Map(base ? base.split("; ").map((c) => c.split("=", 2) as [string, string]) : []);
  for (const line of headers.getSetCookie()) {
    const [pair = ""] = line.split(";");
    const at = pair.indexOf("=");
    const value = pair.slice(at + 1);
    if (/max-age=0/i.test(line) || value === "") jar.delete(pair.slice(0, at));
    else jar.set(pair.slice(0, at), value);
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

const apiCode = async (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (e: unknown) => (e as { body?: { code?: string } }).body?.code ?? String(e),
  );

async function signInWithEmail(address: string) {
  const auth = getAuth();
  await auth.api.sendVerificationOTP({ body: { email: address, type: "sign-in" } });
  const { headers, response } = await auth.api.signInEmailOTP({ body: { email: address, otp: OTP }, returnHeaders: true });
  const id = (response as { user: { id: string } }).user.id;
  users.push(id);
  return { cookie: cookiesFrom(headers), userId: id };
}

async function verifyPhone(phone: string, cookie = "") {
  const auth = getAuth();
  phones.push(phone);
  await auth.api.sendPhoneNumberOTP({ body: { phoneNumber: phone }, headers: new Headers({ cookie }) });
  const { headers, response } = await auth.api.verifyPhoneNumber({
    body: { phoneNumber: phone, code: OTP },
    headers: new Headers({ cookie }),
    returnHeaders: true,
  });
  return { cookie: cookiesFrom(headers, cookie), response: response as { user?: { id: string }; twoFactorRedirect?: boolean } };
}

const userRow = async (id: string) => (await db.select().from(user).where(eq(user.id, id)).limit(1))[0];

afterAll(async () => {
  for (const phone of phones) await deleteUserByPhone(phone);
  const left = await db.select({ id: user.id }).from(user).where(inArray(user.email, emails.length ? emails : ["-"]));
  await deleteTestUsers([...users, ...left.map((u) => u.id)]);
  await closeDb();
});

describe("e-mail code sign-in", () => {
  it("makes an identity-only user that GharCare doesn't treat as signed in", async () => {
    const address = email();
    const { cookie, userId } = await signInWithEmail(address);
    const current = await getAuth().api.getSession({ headers: new Headers({ cookie }) });
    expect(current?.user.id).toBe(userId);
    expect((current?.user as { phoneNumber?: string | null }).phoneNumber ?? null).toBeNull();
    expect(current?.user.emailVerified).toBe(true);
    // No profile: lib/auth/session.ts getSession() answers null for it.
    expect(await db.select().from(profiles).where(eq(profiles.id, userId))).toHaveLength(0);
    // The code is stored hashed, not as the six digits.
    await getAuth().api.sendVerificationOTP({ body: { email: address, type: "sign-in" } });
    const [stored] = await db.select().from(verification).where(eq(verification.identifier, `sign-in-otp-${address}`));
    expect(stored?.value.startsWith(`${OTP}:`)).toBe(false);
  });

  it("refuses placeholder, non-ASCII, too long or extra-field requests before the database", async () => {
    const auth = getAuth();
    const send = (body: Record<string, unknown>) => apiCode(auth.api.sendVerificationOTP({ body: body as { email: string; type: "sign-in" } }));
    expect(await send({ email: "919876543210@phone.gharcare.invalid", type: "sign-in" })).toBe("INVALID_EMAIL");
    expect(await send({ email: "rāhul@example.test", type: "sign-in" })).toBe("INVALID_EMAIL");
    expect(await send({ email: `${"a".repeat(60)}@${"b".repeat(150)}.test`, type: "sign-in" })).toBe("INVALID_EMAIL");
    expect(await send({ email: email(), type: "email-verification" })).toBe("INVALID_EMAIL");
    expect(await send({ email: email(), type: "sign-in", name: "x" })).toBe("INVALID_EMAIL");
    const signIn = (body: Record<string, unknown>) => apiCode(auth.api.signInEmailOTP({ body: body as { email: string; otp: string } }));
    expect(await signIn({ email: email(), otp: OTP, image: "https://evil.test/x.png" })).toBe("INVALID_EMAIL");
    // A wrong code is just wrong.
    const address = email();
    await auth.api.sendVerificationOTP({ body: { email: address, type: "sign-in" } });
    expect(await signIn({ email: address, otp: OTP === "000000" ? "111111" : "000000" })).toBe("INVALID_OTP");
  });
});

describe("adding a number attaches the identity", () => {
  it("a new number: the account of that number gets the e-mail; the identity-only user is gone", async () => {
    const address = email();
    const identity = await signInWithEmail(address);
    const phone = randomPhone();
    const { cookie, response } = await verifyPhone(phone, identity.cookie);
    const accountId = response.user!.id;
    users.push(accountId);
    expect(accountId).not.toBe(identity.userId);
    expect(await userRow(identity.userId)).toBeUndefined();
    const owner = await userRow(accountId);
    expect(owner).toMatchObject({ phoneNumber: phone, email: address, emailVerified: true });
    // Signed in as the number's account now.
    const current = await getAuth().api.getSession({ headers: new Headers({ cookie }) });
    expect(current?.user.id).toBe(accountId);

    // Next time the e-mail code opens the same account directly.
    const again = await signInWithEmail(address);
    expect(again.userId).toBe(accountId);
  });

  it("an existing number: signs in to that account and attaches; Google links move too", async () => {
    const existing = await createTestUser("customer");
    users.push(existing.userId);
    const address = email();
    const identity = await signInWithEmail(address);
    await db.insert(account).values({ id: uuidv7(), accountId: `g-${uuidv7()}`, providerId: "google", userId: identity.userId });
    const { response } = await verifyPhone(existing.phone, identity.cookie);
    expect(response.user!.id).toBe(existing.userId);
    expect(await userRow(identity.userId)).toBeUndefined();
    expect((await userRow(existing.userId))?.email).toBe(address);
    const links = await db.select().from(account).where(eq(account.userId, existing.userId));
    expect(links.map((l) => l.providerId)).toContain("google");
  });

  it("a staff number: the identity is dropped, never attached; staff can't sign in by e-mail", async () => {
    const staff = await createTestStaff("ops_manager");
    users.push(staff.userId);
    const address = email();
    const identity = await signInWithEmail(address);
    await verifyPhone(staff.phone, identity.cookie);
    expect(await userRow(identity.userId)).toBeUndefined();
    const row = await userRow(staff.userId);
    expect(row?.email).not.toBe(address);

    // Even with a real address on the staff account, an e-mail code never makes a session.
    const staffEmail = email();
    await db.update(user).set({ email: staffEmail, emailVerified: true }).where(eq(user.id, staff.userId));
    const before = (await db.select().from(session).where(eq(session.userId, staff.userId))).length;
    await getAuth().api.sendVerificationOTP({ body: { email: staffEmail, type: "sign-in" } });
    expect(await apiCode(getAuth().api.signInEmailOTP({ body: { email: staffEmail, otp: OTP } }))).not.toBe("ok");
    expect(await db.select().from(session).where(eq(session.userId, staff.userId))).toHaveLength(before);
  });

  it("only identity-only users move: a phone account is never merged into another", async () => {
    const a = await createTestUser("customer");
    const b = await createTestUser("customer");
    users.push(a.userId, b.userId);
    expect(await attachSignInIdentity(a.userId, b.userId)).toBe("skipped");
    expect(await attachSignInIdentity(a.userId, a.userId)).toBe("skipped");
    expect(await userRow(a.userId)).toBeDefined();
  });

  it("an account that already has a real e-mail or a Google link keeps its own", async () => {
    const owner = await createTestUser("customer");
    users.push(owner.userId);
    const own = email();
    await db.update(user).set({ email: own, emailVerified: true }).where(eq(user.id, owner.userId));
    await db.insert(account).values({ id: uuidv7(), accountId: `g-own-${uuidv7()}`, providerId: "google", userId: owner.userId });
    const identity = await signInWithEmail(email());
    await db.insert(account).values({ id: uuidv7(), accountId: `g-new-${uuidv7()}`, providerId: "google", userId: identity.userId });
    expect(await attachSignInIdentity(identity.userId, owner.userId)).toBe("attached");
    expect((await userRow(owner.userId))?.email).toBe(own);
    const links = await db.select().from(account).where(eq(account.userId, owner.userId));
    expect(links.filter((l) => l.providerId === "google").map((l) => l.accountId.slice(0, 5))).toEqual(["g-own"]);
  });
});

describe("purge", () => {
  it("deletes identity-only users older than 7 days, nobody else", async () => {
    const old = new Date(Date.now() - IDENTITY_ONLY_TTL_MS - 60_000);
    const stale = uuidv7();
    const fresh = uuidv7();
    await db.insert(user).values([
      { id: stale, name: "", email: email(), emailVerified: true, createdAt: old },
      { id: fresh, name: "", email: email(), emailVerified: true },
    ]);
    users.push(stale, fresh);
    const phoneUser = await createTestUser("customer");
    users.push(phoneUser.userId);
    await db.update(user).set({ createdAt: old }).where(eq(user.id, phoneUser.userId));
    expect(await purgeIdentityOnlyUsers()).toBeGreaterThanOrEqual(1);
    expect(await userRow(stale)).toBeUndefined();
    expect(await userRow(fresh)).toBeDefined();
    expect(await userRow(phoneUser.userId)).toBeDefined();
  });
});
