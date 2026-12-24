import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, plans, serviceCategories } from "@/lib/db/schema";
import { getPlanForAdmin, listPlanServices, listPlansForAdmin } from "@/lib/data/plans";
import { savePlan } from "@/lib/services/plans";
import type { PlanValues } from "@/lib/validation/plans";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, deleteTestUsers } from "./helpers";

// P9-T07 (06 §18.1, ADR-041): Admin → Plans — saved by staff with plan.manage, one repair service,
// the technician pay for all visits within the price, every save audited. The seeded plans stay.

const db = requireDb();
const created: string[] = [];
const mine: string[] = [];
const TAG = uuidv7().replace(/-/g, "").slice(-6);

let acId: string;
let scrapId: string;
let manager: Actor;
let agent: Actor;

async function rejects(p: Promise<unknown>, want: ErrorCode) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === want);
}

const values = (over: Partial<PlanValues> = {}): PlanValues => ({
  nameEn: `Test plan ${TAG}`,
  nameHi: `टेस्ट प्लान ${TAG}`,
  summaryEn: "",
  summaryHi: "",
  categoryId: acId,
  visits: 2,
  months: 12,
  pricePaise: 34_900,
  technicianPayPaise: 15_000,
  sortOrder: 900,
  active: false,
  ...over,
});

beforeAll(async () => {
  await seedCatalog(db);
  const cats = await db.select({ id: serviceCategories.id, slug: serviceCategories.slug }).from(serviceCategories).where(inArray(serviceCategories.slug, ["ac-repair", "scrap-pickup"]));
  acId = cats.find((c) => c.slug === "ac-repair")!.id;
  scrapId = cats.find((c) => c.slug === "scrap-pickup")!.id;
  manager = await createTestStaff("ops_manager");
  agent = await createTestStaff("ops_agent");
  created.push(manager.userId, agent.userId);
});

afterAll(async () => {
  if (mine.length) {
    await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, mine));
    await db.delete(plans).where(inArray(plans.id, mine));
  }
  await deleteTestUsers(created);
  await closeDb();
});

describe("Admin → Plans (savePlan + reads)", () => {
  it("creates and updates, audited; the seeded draft plans are there and off", async () => {
    const { id } = await savePlan(manager, null, values({ summaryEn: "Two services" }));
    mine.push(id);
    let row = await getPlanForAdmin(manager, id);
    expect(row).toMatchObject({ categoryId: acId, visits: 2, months: 12, pricePaise: 34_900, technicianPayPaise: 15_000, active: false, createdBy: manager.userId, summaryEn: "Two services" });

    await savePlan(manager, id, values({ visits: 3, pricePaise: 49_900, technicianPayPaise: 16_600, active: true }));
    row = await getPlanForAdmin(manager, id);
    expect(row).toMatchObject({ visits: 3, pricePaise: 49_900, technicianPayPaise: 16_600, active: true });

    const audit = await db.select({ action: adminAuditLog.action, payload: adminAuditLog.payload }).from(adminAuditLog).where(eq(adminAuditLog.targetId, id));
    expect(audit.map((a) => a.action).sort()).toEqual(["plan.create", "plan.update"]);

    const list = await listPlansForAdmin(manager);
    const listed = list.find((r) => r.plan.id === id)!;
    expect(listed.serviceEn.length).toBeGreaterThan(0);
    expect(listed.plan.nameEn).toBe(`Test plan ${TAG}`);
    const seeded = list.filter((r) => r.plan.nameEn === "AC Care" || r.plan.nameEn === "RO Care");
    expect(seeded).toHaveLength(2);
    // Order: sort order, then name.
    const orders = list.map((r) => r.plan.sortOrder);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));

    const services = await listPlanServices(manager);
    expect(services.some((s) => s.id === acId)).toBe(true);
    expect(services.some((s) => s.id === scrapId)).toBe(false);
  });

  it("refuses: no permission, a losing margin, a non-repair service, an unknown plan", async () => {
    await rejects(savePlan(agent, null, values()), "FORBIDDEN");
    await rejects(listPlansForAdmin(agent), "FORBIDDEN");
    await rejects(getPlanForAdmin(agent, uuidv7()), "FORBIDDEN");
    await rejects(listPlanServices(agent), "FORBIDDEN");
    await rejects(savePlan(manager, null, values({ visits: 3, pricePaise: 30_000, technicianPayPaise: 10_001 })), "PLAN_MARGIN");
    await rejects(savePlan(manager, null, values({ categoryId: scrapId })), "VALIDATION");
    await rejects(savePlan(manager, null, values({ categoryId: uuidv7() })), "VALIDATION");
    await rejects(savePlan(manager, uuidv7(), values()), "NOT_FOUND");
    await rejects(getPlanForAdmin(manager, uuidv7()), "NOT_FOUND");
    await rejects(getPlanForAdmin(manager, "nope"), "NOT_FOUND");
    // Exactly break-even is fine.
    const { id } = await savePlan(manager, null, values({ nameEn: `Even ${TAG}`, visits: 2, pricePaise: 30_000, technicianPayPaise: 15_000 }));
    mine.push(id);
    expect((await getPlanForAdmin(manager, id)).pricePaise).toBe(30_000);
  });
});
