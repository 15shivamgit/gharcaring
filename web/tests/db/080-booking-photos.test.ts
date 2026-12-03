import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { bookingEvents, bookingPhotos, bookings, files } from "@/lib/db/schema";
import { readStoredFile } from "@/lib/files/storage";
import { createAddress } from "@/lib/data/addresses";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { canReadFile, getFileForRead } from "@/lib/data/files";
import { createBooking } from "@/lib/services/bookings";
import { addProblemPhotos } from "@/lib/services/booking-photos";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P2-T06: problem photos saved with a booking, and who may read them.

const db = requireDb();
const created: string[] = [];
let customer: Actor;
let other: Actor;
let admin: Actor;
let mechanic: Actor;
let categoryId: string;
let addressId: string;

const webp = (size = 2000) => {
  const b = new Uint8Array(size);
  b.set([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")]);
  return b;
};
const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  const error = await p.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

async function newBooking(): Promise<string> {
  const { id } = await createBooking(customer, {
    categoryId,
    addressId,
    scheduledDate: addDays(todayIST(), 1),
    timeSlot: "12_15",
    issueTags: ["Not cooling"],
  });
  return id;
}

beforeAll(async () => {
  await seedCatalog(db);
  categoryId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  customer = await createTestUser("customer");
  other = await createTestUser("customer");
  admin = await createTestUser("admin");
  mechanic = await createTestMechanic("approved", [categoryId]);
  created.push(customer.userId, other.userId, admin.userId, mechanic.userId);
  addressId = (
    await createAddress(customer, { label: "Home", line1: "Ward 7, Main Road", area: "Ulao", city: "Begusarai", pincode: "851134" })
  ).id;
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("addProblemPhotos", () => {
  it("stores up to 3 photos on disk + files + booking_photos, with an event", async () => {
    const id = await newBooking();
    expect(await addProblemPhotos(customer, id, [webp(), jpeg()])).toBe(2);

    const rows = await db.select().from(bookingPhotos).innerJoin(files, eq(files.id, bookingPhotos.fileId)).where(eq(bookingPhotos.bookingId, id));
    expect(rows).toHaveLength(2);
    for (const { booking_photos: bp, files: f } of rows) {
      expect(bp).toMatchObject({ kind: "problem", uploadedBy: customer.userId });
      expect(f).toMatchObject({ kind: "booking_photo", ownerId: customer.userId });
      expect(f.path).toMatch(new RegExp(`^booking-photos/${id}/[0-9a-f-]{36}\.(webp|jpg)$`));
      expect(await readStoredFile(f.path)).not.toBeNull();
    }
    expect(rows.map((r) => r.files.mime).sort()).toEqual(["image/jpeg", "image/webp"]);
    const [event] = await db.select().from(bookingEvents).where(and(eq(bookingEvents.bookingId, id), eq(bookingEvents.event, "photos_added")));
    expect(event).toBeTruthy();
    expect((await getBookingForCustomer(customer, id)).photos).toHaveLength(2);

    // A third is fine, a fourth is over the limit.
    expect(await addProblemPhotos(customer, id, [webp()])).toBe(1);
    await rejects(addProblemPhotos(customer, id, [webp()]), "LIMIT_REACHED");
    await rejects(addProblemPhotos(customer, await newBooking(), [webp(), webp(), webp(), webp()]), "LIMIT_REACHED");
  });

  it("checks type by magic bytes and size", async () => {
    const id = await newBooking();
    await rejects(addProblemPhotos(customer, id, [png()]), "FILE_TYPE_NOT_ALLOWED");
    await rejects(addProblemPhotos(customer, id, [new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])]), "FILE_TYPE_NOT_ALLOWED");
    await rejects(addProblemPhotos(customer, id, [webp(400_001)]), "FILE_TOO_LARGE");
    await rejects(addProblemPhotos(customer, id, [new Uint8Array()]), "VALIDATION");
    expect(await db.select().from(bookingPhotos).where(eq(bookingPhotos.bookingId, id))).toHaveLength(0);
  });

  it("only on the caller's own, open booking", async () => {
    const id = await newBooking();
    await rejects(addProblemPhotos(other, id, [webp()]), "NOT_FOUND");
    await db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, id));
    await rejects(addProblemPhotos(customer, id, [webp()]), "NOT_ALLOWED");
    expect(await db.select().from(bookingPhotos).where(eq(bookingPhotos.bookingId, id))).toHaveLength(0);
  });
});

describe("booking photo read rule", () => {
  it("customer, assigned mechanic and admin may read; others may not", async () => {
    const id = await newBooking();
    await addProblemPhotos(customer, id, [webp()]);
    const [row] = await db.select({ fileId: bookingPhotos.fileId }).from(bookingPhotos).where(eq(bookingPhotos.bookingId, id));
    const [file] = await db.select().from(files).where(eq(files.id, row!.fileId));

    expect(await canReadFile(customer, file!)).toBe(true);
    expect(await canReadFile(admin, file!)).toBe(true);
    expect(await canReadFile(other, file!)).toBe(false);
    expect(await canReadFile(mechanic, file!)).toBe(false);
    expect(await canReadFile(null, file!)).toBe(false);
    await rejects(getFileForRead(other, file!.id), "FORBIDDEN");

    await db.update(bookings).set({ mechanicId: mechanic.userId, status: "assigned" }).where(eq(bookings.id, id));
    expect(await canReadFile(mechanic, file!)).toBe(true);
    expect((await getFileForRead(mechanic, file!.id)).id).toBe(file!.id);
  });
});
