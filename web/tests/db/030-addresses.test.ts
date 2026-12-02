import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { addresses } from "@/lib/db/schema";
import {
  MAX_ADDRESSES,
  createAddress,
  deleteAddress,
  getAddress,
  getDefaultAddress,
  listAddressesForUser,
  listOwnAddresses,
  setDefaultAddress,
  updateAddress,
} from "@/lib/data/addresses";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { createTestUser, deleteTestUsers } from "./helpers";

// P1-T07: owner CRUD, staff read, one default per user (03-data-model §3a).

const db = requireDb();
const created: string[] = [];
let alice: Actor;
let bob: Actor;
let admin: Actor;

const home = { label: "Home", line1: "House 12, Ward 5", area: "Vishnupur", city: "Begusarai", pincode: "851101" };
const office = { ...home, label: "Office", line1: "Shop 3, Main Road", area: "Kachahari Chowk" };

async function expectCode(promise: Promise<unknown>, code: AppError["code"]) {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === code);
}

async function defaults(userId: string) {
  return db
    .select({ id: addresses.id })
    .from(addresses)
    .where(and(eq(addresses.userId, userId), isNull(addresses.deletedAt), eq(addresses.isDefault, true)));
}

beforeAll(async () => {
  for (const role of ["customer", "customer", "admin"] as const) {
    created.push((await createTestUser(role)).userId);
  }
  [alice, bob, admin] = [
    { userId: created[0]!, role: "customer" },
    { userId: created[1]!, role: "customer" },
    { userId: created[2]!, role: "admin" },
  ];
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("owner CRUD", () => {
  it("the first address becomes the default; the next one doesn't", async () => {
    const first = await createAddress(alice, home);
    expect(first.isDefault).toBe(true);
    expect(first.userId).toBe(alice.userId);
    expect(first.lat).toBeNull();

    const second = await createAddress(alice, office);
    expect(second.isDefault).toBe(false);
    expect((await listOwnAddresses(alice)).map((a) => a.id)).toEqual([first.id, second.id]);
  });

  it("validates input and ignores nothing silently", async () => {
    await expectCode(createAddress(alice, { ...home, pincode: "12345" }), "VALIDATION");
    await expectCode(createAddress(alice, { ...home, userId: bob.userId }), "VALIDATION");
  });

  it("edits own address", async () => {
    const [a] = await listOwnAddresses(alice);
    const updated = await updateAddress(alice, a!.id, { ...home, landmark: "Near Durga Mandir" });
    expect(updated.landmark).toBe("Near Durga Mandir");
    expect(updated.isDefault).toBe(true);
  });

  it("setting a default clears the old one", async () => {
    const [, office] = await listOwnAddresses(alice);
    await setDefaultAddress(alice, office!.id);
    expect(await defaults(alice.userId)).toEqual([{ id: office!.id }]);
    expect((await getDefaultAddress(alice))?.id).toBe(office!.id);
  });

  it("creating with makeDefault moves the default", async () => {
    const third = await createAddress(alice, { ...home, label: "Parents" }, { makeDefault: true });
    expect(await defaults(alice.userId)).toEqual([{ id: third.id }]);
  });

  it("deleting the default hands it to the newest remaining address", async () => {
    const def = await getDefaultAddress(alice);
    await deleteAddress(alice, def!.id);
    await expectCode(getAddress(alice, def!.id), "NOT_FOUND");
    const left = await listOwnAddresses(alice);
    expect(left).toHaveLength(2);
    expect(await defaults(alice.userId)).toHaveLength(1);

    // Soft delete: the row stays for bookings that point at it.
    const [row] = await db.select().from(addresses).where(eq(addresses.id, def!.id));
    expect(row?.deletedAt).toBeInstanceOf(Date);
  });

  it("parallel 'make default' calls still leave exactly one default", async () => {
    const ids = (await listOwnAddresses(alice)).map((a) => a.id);
    await Promise.all(ids.map((id) => setDefaultAddress(alice, id)));
    expect(await defaults(alice.userId)).toHaveLength(1);
  });

  it(`stops at ${MAX_ADDRESSES} addresses`, async () => {
    const count = (await listOwnAddresses(bob)).length;
    for (let i = count; i < MAX_ADDRESSES; i++) await createAddress(bob, { ...home, label: `A${i}` });
    await expectCode(createAddress(bob, home), "LIMIT_REACHED");
    expect(await defaults(bob.userId)).toHaveLength(1);
  });
});

describe("other users and staff", () => {
  it("another user can't read, edit, default or delete it", async () => {
    const [a] = await listOwnAddresses(alice);
    await expectCode(getAddress(bob, a!.id), "NOT_FOUND");
    await expectCode(updateAddress(bob, a!.id, office), "NOT_FOUND");
    await expectCode(setDefaultAddress(bob, a!.id), "NOT_FOUND");
    await expectCode(deleteAddress(bob, a!.id), "NOT_FOUND");
    expect((await getAddress(alice, a!.id)).line1).toBe(a!.line1);
    expect((await listOwnAddresses(bob)).some((x) => x.userId === alice.userId)).toBe(false);
  });

  it("staff can read a customer's addresses but not write them", async () => {
    const [a] = await listOwnAddresses(alice);
    expect((await getAddress(admin, a!.id)).id).toBe(a!.id);
    expect((await listAddressesForUser(admin, alice.userId)).length).toBe(2);
    await expectCode(updateAddress(admin, a!.id, office), "NOT_FOUND");
    await expectCode(deleteAddress(admin, a!.id), "NOT_FOUND");
  });

  it("non-staff can't list someone else's addresses", async () => {
    await expectCode(listAddressesForUser(bob, alice.userId), "FORBIDDEN");
  });
});
