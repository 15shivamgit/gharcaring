import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, like } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingOtps, bookings, mechanics, profiles, rateLimit } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { maskPhone } from "@/lib/auth/phone";
import { assertOtpSendAllowed, OTP_SEND_LIMITS } from "@/lib/auth/otp-limit";
import { createAddress } from "@/lib/data/addresses";
import { findCallerByPhone } from "@/lib/data/admin-customers";
import { listAssignableMechanics } from "@/lib/data/bookings";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getApplicationForAdmin, listMechanicDocuments } from "@/lib/data/mechanics";
import { startAssistedOnboarding } from "@/lib/services/assisted-onboarding";
import { AppError, type ErrorCode } from "@/lib/errors";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers, randomPhone } from "./helpers";

// P8-T05 (guides/05 §2, §4): fixes from the security review — the phone lookup stays inside the
// agent's cities, masked roles get masked technician numbers, assisted onboarding can't reach
// another city's applicant, and sign-in codes are limited per phone number.

const db = requireDb();
const users: string[] = [];
let seq = 50_000 + Math.floor(Math.random() * 9_000);
let acId: string;
let owner: Actor;
let opsPatna: Actor;
let fieldPatna: Actor;
let fieldBegusarai: Actor;
let customer: Actor & { phone: string };

async function rejects(work: Promise<unknown>, code: ErrorCode) {
  const error = await work.catch((e: unknown) => e);
  expect(error, `expected ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

async function bookingIn(customerId: string, city: string) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `GC9956-${String(++seq).padStart(5, "0")}`,
    customerId,
    categoryId: acId,
    status: "pending",
    addressSnapshot: { label: "Home", line1: "Ward 3", area: "Main Road", landmark: null, city, pincode: city === "Patna" ? "800001" : "851101" },
    scheduledDate: "2033-04-01",
    timeSlot: "09_12",
    issueTags: [],
    inspectionFeePaise: 9900,
    totalDuePaise: 9900,
    createdBy: customerId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "1357" });
  return id;
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  owner = await createTestUser("admin");
  opsPatna = await createTestStaff("ops_agent", ["Patna"]);
  fieldPatna = await createTestStaff("field_agent", ["Patna"]);
  fieldBegusarai = await createTestStaff("field_agent", ["Begusarai"]);
  customer = await createTestUser("customer");
  users.push(...[owner, opsPatna, fieldPatna, fieldBegusarai, customer].map((u) => u.userId));
  await createAddress(customer, { label: "Home", line1: "Boring Road", area: "Boring Road", city: "Patna", pincode: "800001", lat: 25.61, lng: 85.13 });
  await createAddress(customer, { label: "Village", line1: "Ward 9", area: "Barauni", city: "Begusarai", pincode: "851112", lat: 25.4, lng: 86.0 });
  await bookingIn(customer.userId, "Patna");
  await bookingIn(customer.userId, "Begusarai");
  await bookingIn(customer.userId, "Begusarai");
});

afterAll(async () => {
  await deleteTestUsers(users);
  await closeDb();
});

describe("phone lookup for an assisted booking", () => {
  it("shows only addresses and bookings in the agent's cities; the owner sees all", async () => {
    const patna = await findCallerByPhone(opsPatna, customer.phone);
    expect(patna).toMatchObject({ found: true, bookable: true, bookingCount: 1 });
    if (!patna.found) throw new Error("not found");
    expect(patna.addresses.map((a) => a.city)).toEqual(["Patna"]);
    expect(patna.recent).toHaveLength(1);

    const all = await findCallerByPhone(owner, customer.phone);
    if (!all.found) throw new Error("not found");
    expect(all.bookingCount).toBe(3);
    expect(all.addresses.map((a) => a.city).sort()).toEqual(["Begusarai", "Patna"]);
  });

  it("never lists a technician's or staff member's saved addresses", async () => {
    const tech = await createTestMechanic("approved");
    users.push(tech.userId);
    await createAddress(tech, { label: "Home", line1: "Ward 2", area: "Station Road", city: "Patna", pincode: "800001", lat: 25.6, lng: 85.1 });
    const found = await findCallerByPhone(owner, tech.phone);
    expect(found).toMatchObject({ found: true, bookable: false, addresses: [], bookingCount: 0, recent: [] });
  });
});

describe("technicians to assign", () => {
  it("a masked role gets masked numbers; the owner full ones", async () => {
    const tech = await createTestMechanic("approved", [acId]);
    users.push(tech.userId);
    await db.update(mechanics).set({ baseCity: "Patna" }).where(eq(mechanics.id, tech.userId));
    const bookingId = await bookingIn(customer.userId, "Patna");

    const masked = (await listAssignableMechanics(opsPatna, bookingId)).find((m) => m.id === tech.userId);
    expect(masked?.phone).toBe(maskPhone(tech.phone));
    expect(masked?.phone).not.toContain(tech.phone.slice(-7));
    const full = (await listAssignableMechanics(owner, bookingId)).find((m) => m.id === tech.userId);
    expect(full?.phone).toBe(tech.phone);
  });
});

describe("assisted onboarding across cities", () => {
  it("another city's applicant answers NOT_FOUND and is left untouched; their city's agent can help", async () => {
    const applicant = await createTestMechanic("draft");
    users.push(applicant.userId);
    await db.update(mechanics).set({ baseCity: "Begusarai" }).where(eq(mechanics.id, applicant.userId));
    const input = { phone: applicant.phone.slice(3), fullName: "Raju Sharma", verbalConsent: true };

    await rejects(startAssistedOnboarding(fieldPatna, input), "NOT_FOUND");
    const [after] = await db.select({ onboardedBy: mechanics.onboardedBy }).from(mechanics).where(eq(mechanics.id, applicant.userId));
    expect(after!.onboardedBy).toBeNull();
    const [profile] = await db.select({ fullName: profiles.fullName }).from(profiles).where(eq(profiles.id, applicant.userId));
    expect(profile!.fullName).toBeNull();
    await rejects(getApplicationForAdmin(fieldPatna, applicant.userId), "NOT_FOUND");
    await rejects(listMechanicDocuments(fieldPatna, applicant.userId), "NOT_FOUND");

    await expect(startAssistedOnboarding(fieldBegusarai, input)).resolves.toMatchObject({ mechanicId: applicant.userId, editable: true });
    const [mine] = await db.select({ onboardedBy: mechanics.onboardedBy }).from(mechanics).where(eq(mechanics.id, applicant.userId));
    expect(mine!.onboardedBy).toBe(fieldBegusarai.userId);
  });
});

describe("sign-in codes per phone number", () => {
  it(`allows ${OTP_SEND_LIMITS.perHour} an hour and ${OTP_SEND_LIMITS.perDay} a day, then answers 429`, async () => {
    const phone = randomPhone();
    const t0 = Date.UTC(2033, 0, 10, 6);
    const HOUR = 60 * 60 * 1000;
    try {
      for (let i = 0; i < OTP_SEND_LIMITS.perHour; i++) await assertOtpSendAllowed(phone, t0 + i);
      await expect(assertOtpSendAllowed(phone, t0 + 10)).rejects.toMatchObject({ statusCode: 429 });
      // Another number isn't affected.
      await expect(assertOtpSendAllowed(randomPhone(), t0)).resolves.toBeUndefined();
      // The next hour: 5 more fit the day's 10 (the refused try counted too, so 4), then the day is full.
      for (let i = 0; i < OTP_SEND_LIMITS.perDay - OTP_SEND_LIMITS.perHour - 1; i++) await assertOtpSendAllowed(phone, t0 + HOUR + i);
      await expect(assertOtpSendAllowed(phone, t0 + HOUR + 10)).rejects.toMatchObject({ statusCode: 429 });
      // A day later it works again.
      await expect(assertOtpSendAllowed(phone, t0 + 25 * HOUR)).resolves.toBeUndefined();
    } finally {
      await db.delete(rateLimit).where(like(rateLimit.key, `otp:phone:%${phone}`));
    }
  });
});
