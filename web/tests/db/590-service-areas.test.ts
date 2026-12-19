import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { desc, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { addresses, adminAuditLog, leads, profiles, serviceAreas, servicePincodes } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { createArea, getAreaForAdmin, isAddressServed, isServiceable, listAreasForAdmin, updateArea, areaCitiesFor } from "@/lib/data/areas";
import { importPincodes, listActivePincodes, listPincodesForAdmin, setPincodeActive } from "@/lib/data/pincodes";
import { createBooking } from "@/lib/services/bookings";
import { notifyAreaInterest } from "@/lib/services/leads";
import { circleRing } from "@/lib/maps/geo";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P4-T05: service areas — booking only inside an active circle, "Notify me", the admin area editor
// and the PIN list (03 `service_areas` / `service_pincodes` / `isServiceable`, 06 §2, 09 §6.4).

const db = requireDb();
const created: string[] = [];
const areaIds: string[] = [];
// PINs this file writes (a 79xxxx range no seed uses), removed afterwards.
const PINS = ["790001", "790002", "790003", "790004", "790005"];
let categoryId: string;
let owner: Actor;

const BEGUSARAI = { lat: 25.4182, lng: 86.1272 };
// The seed's Begusarai circle is 15 km; ~24 km south-east is outside it.
const FAR = { lat: 25.2, lng: 86.25 };
const home = { label: "Home", line1: "Ward 7, Near Primary School", area: "Ulao", city: "Begusarai", pincode: "851134" };

async function rejects(p: Promise<unknown>, code: ErrorCode, message?: string) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code && (message === undefined || e.message === message));
}

async function customer(): Promise<Actor & { phone: string }> {
  const u = await createTestUser("customer");
  created.push(u.userId);
  return u;
}

async function staff(role: "ops_manager" | "ops_agent", cities: string[] = []): Promise<Actor> {
  const s = await createTestStaff(role, cities);
  created.push(s.userId);
  return s;
}

function book(actor: Actor, addressId: string, days = 1) {
  return createBooking(actor, { categoryId, addressId, scheduledDate: addDays(todayIST(), days), timeSlot: "09_12", issueTags: ["Not cooling"] });
}

const lastAudit = async (action: string) =>
  (await db.select().from(adminAuditLog).where(eq(adminAuditLog.action, action)).orderBy(desc(adminAuditLog.id)).limit(1))[0];

beforeAll(async () => {
  await seedCatalog(db);
  categoryId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  owner = await staff("ops_manager");
  await db.delete(servicePincodes).where(inArray(servicePincodes.pincode, PINS));
});

afterAll(async () => {
  if (areaIds.length) await db.delete(serviceAreas).where(inArray(serviceAreas.id, areaIds));
  await db.delete(servicePincodes).where(inArray(servicePincodes.pincode, PINS));
  await deleteTestUsers(created);
  await closeDb();
});

describe("isServiceable", () => {
  it("inside the seed's Begusarai circle, on its edge, outside it", async () => {
    const [lng, lat] = circleRing(BEGUSARAI, 14.999, 4)[1]!;
    expect(await isServiceable(BEGUSARAI.lat, BEGUSARAI.lng)).toBe(true);
    expect(await isServiceable(lat, lng)).toBe(true);
    expect(await isServiceable(FAR.lat, FAR.lng)).toBe(false);
    expect(await isServiceable(Number.NaN, 86)).toBe(false);
  });

  it("an address without a pin goes by its city", async () => {
    expect(await isAddressServed({ lat: null, lng: null, city: "begusarai" })).toBe(true);
    expect(await isAddressServed({ lat: null, lng: null, city: "Delhi" })).toBe(false);
  });
});

describe("booking", () => {
  it("a pin outside every active circle can't be booked; inside it can", async () => {
    const alice = await customer();
    // Saving an address outside is allowed (06 edge cases); booking it is not.
    const outside = await createAddress(alice, { ...home, ...FAR }, { requirePin: true });
    await rejects(book(alice, outside.id), "AREA_NOT_SERVICEABLE");
    const inside = await createAddress(alice, { ...home, label: "Shop", ...BEGUSARAI }, { requirePin: true });
    expect((await book(alice, inside.id)).id).toBeTruthy();
  });

  it("a pin decides over the city: a 'Patna' address inside Begusarai's circle is served", async () => {
    const alice = await customer();
    const address = await createAddress(alice, { ...home, city: "Patna", ...BEGUSARAI }, { requirePin: true });
    expect((await book(alice, address.id)).id).toBeTruthy();
  });

  it("switching an area on opens bookings there; off closes them again", async () => {
    const alice = await customer();
    const address = await createAddress(alice, { ...home, ...FAR }, { requirePin: true });
    const area = await createArea(owner, { city: "Begusarai", centerLat: FAR.lat, centerLng: FAR.lng, radiusKm: 2, isActive: true });
    areaIds.push(area.id);
    expect((await book(alice, address.id)).id).toBeTruthy();
    await updateArea(owner, area.id, { city: "Begusarai", centerLat: FAR.lat, centerLng: FAR.lng, radiusKm: 2, isActive: false });
    await rejects(book(alice, address.id, 2), "AREA_NOT_SERVICEABLE");
  });
});

describe("Notify me (step 2)", () => {
  it("stores one area_interest lead with the name, city and a rough pin — not the house line", async () => {
    const u = await customer();
    const phone = u.phone;
    await db.update(profiles).set({ fullName: "Asha Devi" }).where(eq(profiles.id, u.userId));
    const address = await createAddress(u, { ...home, pincode: "851101", ...FAR }, { requirePin: true });
    expect(await notifyAreaInterest(u, address.id)).toEqual({ stored: true });
    const rows = await db.select().from(leads).where(eq(leads.phone, phone));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ type: "area_interest", source: "area_check", name: "Asha Devi", city: "Begusarai", message: "PIN 851101 · near 25.20, 86.25", status: "new" });
    expect(rows[0]!.message).not.toContain("Ward 7");

    // Asking again within 30 days keeps the one open lead; after that, or once it's closed, a new one.
    expect(await notifyAreaInterest(u, address.id)).toEqual({ stored: false });
    const later = new Date(Date.now() + 31 * 24 * 60 * 60_000);
    expect(await notifyAreaInterest(u, address.id, { now: later })).toEqual({ stored: true });
    await db.update(leads).set({ status: "closed" }).where(eq(leads.phone, phone));
    expect(await notifyAreaInterest(u, address.id)).toEqual({ stored: true });
    await db.delete(leads).where(eq(leads.phone, phone));
  });

  it("a city we don't have is left empty; someone else's address is NOT_FOUND", async () => {
    const u = await customer();
    const phone = u.phone;
    await db.update(profiles).set({ fullName: null }).where(eq(profiles.id, u.userId));
    const address = await createAddress(u, { ...home, city: "Hajipur", lat: null, lng: null });
    expect(await notifyAreaInterest(u, address.id)).toEqual({ stored: true });
    const [lead] = await db.select().from(leads).where(eq(leads.phone, phone));
    expect(lead).toMatchObject({ city: null, name: "—", message: "PIN 851134" });
    await db.delete(leads).where(eq(leads.phone, phone));

    const other = await customer();
    await rejects(notifyAreaInterest(other, address.id), "NOT_FOUND");
    await db.update(addresses).set({ deletedAt: new Date() }).where(eq(addresses.id, address.id));
    await rejects(notifyAreaInterest(u, address.id), "NOT_FOUND");
  });
});

describe("admin areas", () => {
  it("create and update write the audit log with only what changed", async () => {
    const area = await createArea(owner, { city: "Khagaria", centerLat: "25.5022", centerLng: "86.4671", radiusKm: "8", isActive: false });
    areaIds.push(area.id);
    expect(area).toMatchObject({ city: "Khagaria", centerLat: 25.5022, centerLng: 86.4671, radiusKm: 8, isActive: false });
    expect(await lastAudit("area.create")).toMatchObject({ adminId: owner.userId, targetId: area.id });

    await updateArea(owner, area.id, { city: "Khagaria", centerLat: 25.5022, centerLng: 86.4671, radiusKm: 10, isActive: true });
    expect((await lastAudit("area.update"))!.payload).toEqual({ before: { radiusKm: 8, isActive: false }, after: { radiusKm: 10, isActive: true } });
    const before = (await lastAudit("area.update"))!.id;
    await updateArea(owner, area.id, { city: "Khagaria", centerLat: 25.5022, centerLng: 86.4671, radiusKm: 10, isActive: true });
    expect((await lastAudit("area.update"))!.id).toBe(before); // nothing changed, nothing written
    expect((await getAreaForAdmin(owner, area.id)).isActive).toBe(true);
    expect((await listAreasForAdmin(owner)).map((a) => a.id)).toContain(area.id);
  });

  it("bad input names the fields", async () => {
    await rejects(createArea(owner, { city: "Delhi", centerLat: "", centerLng: 200, radiusKm: 0.1, isActive: true }), "VALIDATION", JSON.stringify({ city: "city", centerLat: "required", centerLng: "outOfRange", radiusKm: "outOfRange" }));
  });

  it("a city manager sees and edits only their cities; others get NOT_FOUND / FORBIDDEN", async () => {
    const patna = await staff("ops_manager", ["Patna"]);
    const agent = await staff("ops_agent");
    const mine = await createArea(patna, { city: "Patna", centerLat: 25.5941, centerLng: 85.1376, radiusKm: 5, isActive: false });
    areaIds.push(mine.id);
    expect(areaCitiesFor(patna)).toEqual(["Patna"]);
    expect(areaCitiesFor(owner)).toHaveLength(6);
    const listed = await listAreasForAdmin(patna);
    expect(listed.every((a) => a.city === "Patna")).toBe(true);
    const begusarai = (await listAreasForAdmin(owner)).find((a) => a.city === "Begusarai")!;
    await rejects(getAreaForAdmin(patna, begusarai.id), "NOT_FOUND");
    await rejects(getAreaForAdmin(patna, "not-a-uuid"), "NOT_FOUND");
    await rejects(updateArea(patna, begusarai.id, { city: "Begusarai", centerLat: 25.4, centerLng: 86.1, radiusKm: 5, isActive: true }), "NOT_FOUND");
    await rejects(updateArea(patna, "nope", { city: "Patna", centerLat: 25.4, centerLng: 86.1, radiusKm: 5, isActive: true }), "NOT_FOUND");
    await rejects(updateArea(patna, mine.id, { city: "Begusarai", centerLat: 25.4, centerLng: 86.1, radiusKm: 5, isActive: true }), "FORBIDDEN");
    await rejects(createArea(patna, { city: "Begusarai", centerLat: 25.4, centerLng: 86.1, radiusKm: 5, isActive: true }), "FORBIDDEN");
    for (const call of [listAreasForAdmin(agent), getAreaForAdmin(agent, mine.id), createArea(agent, {}), updateArea(agent, mine.id, {})]) await rejects(call, "FORBIDDEN");
  });
});

describe("PIN codes", () => {
  it("import adds, updates, skips; the switch and the list follow", async () => {
    const first = await importPincodes(owner, "pincode,city,active\n790001,Begusarai\n790002,Patna,0\n790003,Delhi\n");
    expect(first).toEqual({ added: 2, updated: 0, skipped: [{ line: 4, reason: "city" }] });
    expect(await lastAudit("pincode.import")).toMatchObject({ payload: { added: 2, updated: 0, skipped: 1 } });

    const second = await importPincodes(owner, "790001,Begusarai,1\n790002,Patna,yes\n790004,Khagaria\n");
    expect(second).toEqual({ added: 1, updated: 1, skipped: [] });
    const nothing = await importPincodes(owner, "790001,Begusarai\n");
    expect(nothing).toEqual({ added: 0, updated: 0, skipped: [] });

    const active = await listActivePincodes();
    expect(active).toEqual(expect.arrayContaining([{ pincode: "790001", city: "Begusarai" }, { pincode: "790002", city: "Patna" }]));

    await setPincodeActive(owner, "790002", false);
    expect(await lastAudit("pincode.update")).toMatchObject({ targetId: "790002", payload: { before: { isActive: true }, after: { isActive: false } } });
    expect((await listActivePincodes()).map((p) => p.pincode)).not.toContain("790002");
    await setPincodeActive(owner, "790002", false); // no change, no audit
    await rejects(setPincodeActive(owner, "790009", true), "NOT_FOUND");
    await rejects(setPincodeActive(owner, "abc", true), "NOT_FOUND");

    const listed = await listPincodesForAdmin(owner, "7900");
    expect(listed.rows.map((r) => r.pincode)).toEqual(["790001", "790002", "790004"]);
    expect((await listPincodesForAdmin(owner, "Khagaria")).rows.map((r) => r.pincode)).toContain("790004");
    expect(listed.total).toBeGreaterThanOrEqual(3);
  });

  it("a city manager imports and switches only their cities", async () => {
    const patna = await staff("ops_manager", ["Patna"]);
    const result = await importPincodes(patna, "790005,Patna\n790001,Patna\n790004,Begusarai\n");
    // 790001 is Begusarai's (can't take it over); 790004 would be Begusarai.
    expect(result).toEqual({ added: 1, updated: 0, skipped: [{ line: 2, reason: "scope" }, { line: 3, reason: "scope" }] });
    await rejects(setPincodeActive(patna, "790001", false), "NOT_FOUND");
    const listed = await listPincodesForAdmin(patna, "7900");
    expect(listed.rows.every((r) => r.city === "Patna")).toBe(true);
    await rejects(importPincodes(patna, Array.from({ length: 2001 }, (_, i) => `${700000 + i},Patna`).join("\n")), "VALIDATION", "tooMany");
    const agent = await staff("ops_agent");
    for (const call of [importPincodes(agent, "790005,Patna"), setPincodeActive(agent, "790005", false), listPincodesForAdmin(agent)]) await rejects(call, "FORBIDDEN");
  });
});
