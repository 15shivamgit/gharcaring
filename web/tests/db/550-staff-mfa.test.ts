import { createHmac } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { symmetricEncrypt } from "better-auth/crypto";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, session, twoFactor, user } from "@/lib/db/schema";
import { getAuth } from "@/lib/auth/config";
import { mfaState } from "@/lib/auth/mfa-rules";
import { completeMfaEnrolment } from "@/lib/services/staff-mfa";
import { resetStaffMfaByPhone } from "@/db/seed/mfa-reset";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P8-T04 (guides/05 §4.1): staff two-step sign-in on top of the phone OTP — enrolment through the
// two-factor plugin, the challenge GharCare starts after /phone-number/verify, only code / backup
// code sessions marked as passed, attempt limits, and the reset script.

const db = requireDb();
const users: string[] = [];
const OTP = process.env.AUTH_TEST_OTP ?? "123456";

function base32Bytes(key: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of key.replace(/=/g, "").toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

/** RFC 6238, SHA-1, 6 digits, 30 s — what an authenticator app shows. */
function totp(key: Buffer, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  const offset = mac[mac.length - 1]! & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const wrong = (right: string) => (right === "000000" ? "111111" : "000000");

/** The cookies a response set, as a Cookie header (merged over `base`). */
function cookiesFrom(headers: Headers, base = ""): string {
  const jar = new Map(base ? base.split("; ").map((c) => c.split("=", 2) as [string, string]) : []);
  for (const line of headers.getSetCookie()) {
    const [pair = ""] = line.split(";");
    const at = pair.indexOf("=");
    const name = pair.slice(0, at);
    const value = pair.slice(at + 1);
    if (/max-age=0/i.test(line) || value === "") jar.delete(name);
    else jar.set(name, value);
  }
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function signInWithOtp(phone: string) {
  const auth = getAuth();
  await auth.api.sendPhoneNumberOTP({ body: { phoneNumber: phone } });
  const { headers, response } = await auth.api.verifyPhoneNumber({ body: { phoneNumber: phone, code: OTP }, returnHeaders: true });
  return { cookie: cookiesFrom(headers), response: response as Record<string, unknown> };
}

const sessionsOf = (userId: string) => db.select().from(session).where(eq(session.userId, userId));
const apiCode = async (promise: Promise<unknown>) =>
  promise.then(
    () => "ok",
    (e: unknown) => (e as { body?: { code?: string } }).body?.code ?? String(e),
  );

let staff: Awaited<ReturnType<typeof createTestStaff>>;
let key: Buffer;
let backupCodes: string[];

beforeAll(async () => {
  staff = await createTestStaff("ops_manager");
  users.push(staff.userId);
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("enrolment", () => {
  it("a new staff session hasn't passed the step and must set it up", async () => {
    const { cookie, response } = await signInWithOtp(staff.phone);
    expect(response.twoFactorRedirect).toBeUndefined();
    const current = await getAuth().api.getSession({ headers: new Headers({ cookie }) });
    expect(current?.session.mfaVerifiedAt ?? null).toBeNull();
    expect(mfaState("admin", Boolean(current?.user.twoFactorEnabled), current?.session.mfaVerifiedAt ?? null)).toBe("enrol");

    // Start: a key in an otpauth:// link and 10 backup codes, stored encrypted.
    const headers = new Headers({ cookie });
    const started = await getAuth().api.enableTwoFactor({ headers, body: { method: "totp" } });
    if (started.method !== "totp") throw new Error("expected totp");
    const uri = new URL(started.totpURI);
    expect(uri.protocol).toBe("otpauth:");
    expect(decodeURIComponent(uri.pathname)).toContain("GharCare Admin");
    key = base32Bytes(uri.searchParams.get("secret")!);
    backupCodes = started.backupCodes;
    expect(backupCodes).toHaveLength(10);
    const [stored] = await db.select().from(twoFactor).where(eq(twoFactor.userId, staff.userId));
    expect(stored?.verified).toBe(false);
    expect(stored?.backupCodes).not.toContain(backupCodes[0]!);

    // A wrong first code changes nothing.
    expect(await apiCode(getAuth().api.verifyTOTP({ headers, body: { code: wrong(totp(key)) } }))).toBe("INVALID_CODE");

    // The right code turns it on and swaps this session for one that passed the step.
    const confirmed = await getAuth().api.verifyTOTP({ headers, body: { code: totp(key) }, returnHeaders: true });
    const passedCookie = cookiesFrom(confirmed.headers, cookie);
    const passed = await getAuth().api.getSession({ headers: new Headers({ cookie: passedCookie }) });
    expect(passed?.user.twoFactorEnabled).toBe(true);
    expect(passed?.session.mfaVerifiedAt).toBeInstanceOf(Date);
    expect(mfaState("admin", true, passed!.session.mfaVerifiedAt!)).toBe("passed");
  });

  it("completing the enrolment ends their other sessions and is audited", async () => {
    // Another sign-in started before the step was on (e.g. a second device): no step passed.
    await db.insert(session).values({
      id: uuidv7(),
      token: `t-${uuidv7()}`,
      userId: staff.userId,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    const before = await sessionsOf(staff.userId);
    expect(before.some((s) => s.mfaVerifiedAt === null)).toBe(true);
    const { endedSessions } = await completeMfaEnrolment(staff.userId);
    expect(endedSessions).toBeGreaterThanOrEqual(1);
    const after = await sessionsOf(staff.userId);
    expect(after.length).toBeGreaterThanOrEqual(1);
    expect(after.every((s) => s.mfaVerifiedAt !== null)).toBe(true);
    const audit = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.adminId, staff.userId), eq(adminAuditLog.action, "staff.mfa_enrolled")));
    expect(audit).toHaveLength(1);
  });
});

describe("signing in with the step on", () => {
  it("the phone OTP gives a challenge, not a session; the app code gives a passed session", async () => {
    const before = (await sessionsOf(staff.userId)).length;
    const { cookie, response } = await signInWithOtp(staff.phone);
    expect(response).toEqual({ twoFactorRedirect: true });
    expect(cookie).toMatch(/two_factor=/);
    expect(cookie).not.toMatch(/session_token=/);
    expect(await sessionsOf(staff.userId)).toHaveLength(before);

    const done = await getAuth().api.verifyTOTP({ headers: new Headers({ cookie }), body: { code: totp(key) }, returnHeaders: true });
    const signedIn = await getAuth().api.getSession({ headers: new Headers({ cookie: cookiesFrom(done.headers, cookie) }) });
    expect(signedIn?.user.id).toBe(staff.userId);
    expect(signedIn?.session.mfaVerifiedAt).toBeInstanceOf(Date);
  });

  it("a backup code works once", async () => {
    const first = await signInWithOtp(staff.phone);
    const done = await getAuth().api.verifyBackupCode({ headers: new Headers({ cookie: first.cookie }), body: { code: backupCodes[0]! }, returnHeaders: true });
    const signedIn = await getAuth().api.getSession({ headers: new Headers({ cookie: cookiesFrom(done.headers, first.cookie) }) });
    expect(signedIn?.session.mfaVerifiedAt).toBeInstanceOf(Date);

    const again = await signInWithOtp(staff.phone);
    expect(await apiCode(getAuth().api.verifyBackupCode({ headers: new Headers({ cookie: again.cookie }), body: { code: backupCodes[0]! } }))).toBe("INVALID_BACKUP_CODE");
  });

  it("five wrong codes end the challenge", async () => {
    const { cookie } = await signInWithOtp(staff.phone);
    const headers = new Headers({ cookie });
    for (let i = 0; i < 5; i++) expect(await apiCode(getAuth().api.verifyTOTP({ headers, body: { code: wrong(totp(key)) } }))).toBe("INVALID_CODE");
    expect(await apiCode(getAuth().api.verifyTOTP({ headers, body: { code: totp(key) } }))).toBe("TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE");
    // The lockout counter starts again after a good sign-in.
    const fresh = await signInWithOtp(staff.phone);
    expect(await apiCode(getAuth().api.verifyTOTP({ headers: new Headers({ cookie: fresh.cookie }), body: { code: totp(key) } }))).toBe("ok");
  });

  it("customers sign in as before", async () => {
    const customer = await createTestUser("customer");
    users.push(customer.userId);
    const { cookie, response } = await signInWithOtp(customer.phone);
    expect(response.twoFactorRedirect).toBeUndefined();
    const current = await getAuth().api.getSession({ headers: new Headers({ cookie }) });
    expect(current?.user.id).toBe(customer.userId);
    expect(mfaState("customer", false, current?.session.mfaVerifiedAt ?? null)).toBe("passed");
  });

  it("the e2e helper's key (encrypted with BETTER_AUTH_SECRET) is read by the plugin", async () => {
    const other = await createTestStaff("finance");
    users.push(other.userId);
    const raw = "e2e-only-staff-totp-key-0123456";
    const secret = process.env.BETTER_AUTH_SECRET!;
    await db.insert(twoFactor).values({
      id: uuidv7(),
      userId: other.userId,
      secret: await symmetricEncrypt({ key: secret, data: raw }),
      backupCodes: await symmetricEncrypt({ key: secret, data: JSON.stringify(["e2eb0-k0x0z"]) }),
    });
    await db.update(user).set({ twoFactorEnabled: true }).where(eq(user.id, other.userId));
    const { cookie } = await signInWithOtp(other.phone);
    expect(await apiCode(getAuth().api.verifyTOTP({ headers: new Headers({ cookie }), body: { code: totp(Buffer.from(raw, "utf8")) } }))).toBe("ok");
  });
});

describe("pnpm staff:mfa-reset", () => {
  it("removes the step, signs them out everywhere and is audited; a second run changes nothing", async () => {
    const tenDigits = staff.phone.slice(3);
    expect(await resetStaffMfaByPhone(db, tenDigits)).toBe("reset");
    const [u] = await db.select({ on: user.twoFactorEnabled }).from(user).where(eq(user.id, staff.userId));
    expect(u?.on).toBe(false);
    expect(await db.select().from(twoFactor).where(eq(twoFactor.userId, staff.userId))).toHaveLength(0);
    expect(await sessionsOf(staff.userId)).toHaveLength(0);
    const audit = await db.select().from(adminAuditLog).where(and(eq(adminAuditLog.targetId, staff.userId), eq(adminAuditLog.action, "staff.mfa_reset")));
    expect(audit).toHaveLength(1);
    expect(audit[0]?.payload).toEqual({ via: "script" });
    expect(await resetStaffMfaByPhone(db, tenDigits)).toBe("not_enrolled");

    // Next sign-in: a plain session again, and setup is asked for.
    const { response } = await signInWithOtp(staff.phone);
    expect(response.twoFactorRedirect).toBeUndefined();
  });

  it("refuses unknown numbers and non-staff accounts", async () => {
    await expect(resetStaffMfaByPhone(db, "6000000000")).rejects.toThrow(/No account with \+916000000000/);
    const customer = await createTestUser("customer");
    users.push(customer.userId);
    await expect(resetStaffMfaByPhone(db, customer.phone)).rejects.toThrow(/is not a staff account/);
  });
});
