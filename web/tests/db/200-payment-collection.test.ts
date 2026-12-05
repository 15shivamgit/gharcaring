import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { appSettings, bookingEvents, bookingOtps, bookings, payments } from "@/lib/db/schema";
import type { BookingStatus } from "@/lib/db/schema/enums";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { getBookingForCustomer } from "@/lib/data/bookings";
import { completeJob, recordPayment } from "@/lib/services/jobs";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestUser, deleteTestUsers } from "./helpers";

// P3-T10: collecting the money — who got it (`payments.paid_to`), "UPI to GharCare" only while
// `company_upi_id` is set, and the customer's receipt.

const db = requireDb();
const created: string[] = [];
const DAY = addDays(todayIST(), 1);
const COMPANY_UPI = "gharcare.test@okaxis";

let acId: string;
let fee: number;
let m: Actor;
let c: Actor;
let savedUpi: unknown; // whatever the dev DB had, put back afterwards

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

async function bookingAt(status: BookingStatus, totalDuePaise = fee) {
  const id = uuidv7();
  await db.insert(bookings).values({
    id,
    code: `T${id.replace(/-/g, "").slice(-12)}`,
    customerId: c.userId,
    mechanicId: m.userId,
    categoryId: acId,
    status,
    addressSnapshot: { label: "Home", line1: "Ward 7", area: "Ulao", landmark: null, city: "Begusarai", pincode: "851134" },
    scheduledDate: DAY,
    timeSlot: "09_12",
    issueTags: ["Not cooling"],
    inspectionFeePaise: fee,
    approvedEstimatePaise: totalDuePaise > fee ? totalDuePaise - fee : null,
    totalDuePaise,
    completedAt: status === "completed" ? new Date() : null,
    createdBy: c.userId,
    flags: [],
  });
  await db.insert(bookingOtps).values({ bookingId: id, otp: "4826" });
  return id;
}

const paymentOf = async (bookingId: string) => (await db.select().from(payments).where(eq(payments.bookingId, bookingId)))[0];
const setCompanyUpi = (value: string | null) =>
  value === null
    ? db.delete(appSettings).where(eq(appSettings.key, "company_upi_id"))
    : db.insert(appSettings).values({ key: "company_upi_id", value }).onDuplicateKeyUpdate({ set: { value } });

beforeAll(async () => {
  await seedCatalog(db);
  const ac = (await getActiveCategoryBySlug("ac-repair"))!;
  acId = ac.id;
  fee = ac.inspectionFeePaise;
  m = await createTestMechanic("approved", [acId]);
  c = await createTestUser("customer");
  created.push(m.userId, c.userId);
  savedUpi = (await db.select().from(appSettings).where(eq(appSettings.key, "company_upi_id")))[0]?.value;
  await setCompanyUpi(null);
});

afterAll(async () => {
  await setCompanyUpi(typeof savedUpi === "string" ? savedUpi : null);
  await deleteTestUsers(created);
  await closeDb();
});

describe("who got the money", () => {
  it("cash, and UPI by default, went to the mechanic", async () => {
    const cash = await bookingAt("in_repair", 409900);
    const done = await completeJob(m, cash, "cash", 409900);
    expect(done).toMatchObject({ status: "completed", method: "cash", paidTo: "mechanic" });
    expect(await paymentOf(cash)).toMatchObject({ amountPaise: 409900, method: "cash", paidTo: "mechanic", status: "captured", collectedBy: m.userId });

    const upi = await bookingAt("in_repair", 60000);
    await completeJob(m, upi, "upi_direct", 60000, "mechanic");
    expect(await paymentOf(upi)).toMatchObject({ method: "upi_direct", paidTo: "mechanic" });
    const [ev] = await db
      .select({ payload: bookingEvents.payload })
      .from(bookingEvents)
      .where(and(eq(bookingEvents.bookingId, upi), eq(bookingEvents.event, "completed")));
    expect(ev!.payload).toMatchObject({ method: "upi_direct", paidTo: "mechanic", amountPaise: 60000 });
  });

  it("refuses cash to GharCare, an unknown payee, and UPI to GharCare while it has no UPI ID", async () => {
    const id = await bookingAt("in_repair", 60000);
    await rejects(completeJob(m, id, "cash", 60000, "company"), "VALIDATION");
    await rejects(completeJob(m, id, "upi_direct", 60000, "someone"), "VALIDATION");
    await rejects(completeJob(m, id, "upi_direct", 60000, "company"), "VALIDATION");
    const fresh = await bookingAt("completed");
    await rejects(recordPayment(m, fresh, "upi_direct", fee, "company"), "VALIDATION");
    expect((await db.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, id)))[0]!.status).toBe("in_repair");
    expect(await paymentOf(id)).toBeUndefined();
  });

  it("records UPI to GharCare once the company UPI ID is set", async () => {
    await setCompanyUpi(COMPANY_UPI);
    try {
      const done = await bookingAt("in_repair", 60000);
      await completeJob(m, done, "upi_direct", 60000, "company");
      expect(await paymentOf(done)).toMatchObject({ method: "upi_direct", paidTo: "company" });

      const feeOnly = await bookingAt("completed");
      const paid = await recordPayment(m, feeOnly, "upi_direct", fee, "company");
      expect(paid).toMatchObject({ status: "completed", paidTo: "company" });
      expect(await paymentOf(feeOnly)).toMatchObject({ amountPaise: fee, paidTo: "company" });
    } finally {
      await setCompanyUpi(null);
    }
  });
});

describe("the customer's receipt", () => {
  it("no receipt while unpaid; afterwards the captured payment", async () => {
    const id = await bookingAt("in_repair", 409900);
    expect((await getBookingForCustomer(c, id)).payment).toBeNull();
    await completeJob(m, id, "cash", 409900);
    const view = await getBookingForCustomer(c, id);
    expect(view).toMatchObject({ status: "completed", paymentStatus: "paid" });
    expect(view.payment).toMatchObject({ amountPaise: 409900, method: "cash", paidTo: "mechanic" });
    expect(view.payment!.createdAt).toBeInstanceOf(Date);
  });

  it("the fee recorded after a rejected estimate shows the same way", async () => {
    const id = await bookingAt("completed");
    expect((await getBookingForCustomer(c, id)).payment).toBeNull();
    await recordPayment(m, id, "upi_direct", fee);
    expect((await getBookingForCustomer(c, id)).payment).toMatchObject({ amountPaise: fee, method: "upi_direct", paidTo: "mechanic" });
  });
});
