import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { addresses, bookings } from "@/lib/db/schema";
import { uuidv7 } from "@/lib/db/ids";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress, getAddress, updateAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { createBooking } from "@/lib/services/bookings";
import { adminCreateBooking } from "@/lib/services/assisted-booking";
import type { AdminCreateBookingInput } from "@/lib/validation/booking";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestUser, deleteTestUsers, randomPhone } from "./helpers";

// P4-T04: the customer's address needs a map pin; old pinless addresses get one before booking;
// "map not available" and staff bookings go through with `location_unconfirmed` (03, 06 §2).

const db = requireDb();
const created: string[] = [];
let admin: Actor;
let categoryId: string;

const home = { label: "Home", line1: "Ward 7, Near Primary School", area: "Ulao", city: "Begusarai", pincode: "851134" };
const pin = { lat: 25.4182, lng: 86.1272 };

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function customer(): Promise<Actor> {
  const u = await createTestUser("customer");
  created.push(u.userId);
  return u;
}

function book(actor: Actor, addressId: string) {
  return createBooking(actor, {
    categoryId,
    addressId,
    scheduledDate: addDays(todayIST(), 1),
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
  });
}

const flagsOf = async (id: string) => (await db.select({ flags: bookings.flags }).from(bookings).where(eq(bookings.id, id)))[0]!.flags;

beforeAll(async () => {
  await seedCatalog(db);
  categoryId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  admin = await createTestUser("admin");
  created.push(admin.userId);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("saving an address", () => {
  it("the customer's form needs a pin", async () => {
    const alice = await customer();
    await rejects(createAddress(alice, home, { requirePin: true }), "LOCATION_REQUIRED");
    await rejects(createAddress(alice, { ...home, lat: null, lng: null }, { requirePin: true }), "LOCATION_REQUIRED");
    const saved = await createAddress(alice, { ...home, ...pin }, { requirePin: true });
    expect(saved).toMatchObject({ ...pin, locationUnconfirmed: false });
  });

  it("without a pin (map not available) the address is location_unconfirmed", async () => {
    const alice = await customer();
    const saved = await createAddress(alice, home);
    expect(saved).toMatchObject({ lat: null, lng: null, locationUnconfirmed: true });
  });

  it("an edit keeps the saved pin, a new pin clears the flag, removing it needs the map down", async () => {
    const alice = await customer();
    const saved = await createAddress(alice, home);

    const pinned = await updateAddress(alice, saved.id, { ...home, ...pin }, { requirePin: true });
    expect(pinned).toMatchObject({ ...pin, locationUnconfirmed: false });

    // No lat/lng in the input → the saved pin stays, even with requirePin.
    const kept = await updateAddress(alice, saved.id, { ...home, line1: "Ward 8, Near Primary School" }, { requirePin: true });
    expect(kept).toMatchObject({ ...pin, line1: "Ward 8, Near Primary School", locationUnconfirmed: false });

    await rejects(updateAddress(alice, saved.id, { ...home, lat: null, lng: null }, { requirePin: true }), "LOCATION_REQUIRED");
    const removed = await updateAddress(alice, saved.id, { ...home, lat: null, lng: null });
    expect(removed).toMatchObject({ lat: null, lng: null, locationUnconfirmed: true });
  });

  it("an old pinless address still needs a pin when edited", async () => {
    const alice = await customer();
    const saved = await createAddress(alice, home);
    await db.update(addresses).set({ locationUnconfirmed: false }).where(eq(addresses.id, saved.id));
    await rejects(updateAddress(alice, saved.id, home, { requirePin: true }), "LOCATION_REQUIRED");
    expect(await getAddress(alice, saved.id)).toMatchObject({ lat: null, locationUnconfirmed: false });
  });
});

describe("booking", () => {
  it("a pinned address books with no flag", async () => {
    const alice = await customer();
    const address = await createAddress(alice, { ...home, ...pin });
    const booking = await book(alice, address.id);
    expect(await flagsOf(booking.id)).toEqual([]);
  });

  it("an old address without a pin (saved before P4-T04) gets one first", async () => {
    const alice = await customer();
    const id = uuidv7();
    // As migration 0047 left them: no pin, not marked unconfirmed.
    await db.insert(addresses).values({ ...home, id, userId: alice.userId, isDefault: true });
    await rejects(book(alice, id), "LOCATION_REQUIRED");

    await updateAddress(alice, id, { ...home, ...pin }, { requirePin: true });
    const booking = await book(alice, id);
    expect(await flagsOf(booking.id)).toEqual([]);
  });

  it("an address saved without a pin on purpose books with location_unconfirmed", async () => {
    const alice = await customer();
    const address = await createAddress(alice, home);
    const booking = await book(alice, address.id);
    expect(await flagsOf(booking.id)).toEqual(["location_unconfirmed"]);
  });

  it("staff can book without a pin; the booking is flagged and the new address unconfirmed", async () => {
    let day = 0;
    const next = () => {
      const now = new Date(Date.UTC(2034, 4, 1 + day++, 3, 0));
      return { now, date: now.toISOString().slice(0, 10) };
    };
    const phone = randomPhone();
    const input = (date: string, extra: Partial<AdminCreateBookingInput>) =>
      ({
        phone,
        fullName: "Ramesh Kumar",
        verbalConsent: true,
        source: "phone",
        categoryId,
        scheduledDate: date,
        timeSlot: "15_18",
        issueTags: ["Not cooling"],
        ...extra,
      }) as AdminCreateBookingInput;

    const first = next();
    const a = await adminCreateBooking(admin, input(first.date, { newAddress: home }), { now: first.now });
    created.push(a.customerId);
    expect(await flagsOf(a.id)).toEqual(["location_unconfirmed"]);
    const [address] = await db.select().from(addresses).where(eq(addresses.userId, a.customerId));
    expect(address).toMatchObject({ lat: null, locationUnconfirmed: true });

    // An old pinless address: staff still book it (flagged), the customer couldn't.
    await db.update(addresses).set({ locationUnconfirmed: false }).where(eq(addresses.id, address!.id));
    const second = next();
    const b = await adminCreateBooking(admin, input(second.date, { addressId: address!.id }), { now: second.now });
    expect(await flagsOf(b.id)).toEqual(["location_unconfirmed"]);

    const third = next();
    const c = await adminCreateBooking(admin, input(third.date, { newAddress: { ...home, label: "Shop", ...pin } }), { now: third.now });
    expect(await flagsOf(c.id)).toEqual([]);
    const [shop] = await db.select().from(addresses).where(and(eq(addresses.userId, a.customerId), eq(addresses.label, "Shop")));
    expect(shop).toMatchObject({ ...pin, locationUnconfirmed: false });
  });
});
