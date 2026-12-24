import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { like } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { serviceCategories } from "@/lib/db/schema";
import {
  createCategory,
  getActiveCategoryBySlug,
  listActiveCategories,
  listAllCategories,
  updateCategory,
} from "@/lib/data/catalog";
import { isServiceable, listActiveAreas } from "@/lib/data/areas";
import { getAllSettings, getSetting, setSetting } from "@/lib/data/settings";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { SEED_CATEGORIES, seedCatalog } from "@/db/seed/catalog";
import { createTestUser, deleteTestUsers } from "./helpers";

// P2-T01: catalog, areas, settings + seed (03-data-model §3a).

const db = requireDb();
const created: string[] = [];
let customer: Actor;
let admin: Actor;

async function expectCode(promise: Promise<unknown>, code: AppError["code"]) {
  await expect(promise).rejects.toSatisfy((e: unknown) => e instanceof AppError && e.code === code);
}

const draft = {
  ...SEED_CATEGORIES[0]!,
  slug: "test-chimney-repair",
  nameEn: "Chimney Repair",
  nameHi: "चिमनी रिपेयर",
  sortOrder: 999,
};

beforeAll(async () => {
  await seedCatalog(db); // idempotent: CI starts empty, dev already has it
  customer = await createTestUser("customer");
  admin = await createTestUser("admin");
  created.push(customer.userId, admin.userId);
});

afterAll(async () => {
  await db.delete(serviceCategories).where(like(serviceCategories.slug, "test-%"));
  await setSetting(admin, "warranty_days", 30);
  await deleteTestUsers(created);
  await closeDb();
});

describe("seed", () => {
  it("gives the active services with hi/en text, issues and a rate card; scrap pickup starts switched off", async () => {
    const active = await listActiveCategories();
    const slugs = active.map((c) => c.slug);
    for (const seed of SEED_CATEGORIES) {
      if (seed.isActive === false) expect(slugs).not.toContain(seed.slug);
      else expect(slugs).toContain(seed.slug);
    }
    expect(SEED_CATEGORIES.find((s) => s.slug === "scrap-pickup")).toMatchObject({ kind: "scrap", isActive: false, inspectionFeePaise: 0 });

    for (const c of active.filter((c) => !c.slug.startsWith("test-") && c.kind === "repair")) {
      expect(c.nameHi).toBeTruthy();
      expect(c.commonIssues.length).toBeGreaterThanOrEqual(4);
      expect(c.rateCard.length).toBeGreaterThanOrEqual(4);
      expect(c.rateCard.length).toBeLessThanOrEqual(8);
      for (const item of c.rateCard) expect(item.max_paise).toBeGreaterThanOrEqual(item.min_paise);
    }
  });

  it("running it again adds nothing", async () => {
    expect(await seedCatalog(db)).toEqual({ categories: 0, areas: 0, settings: 0, plans: 0 });
  });
});

describe("catalog access", () => {
  it("a signed-out visitor can read active categories (no actor needed)", async () => {
    const ac = await getActiveCategoryBySlug("ac-repair");
    expect(ac?.inspectionFeePaise).toBe(19900);
    expect(ac?.rateCard.some((i) => i.key === "gas_refill")).toBe(true);
    expect(await getActiveCategoryBySlug("does-not-exist")).toBeNull();
  });

  it("a customer can't write or list inactive categories", async () => {
    await expectCode(createCategory(customer, draft), "FORBIDDEN");
    const [ac] = await listActiveCategories();
    await expectCode(updateCategory(customer, ac!.id, { inspectionFeePaise: 1 }), "FORBIDDEN");
    await expectCode(listAllCategories(customer), "FORBIDDEN");
  });

  it("admin creates (validated), deactivates; inactive is hidden from the public", async () => {
    await expectCode(createCategory(admin, { ...draft, slug: "Bad Slug" }), "VALIDATION");
    const badCard = [{ key: "x1", en: "X", hi: "X", kind: "part", min_paise: 500, max_paise: 100 }];
    await expectCode(createCategory(admin, { ...draft, rateCard: badCard }), "VALIDATION");

    const c = await createCategory(admin, draft);
    expect((await getActiveCategoryBySlug(draft.slug))?.id).toBe(c.id);

    await updateCategory(admin, c.id, { isActive: false });
    expect(await getActiveCategoryBySlug(draft.slug)).toBeNull();
    expect((await listAllCategories(admin)).some((x) => x.id === c.id)).toBe(true);
    await expectCode(updateCategory(admin, c.id, { role: "x" }), "VALIDATION");
  });
});

describe("service areas", () => {
  it("only Begusarai is active; isServiceable uses the active circles", async () => {
    const areas = await listActiveAreas();
    expect(areas.map((a) => a.city)).toContain("Begusarai");
    expect(areas.map((a) => a.city)).not.toContain("Patna");
    expect(await isServiceable(25.42, 86.13)).toBe(true); // Begusarai town
    expect(await isServiceable(25.5941, 85.1376)).toBe(false); // Patna (inactive)
    expect(await isServiceable(Number.NaN, 86)).toBe(false);
  });
});

describe("settings", () => {
  it("defaults are seeded (warranty_days: 30)", async () => {
    expect(await getSetting("warranty_days")).toBe(30);
    expect((await getAllSettings()).slots_enabled).toEqual(["09_12", "12_15", "15_18"]);
  });

  it("only admin writes, and only valid values for known keys", async () => {
    await expectCode(setSetting(customer, "warranty_days", 60), "FORBIDDEN");
    await expectCode(setSetting(admin, "warranty_days", "sixty"), "VALIDATION");
    await expectCode(setSetting(admin, "made_up_key", 1), "VALIDATION");
    await setSetting(admin, "warranty_days", 45);
    expect(await getSetting("warranty_days")).toBe(45);
  });
});
