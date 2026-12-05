import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { bookingOtps, bookings, serviceCategories, type RateCardItem } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForCustomer, getBookingForMechanic, getEstimateBuilder } from "@/lib/data/bookings";
import { respondEstimate, reviseEstimate, submitEstimate } from "@/lib/services/jobs";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P3-T09: what each party sees of the estimate (06 §6, 08-screens) — the newest estimate that wasn't
// superseded by a revision, rate-card lines labelled in both languages, and the builder's data.

const db = requireDb();
const created: string[] = [];
const DAY = addDays(todayIST(), 1);

let acId: string;
let fee: number;
let rate: RateCardItem;
let m: Actor; // the assigned mechanic
let other: Actor; // another approved mechanic
let c: Actor; // the customer

async function bookingAt(status: BookingStatus) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    lat: 25.4182,
    lng: 86.1272,
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: fee,
    totalDuePaise: fee,
    createdBy: c.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return id;
}

const send = (bookingId: string, items: Parameters<typeof submitEstimate>[2]["items"], note?: string) =>
  submitEstimate(m, bookingId, { items, note });

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  const [row] = await db.select({ card: serviceCategories.rateCard }).from(serviceCategories).where(eq(serviceCategories.id, acId));
  rate = row!.card[0]!;
  m = await createTestMechanic("approved", [acId]);
  other = await createTestMechanic("approved", [acId]);
  c = await createTestUser("customer");
  created.push(m.userId, other.userId, c.userId);
});

afterAll(async () => {
  await deleteTestUsers(created);
  await closeDb();
});

describe("estimate on the booking detail", () => {
  it("shows nothing before an estimate is sent", async () => {
    const id = await bookingAt("inspecting");
    expect((await getBookingForCustomer(c, id)).estimate).toBeNull();
    expect((await getBookingForMechanic(m, id)).estimate).toBeNull();
  });

  it("shows the pending estimate to both parties, rate-card lines labelled in both languages", async () => {
    const id = await bookingAt("inspecting");
    const sent = await send(
      id,
      [
        { kind: rate.kind, name: rate.en, amountPaise: rate.max_paise + 100, rateKey: rate.key },
        { kind: "part", name: "Copper pipe", amountPaise: 40000 },
      ],
      "Gas leak at the joint",
    );
    for (const view of [await getBookingForCustomer(c, id), await getBookingForMechanic(m, id)]) {
      expect(view.estimate).toMatchObject({ id: sent.estimateId, status: "pending", totalPaise: rate.max_paise + 100 + 40000, note: "Gas leak at the joint" });
      expect(view.estimate!.items).toEqual([
        { kind: rate.kind, name: rate.en, amount_paise: rate.max_paise + 100, key: rate.key, above_range: true, label: { en: rate.en, hi: rate.hi } },
        { kind: "part", name: "Copper pipe", amount_paise: 40000, key: null, above_range: false, label: null },
      ]);
    }
  });

  it("never shows an estimate that was taken back for a revision", async () => {
    const id = await bookingAt("inspecting");
    await send(id, [{ kind: "labour", name: "Repair work", amountPaise: 50000 }]);
    await reviseEstimate(m, id);
    // Back in `inspecting` with only the superseded estimate: nothing to show.
    expect((await getBookingForCustomer(c, id)).estimate).toBeNull();

    const second = await send(id, [{ kind: "labour", name: "Repair work", amountPaise: 30000 }]);
    const view = (await getBookingForCustomer(c, id)).estimate!;
    expect(view).toMatchObject({ id: second.estimateId, status: "pending", totalPaise: 30000 });
  });

  it("keeps showing the estimate after the customer answers it", async () => {
    const approvedId = await bookingAt("inspecting");
    const a = await send(approvedId, [{ kind: "labour", name: "Repair work", amountPaise: 50000 }]);
    await respondEstimate(c, a.estimateId, true);
    const approved = await getBookingForMechanic(m, approvedId);
    expect(approved.status).toBe("in_repair");
    expect(approved.estimate).toMatchObject({ id: a.estimateId, status: "approved" });
    expect(approved.estimate!.respondedAt).toBeInstanceOf(Date);

    // A revision, then the customer rejects the new one: the rejected (answered) one is shown, not the superseded one.
    const rejectedId = await bookingAt("inspecting");
    await send(rejectedId, [{ kind: "labour", name: "Repair work", amountPaise: 90000 }]);
    await reviseEstimate(m, rejectedId);
    const r = await send(rejectedId, [{ kind: "labour", name: "Repair work", amountPaise: 70000 }]);
    await respondEstimate(c, r.estimateId, false, "Too costly");
    const rejected = await getBookingForCustomer(c, rejectedId);
    expect(rejected.status).toBe("completed");
    expect(rejected.totalDuePaise).toBe(fee);
    expect(rejected.estimate).toMatchObject({ id: r.estimateId, status: "rejected", totalPaise: 70000 });
  });
});

describe("getEstimateBuilder", () => {
  it("gives the assigned mechanic the job, the rate card and no previous estimate at first", async () => {
    const id = await bookingAt("inspecting");
    const data = await getEstimateBuilder(m, id);
    expect(data).toMatchObject({ id, status: "inspecting", inspectionFeePaise: fee, category: { id: acId }, previous: null });
    expect(data.rateCard.map((r) => r.key)).toContain(rate.key);
  });

  it("starts a revision from the last estimate's lines and note", async () => {
    const id = await bookingAt("inspecting");
    await send(id, [{ kind: "part", name: "Capacitor", amountPaise: 45000 }], "Replace capacitor");
    await reviseEstimate(m, id);
    const data = await getEstimateBuilder(m, id);
    expect(data.status).toBe("inspecting");
    expect(data.previous).toEqual({
      items: [{ kind: "part", name: "Capacitor", amount_paise: 45000, key: null, above_range: false }],
      note: "Replace capacitor",
    });
  });

  it("is only for the assigned mechanic", async () => {
    const id = await bookingAt("inspecting");
    for (const actor of [other, c]) {
      await expect(getEstimateBuilder(actor, id)).rejects.toSatisfy((e) => e instanceof AppError && e.code === "NOT_FOUND");
    }
    await expect(getEstimateBuilder(m, uuidv7())).rejects.toSatisfy((e) => e instanceof AppError && e.code === "NOT_FOUND");
  });
});
