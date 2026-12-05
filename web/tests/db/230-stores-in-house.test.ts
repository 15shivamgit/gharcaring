import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, appSettings, bookingOtps, bookings, mechanicSkills, mechanics, payments, profiles, stores, user } from "@/lib/db/schema";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { createStore, getStoreForAdmin, listActiveStores, listStoresForAdmin, updateStore } from "@/lib/data/stores";
import { getOwnMechanicStatus, getPartnerForAdmin, listPartnersForAdmin } from "@/lib/data/mechanics";
import { listAssignableMechanics } from "@/lib/data/bookings";
import { createInHouseTechnician } from "@/lib/services/in-house";
import { setOnline } from "@/lib/services/mechanics";
import { completeJob, recordPayment } from "@/lib/services/jobs";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import type { StoreInput } from "@/lib/validation/stores";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers, randomPhone } from "./helpers";

// P3-T15 (ADR-028, 03-data-model §4): stores (service hubs) and in-house technicians — added by
// staff, approved at once, a home store, no UPI to their own account, first in the assign picker.

const db = requireDb();
const users: string[] = [];
const storeIds: string[] = [];
const DAY = addDays(todayIST(), 1);

let admin: Actor & { phone: string };
let acId: string;
let fridgeId: string;
let fee: number;
let storeId: string;

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

const STORE: StoreInput = {
  name: "  GharCare   Store, Begusarai ",
  city: "Begusarai",
  address: "Main Road, near Kali Asthan",
  phone: "98765 43210",
  openingHours: { open: "09:00", close: "19:00", closed: ["sun"] },
  lat: "25.41823456",
  lng: 86.1272,
  isActive: true,
};

async function newStore(patch: Partial<StoreInput> = {}) {
  const store = await createStore(admin, { ...STORE, ...patch });
  storeIds.push(store.id);
  return store;
}

async function inHouse(patch: Partial<Parameters<typeof createInHouseTechnician>[1]> = {}) {
  const phone = randomPhone();
  const result = await createInHouseTechnician(admin, { phone, fullName: "Suresh Mahto", verbalConsent: true, storeId, categoryIds: [acId], ...patch });
  users.push(result.mechanicId);
  return { ...result, phone };
}

const auditOf = (id: string) => db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id)).orderBy(adminAuditLog.id);

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  fridgeId = (await getActiveCategoryBySlug("fridge-repair"))!.id;
  admin = await createTestUser("admin");
  storeId = (await newStore()).id;
});

afterAll(async () => {
  // Technicians first (they point at the admin and the stores), then the admin, then the stores.
  await deleteTestUsers(users);
  await deleteTestUsers([admin.userId]);
  if (storeIds.length) await db.delete(stores).where(inArray(stores.id, storeIds));
  await db.delete(appSettings).where(eq(appSettings.key, "dispatch_prefer_in_house"));
  await closeDb();
});

describe("stores", () => {
  it("createStore tidies the input, stores E.164, ordered closed days, 6-decimal location; audited", async () => {
    const store = await newStore({ openingHours: { open: "10:00", close: "20:30", closed: ["sun", "mon", "sun"] } });
    expect(store).toMatchObject({
      name: "GharCare Store, Begusarai",
      city: "Begusarai",
      phone: "+919876543210",
      openingHours: { open: "10:00", close: "20:30", closed: ["mon", "sun"] },
      lat: 25.418235,
      lng: 86.1272,
      isActive: true,
    });
    const [entry] = await auditOf(store.id);
    expect(entry).toMatchObject({ action: "store.create", adminId: admin.userId, targetTable: "stores" });
    expect((entry!.payload as { after: { phone: string } }).after.phone).toBe("+919876543210");
  });

  it("refuses bad input", async () => {
    await rejects(createStore(admin, { ...STORE, city: "Gotham" }), "VALIDATION"); // not a service-area city
    await rejects(createStore(admin, { ...STORE, openingHours: { open: "19:00", close: "09:00", closed: [] } }), "VALIDATION");
    await rejects(createStore(admin, { ...STORE, openingHours: { open: "9:00", close: "19:00", closed: [] } }), "VALIDATION");
    await rejects(
      createStore(admin, { ...STORE, openingHours: { open: "09:00", close: "19:00", closed: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] } }),
      "VALIDATION",
    );
    await rejects(createStore(admin, { ...STORE, lng: "" }), "VALIDATION"); // both or neither
    await rejects(createStore(admin, { ...STORE, lat: 51.5, lng: -0.12 }), "VALIDATION"); // outside India
    await rejects(createStore(admin, { ...STORE, phone: "12345" }), "VALIDATION");
    await rejects(createStore(admin, { ...STORE, name: "X" }), "VALIDATION");
    expect((await newStore({ phone: "", lat: "", lng: null })).phone).toBeNull(); // optional
  });

  it("staff only", async () => {
    const customer = await createTestUser("customer");
    users.push(customer.userId);
    await rejects(createStore(customer, STORE), "FORBIDDEN");
    await rejects(updateStore(customer, storeId, STORE), "FORBIDDEN");
    await rejects(listStoresForAdmin(customer), "FORBIDDEN");
    await rejects(getStoreForAdmin(customer, storeId), "FORBIDDEN");
    await rejects(getStoreForAdmin(admin, "not-a-uuid"), "NOT_FOUND");
  });

  it("updateStore writes and audits only the fields that change; deactivating hides it from the public list", async () => {
    const store = await newStore();
    const same = await updateStore(admin, store.id, STORE);
    expect(same.updatedAt.getTime()).toBe(store.updatedAt.getTime());
    expect(await auditOf(store.id)).toHaveLength(1); // the create only

    expect((await listActiveStores()).map((s) => s.id)).toContain(store.id);
    const updated = await updateStore(admin, store.id, { ...STORE, address: "Station Road", isActive: false });
    expect(updated).toMatchObject({ address: "Station Road", isActive: false });
    const entries = await auditOf(store.id);
    expect(entries.at(-1)).toMatchObject({
      action: "store.update",
      payload: { before: { address: "Main Road, near Kali Asthan", isActive: true }, after: { address: "Station Road", isActive: false } },
    });
    expect((await listActiveStores()).map((s) => s.id)).not.toContain(store.id);
    expect((await listStoresForAdmin(admin)).find((s) => s.id === store.id)).toMatchObject({ isActive: false, technicians: 0 });
  });
});

describe("createInHouseTechnician", () => {
  it("a new number: verified account, approved in-house technician at the store, audited", async () => {
    const { mechanicId, newAccount, phone } = await inHouse({ fullName: " Suresh  Mahto ", categoryIds: [acId, fridgeId, acId] });
    expect(newAccount).toBe(true);
    const [u] = await db.select().from(user).where(eq(user.id, mechanicId));
    expect(u).toMatchObject({ phoneNumber: phone, phoneNumberVerified: true });
    const [profile] = await db.select().from(profiles).where(eq(profiles.id, mechanicId));
    expect(profile).toMatchObject({ role: "mechanic", fullName: "Suresh Mahto", verbalConsentBy: admin.userId, consentAt: null });
    const [row] = await db.select().from(mechanics).where(eq(mechanics.id, mechanicId));
    expect(row).toMatchObject({
      status: "approved",
      employmentType: "in_house",
      storeId,
      baseCity: "Begusarai",
      languages: ["hi"],
      onboardedBy: admin.userId,
      reviewedBy: admin.userId,
      upiId: null,
      idKind: null,
    });
    expect(row!.reviewedAt).toBeInstanceOf(Date);
    const skills = await db.select().from(mechanicSkills).where(eq(mechanicSkills.mechanicId, mechanicId));
    expect(skills.map((s) => s.categoryId).sort()).toEqual([acId, fridgeId].sort());
    const [entry] = await auditOf(mechanicId);
    expect(entry).toMatchObject({ action: "mechanic.create_in_house", payload: { storeId, newAccount: true } });

    // Staff views: the store on the partner page, the type filter, the store's technicians.
    expect((await getPartnerForAdmin(admin, mechanicId)).store).toEqual({ id: storeId, name: "GharCare Store, Begusarai" });
    const q = phone.slice(-10);
    expect((await listPartnersForAdmin(admin, { status: "approved", type: "in_house", q })).items.map((r) => [r.id, r.employmentType])).toEqual([[mechanicId, "in_house"]]);
    expect((await listPartnersForAdmin(admin, { status: "approved", type: "partner", q })).items).toEqual([]);
    expect((await getStoreForAdmin(admin, storeId)).technicians.map((t) => t.id)).toContain(mechanicId);
    expect((await listStoresForAdmin(admin)).find((s) => s.id === storeId)!.technicians).toBeGreaterThan(0);
  });

  it("a new number needs the notice read out; nothing is created without it", async () => {
    const phone = randomPhone();
    await rejects(createInHouseTechnician(admin, { phone, fullName: "Suresh Mahto", verbalConsent: false, storeId, categoryIds: [acId] }), "CONSENT_REQUIRED");
    expect(await db.select().from(user).where(eq(user.phoneNumber, phone))).toEqual([]);
  });

  it("an account with no role yet becomes the in-house technician", async () => {
    const someone = await createTestUser(null);
    users.push(someone.userId);
    const result = await createInHouseTechnician(admin, { phone: someone.phone, fullName: "Mukesh Ram", verbalConsent: true, storeId, categoryIds: [acId] });
    expect(result).toEqual({ mechanicId: someone.userId, newAccount: false });
    const [profile] = await db.select().from(profiles).where(eq(profiles.id, someone.userId));
    expect(profile).toMatchObject({ role: "mechanic", fullName: "Mukesh Ram", verbalConsentBy: admin.userId });
  });

  it("refuses customer and staff numbers, existing technicians, an inactive store, unknown skills, non-staff", async () => {
    const customer = await createTestUser("customer");
    const partner = await createTestMechanic("draft");
    users.push(customer.userId, partner.userId);
    const base = { fullName: "Suresh Mahto", verbalConsent: true, storeId, categoryIds: [acId] };
    await rejects(createInHouseTechnician(admin, { ...base, phone: customer.phone }), "NOT_A_MECHANIC");
    await rejects(createInHouseTechnician(admin, { ...base, phone: admin.phone }), "NOT_A_MECHANIC");
    await rejects(createInHouseTechnician(admin, { ...base, phone: partner.phone }), "ALREADY_TECHNICIAN");
    const { phone } = await inHouse();
    await rejects(createInHouseTechnician(admin, { ...base, phone }), "ALREADY_TECHNICIAN");

    const closed = await newStore({ isActive: false });
    await rejects(createInHouseTechnician(admin, { ...base, phone: randomPhone(), storeId: closed.id }), "VALIDATION");
    await rejects(createInHouseTechnician(admin, { ...base, phone: randomPhone(), storeId: uuidv7() }), "VALIDATION");
    await rejects(createInHouseTechnician(admin, { ...base, phone: randomPhone(), categoryIds: [uuidv7()] }), "VALIDATION");
    await rejects(createInHouseTechnician(admin, { ...base, phone: randomPhone(), categoryIds: [] }), "VALIDATION");
    await rejects(createInHouseTechnician(customer, { ...base, phone: randomPhone() }), "FORBIDDEN");
  });
});

describe("an in-house technician at work", () => {
  let tech: Actor;
  let customer: Actor;

  async function job(status: "in_repair" | "completed") {
    const id = uuidv7();
    await db.insert(bookings).values({
      id,
      code: `T${id.replace(/-/g, "").slice(-12)}`,
      customerId: customer.userId,
      mechanicId: tech.userId,
      categoryId: acId,
      status,
      addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
      scheduledDate: DAY,
      timeSlot: "09_12",
      issueTags: ["Not cooling"],
      inspectionFeePaise: fee,
      totalDuePaise: fee,
      completedAt: status === "completed" ? new Date() : null,
      createdBy: customer.userId,
      flags: [],
    });
    await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
    return id;
  }

  beforeAll(async () => {
    const { mechanicId } = await inHouse({ fullName: "Zubair Ansari" });
    tech = { userId: mechanicId, role: "mechanic" };
    customer = await createTestUser("customer");
    users.push(customer.userId);
  });

  it("goes online like a partner; the app knows they are in-house", async () => {
    expect(await setOnline(tech, true)).toBe(true);
    expect(await getOwnMechanicStatus(tech)).toEqual({ status: "approved", employmentType: "in_house", isOnline: true });
  });

  it("collects cash or UPI to GharCare, never UPI to their own account", async () => {
    const a = await job("in_repair");
    await rejects(completeJob(tech, a, "upi_direct", fee, "mechanic"), "VALIDATION");
    expect((await db.select().from(bookings).where(eq(bookings.id, a)))[0]!.status).toBe("in_repair");
    const done = await completeJob(tech, a, "cash", fee);
    expect(done).toMatchObject({ status: "completed", method: "cash", paidTo: "mechanic" });

    const b = await job("completed");
    await rejects(recordPayment(tech, b, "upi_direct", fee, "mechanic"), "VALIDATION");
    await recordPayment(tech, b, "cash", fee);
    expect(await db.select({ method: payments.method }).from(payments).where(eq(payments.bookingId, b))).toEqual([{ method: "cash" }]);
  });

  it("the assign picker lists in-house technicians first while dispatch_prefer_in_house is on", async () => {
    // A partner with the same skill, city and free slot, whose name sorts first.
    const partner = await createTestMechanic("approved", [acId]);
    users.push(partner.userId);
    await db.update(mechanics).set({ baseCity: "Begusarai" }).where(eq(mechanics.id, partner.userId));
    await db.update(profiles).set({ fullName: "Aakash Partner" }).where(eq(profiles.id, partner.userId));
    const [booking] = await db
      .select({ id: bookings.id })
      .from(bookings)
      .where(and(eq(bookings.mechanicId, tech.userId), eq(bookings.status, "completed")))
      .limit(1);
    const order = async () => {
      const ids = (await listAssignableMechanics(admin, booking!.id)).map((m) => m.id);
      return [tech.userId, partner.userId].sort((x, y) => ids.indexOf(x) - ids.indexOf(y));
    };

    const picker = await listAssignableMechanics(admin, booking!.id);
    expect(picker.find((m) => m.id === tech.userId)).toMatchObject({ inHouse: true, hasSkill: true, sameCity: true });
    expect(picker.find((m) => m.id === partner.userId)).toMatchObject({ inHouse: false, hasSkill: true, sameCity: true });
    expect(await order()).toEqual([tech.userId, partner.userId]);

    await db.insert(appSettings).values({ key: "dispatch_prefer_in_house", value: false }).onDuplicateKeyUpdate({ set: { value: false } });
    expect(await order()).toEqual([partner.userId, tech.userId]); // by name
  });
});
