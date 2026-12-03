import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray, like } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, bookings, serviceCategories } from "@/lib/db/schema";
import { createAddress } from "@/lib/data/addresses";
import { createCategory, getCategoryForAdmin, updateCategory } from "@/lib/data/catalog";
import { createBooking } from "@/lib/services/bookings";
import { categoryToServiceForm, serviceForm, serviceFormToCategory } from "@/lib/validation/catalog";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { SEED_CATEGORIES, seedCatalog } from "@/db/seed/catalog";
import { createTestUser, deleteTestUsers } from "./helpers";

// P2-T11: staff edit services — before/after audit, slug clash, and bookings keep their fee.

const db = requireDb();
const created: string[] = [];
let admin: Actor;
let customer: Actor & { addressId: string };

const draft = { ...SEED_CATEGORIES[0]!, slug: "test-p2t11-chimney", nameEn: "Chimney Repair", nameHi: "चिमनी रिपेयर", sortOrder: 990 };

async function rejects(p: Promise<unknown>, code: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}
const auditOf = (id: string) => db.select().from(adminAuditLog).where(eq(adminAuditLog.targetId, id)).orderBy(adminAuditLog.id);

let dayOffset = 0;
async function book(categoryId: string) {
  const day = new Date(Date.UTC(2032, 5, 1 + dayOffset++, 3, 0));
  return createBooking(
    customer,
    { categoryId, addressId: customer.addressId, scheduledDate: day.toISOString().slice(0, 10), timeSlot: "15_18", issueTags: ["Not working"] },
    { now: day },
  );
}

beforeAll(async () => {
  await seedCatalog(db);
  await db.delete(serviceCategories).where(like(serviceCategories.slug, "test-p2t11-%"));
  admin = await createTestUser("admin");
  const c = await createTestUser("customer");
  created.push(admin.userId, c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 3, Main Road", area: "Ulao", city: "Begusarai", pincode: "851134", lat: 25.4182, lng: 86.1272 });
  customer = { ...c, addressId: address.id };
});

afterAll(async () => {
  const ids = (await db.select({ id: serviceCategories.id }).from(serviceCategories).where(like(serviceCategories.slug, "test-p2t11-%"))).map((r) => r.id);
  await deleteTestUsers(created); // their bookings go first
  if (ids.length) {
    await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, ids));
    await db.delete(serviceCategories).where(inArray(serviceCategories.id, ids));
  }
  await closeDb();
});

describe("service edits", () => {
  it("audit keeps only the changed fields, old and new; saving unchanged values writes nothing", async () => {
    const c = await createCategory(admin, draft);
    const [create] = await auditOf(c.id);
    expect(create).toMatchObject({ action: "category.create", adminId: admin.userId });
    expect((create!.payload as { after: { slug: string } }).after.slug).toBe(draft.slug);

    await updateCategory(admin, c.id, { inspectionFeePaise: 24900, nameEn: draft.nameEn, isFeatured: true, featuredLabelEn: "Diwali offer" });
    const rows = await auditOf(c.id);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.action).toBe("category.update");
    expect(rows[1]!.payload).toEqual({
      before: { inspectionFeePaise: draft.inspectionFeePaise, isFeatured: false, featuredLabelEn: null },
      after: { inspectionFeePaise: 24900, isFeatured: true, featuredLabelEn: "Diwali offer" },
    });

    // The whole form saved again with no change: no write, no audit row.
    const same = serviceFormToCategory(serviceForm.parse(categoryToServiceForm(await getCategoryForAdmin(admin, c.id))));
    await updateCategory(admin, c.id, same);
    expect(await auditOf(c.id)).toHaveLength(2);
  });

  it("a slug already in use is SLUG_TAKEN; unknown id is NOT_FOUND; customers are refused", async () => {
    await rejects(createCategory(admin, { ...draft, slug: "ac-repair" }), "SLUG_TAKEN");
    await rejects(updateCategory(admin, "00000000-0000-7000-8000-000000000000", { sortOrder: 1 }), "NOT_FOUND");
    await rejects(getCategoryForAdmin(customer, "x"), "FORBIDDEN");
  });

  it("existing bookings keep the fee they were booked at; new bookings get the new fee", async () => {
    const c = await createCategory(admin, { ...draft, slug: "test-p2t11-fee", inspectionFeePaise: 19900 });
    const before = await book(c.id);
    await updateCategory(admin, c.id, { inspectionFeePaise: 29900 });
    const after = await book(c.id);
    const fees = await db
      .select({ id: bookings.id, fee: bookings.inspectionFeePaise, due: bookings.totalDuePaise })
      .from(bookings)
      .where(inArray(bookings.id, [before.id, after.id]));
    const byId = Object.fromEntries(fees.map((f) => [f.id, f]));
    expect(byId[before.id]).toMatchObject({ fee: 19900, due: 19900 });
    expect(byId[after.id]).toMatchObject({ fee: 29900, due: 29900 });
  });

  it("rate card edits keep the keys of existing rows", async () => {
    const c = await createCategory(admin, { ...draft, slug: "test-p2t11-rates" });
    const form = categoryToServiceForm(c);
    const firstKey = c.rateCard[0]!.key;
    form.rateCard = [{ en: "Chimney deep clean", hi: "चिमनी गहरी सफ़ाई", kind: "labour", minRupees: 499, maxRupees: 799 }, { ...form.rateCard[0]!, en: "Renamed row" }];
    const saved = await updateCategory(admin, c.id, serviceFormToCategory(serviceForm.parse(form)));
    expect(saved.rateCard.map((r) => r.key)).toEqual(["chimney_deep_clean", firstKey]);
    expect(saved.rateCard[0]).toMatchObject({ min_paise: 49900, max_paise: 79900 });
    expect(saved.rateCard[1]!.en).toBe("Renamed row");
  });
});
