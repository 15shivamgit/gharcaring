import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, customerPlans, notifications, plans, profiles } from "@/lib/db/schema";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { createAddress } from "@/lib/data/addresses";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { planTotalsForAdmin } from "@/lib/data/plans";
import { savePlan } from "@/lib/services/plans";
import { sellPlan } from "@/lib/services/plan-purchases";
import { runPlanReminders } from "@/lib/services/plan-reminders";
import { planDay } from "@/lib/plans/view";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P9-T10 (06 §18.4): the daily plan-reminders cron — expiry, "ends soon", the due visit — and the
// Admin → Plans totals.

const db = requireDb();
const created: string[] = [];
const planIds: string[] = [];
const TAG = uuidv7().replace(/-/g, "").slice(-6).toUpperCase();
const TODAY = todayIST();

let acId: string;
let onSale: string;
let offSale: string;
let agent: Actor;
let manager: Actor;

async function newPlan(active: boolean) {
  const { id } = await savePlan(manager, null, {
    nameEn: `Care ${TAG} ${active ? "on" : "off"}`,
    nameHi: `केयर ${TAG}`,
    summaryEn: "",
    summaryHi: "",
    categoryId: acId,
    visits: 2,
    months: 12,
    pricePaise: 34_900,
    technicianPayPaise: 15_000,
    sortOrder: 900,
    active: true,
  });
  planIds.push(id);
  return id;
}

/** A customer with one plan sold by phone, then its dates and counters set as given. */
async function bought(set: Partial<typeof customerPlans.$inferInsert> = {}, planId = onSale) {
  const user = await createTestUser("customer");
  created.push(user.userId);
  const home = await createAddress(user, { label: "Home", line1: "Ward 7", area: "Ulao", city: "Begusarai", pincode: "851134", lat: 25.4182, lng: 86.1272 });
  const { id } = await sellPlan(agent, user.userId, { planId, addressId: home.id, method: "cash" });
  if (Object.keys(set).length) await db.update(customerPlans).set(set).where(eq(customerPlans.id, id));
  return { userId: user.userId, cp: id, home: home.id };
}

const row = async (cp: string) => (await db.select().from(customerPlans).where(eq(customerPlans.id, cp)))[0]!;
const told = (userId: string) => db.select().from(notifications).where(eq(notifications.userId, userId));
/** Dates for a plan that started `daysAgo` days ago and runs a year. */
const started = (daysAgo: number) => ({ startsOn: addDays(TODAY, -daysAgo), endsOn: addDays(TODAY, 365 - daysAgo) });

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  manager = await createTestStaff("ops_manager");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  created.push(manager.userId, agent.userId);
  onSale = await newPlan(true);
  offSale = await newPlan(true); // sold while on, switched off below
});

afterAll(async () => {
  await deleteTestUsers(created);
  await db.delete(customerPlans).where(inArray(customerPlans.planId, planIds));
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, planIds));
  await db.delete(plans).where(inArray(plans.id, planIds));
  await closeDb();
});

describe("expiry", () => {
  it("an active plan past its last day expires; the customer is told only while the plan is on sale; once", async () => {
    const a = await bought({ startsOn: addDays(TODAY, -366), endsOn: addDays(TODAY, -1), visitsUsed: 1 });
    const off = await bought({ startsOn: addDays(TODAY, -366), endsOn: addDays(TODAY, -1) }, offSale);
    await db.update(plans).set({ active: false }).where(eq(plans.id, offSale));
    const lastDay = await bought({ startsOn: addDays(TODAY, -365), endsOn: TODAY, endRemindedAt: new Date() });

    const first = await runPlanReminders();
    expect(first.expired).toBeGreaterThanOrEqual(2);
    expect(await row(a.cp)).toMatchObject({ status: "expired", visitsUsed: 1 });
    expect(await row(off.cp)).toMatchObject({ status: "expired" });
    expect((await row(lastDay.cp)).status).toBe("active"); // still its last day
    const [ended] = await told(a.userId);
    expect(ended).toMatchObject({ type: "plan_ended", bookingId: null, titleKey: "notifications.plan_ended.title" });
    expect(ended!.params).toMatchObject({ customerPlanId: a.cp, plan_en: `Care ${TAG} on`, left: 1, visits: 2, ends_en: planDay(addDays(TODAY, -1), "en"), service_en: "AC Repair" });
    expect(await told(off.userId)).toEqual([]);

    await runPlanReminders();
    expect(await told(a.userId)).toHaveLength(1);
  });

  it("no \"has ended\" when the customer already bought it again for that home (before the cron ran)", async () => {
    const old = await bought({ startsOn: addDays(TODAY, -366), endsOn: addDays(TODAY, -1) });
    const again = await sellPlan(agent, old.userId, { planId: onSale, addressId: old.home, method: "cash" });
    await runPlanReminders();
    expect((await row(old.cp)).status).toBe("expired");
    expect((await row(again.id)).status).toBe("active");
    expect(await told(old.userId)).toEqual([]);
  });
});

describe("ends soon", () => {
  it("15 days before the last day, once; not 16", async () => {
    const soon = await bought({ startsOn: addDays(TODAY, -355), endsOn: addDays(TODAY, 10), visitsUsed: 1 });
    const notYet = await bought({ startsOn: addDays(TODAY, -349), endsOn: addDays(TODAY, 16) });
    const now = new Date();
    await runPlanReminders({ now });
    const [ending] = await told(soon.userId);
    expect(ending).toMatchObject({ type: "plan_ending" });
    expect(ending!.params).toMatchObject({ customerPlanId: soon.cp, left: 1, ends_en: planDay(addDays(TODAY, 10), "en") });
    expect((await row(soon.cp)).endRemindedAt).toEqual(now);
    expect((await row(notYet.cp)).endRemindedAt).toBeNull();
    // 16 days out: a visit reminder may go, never "ends soon".
    expect((await told(notYet.userId)).map((n) => n.type)).not.toContain("plan_ending");

    await runPlanReminders();
    expect(await told(soon.userId)).toHaveLength(1);
  });
});

describe("visit due", () => {
  it("a week in with no visit booked: reminded once; a booked visit is marked without a message", async () => {
    const early = await bought(started(6));
    const due = await bought(started(8));
    const booked = await bought({ ...started(8), visitsUsed: 1 });
    await runPlanReminders();
    expect(await told(early.userId)).toEqual([]);
    expect((await row(early.cp)).visitRemindersSent).toBe(0);
    const [n] = await told(due.userId);
    expect(n).toMatchObject({ type: "plan_visit_due" });
    expect(n!.params).toMatchObject({ customerPlanId: due.cp, left: 2, visits: 2 });
    expect((await row(due.cp)).visitRemindersSent).toBe(1);
    expect(await told(booked.userId)).toEqual([]);
    expect((await row(booked.cp)).visitRemindersSent).toBe(1);

    await runPlanReminders();
    expect(await told(due.userId)).toHaveLength(1);
  });

  it("half-way through, the second visit; a customer who ignored the first gets one message", async () => {
    const second = await bought({ ...started(190), visitsUsed: 1, visitRemindersSent: 1 });
    const ignored = await bought(started(190));
    const allUsed = await bought({ ...started(190), visitsUsed: 2, visitRemindersSent: 1 });
    await runPlanReminders();
    expect((await told(second.userId)).map((n) => n.type)).toEqual(["plan_visit_due"]);
    expect((await row(second.cp)).visitRemindersSent).toBe(2);
    expect(await told(ignored.userId)).toHaveLength(1);
    expect((await row(ignored.cp)).visitRemindersSent).toBe(2);
    expect(await told(allUsed.userId)).toEqual([]);
    expect((await row(allUsed.cp)).visitRemindersSent).toBe(1); // nothing left to remind: left alone
  });

  it("a blocked or deleted customer gets nothing and the reminder waits; their plan still expires", async () => {
    const blocked = await bought(started(8));
    await db.update(profiles).set({ isBlocked: true }).where(eq(profiles.id, blocked.userId));
    const gone = await bought({ startsOn: addDays(TODAY, -366), endsOn: addDays(TODAY, -1) });
    await db.update(profiles).set({ deletedAt: new Date() }).where(eq(profiles.id, gone.userId));
    await runPlanReminders();
    expect(await told(blocked.userId)).toEqual([]);
    expect((await row(blocked.cp)).visitRemindersSent).toBe(0);
    expect((await row(gone.cp)).status).toBe("expired");
    expect(await told(gone.userId)).toEqual([]);

    await db.update(profiles).set({ isBlocked: false }).where(eq(profiles.id, blocked.userId));
    await runPlanReminders();
    expect((await told(blocked.userId)).map((n) => n.type)).toEqual(["plan_visit_due"]);
  });
});

describe("running it", () => {
  it("two runs at once send one message each plan", async () => {
    const due = await bought(started(8));
    const soon = await bought({ startsOn: addDays(TODAY, -355), endsOn: addDays(TODAY, 10) });
    await Promise.all([runPlanReminders(), runPlanReminders()]);
    expect(await told(due.userId)).toHaveLength(1);
    expect(await told(soon.userId)).toHaveLength(1);
  });

  it("past its time budget it stops and leaves the rest for the next run", async () => {
    const due = await bought(started(8));
    expect(await runPlanReminders({ budgetMs: 0 })).toEqual({ expired: 0, ending: 0, due: 0 });
    expect(await told(due.userId)).toEqual([]);
  });
});

describe("Admin → Plans totals", () => {
  it("sold, active now, revenue and refund due per plan; staff without plan.manage are refused", async () => {
    const plan = await newPlan(true);
    await bought({}, plan);
    await bought({ ...started(400), status: "expired" }, plan);
    await bought({ status: "cancelled", paidAt: new Date() }, plan); // refund due
    await bought({ ...started(400) }, plan); // active but past its last day
    expect((await planTotalsForAdmin(manager))[plan]).toEqual({ sold: 3, active: 1, revenuePaise: 3 * 34_900, refundDue: 1 });
    await expect(planTotalsForAdmin(agent)).rejects.toSatisfy((e) => e instanceof AppError && e.code === "FORBIDDEN");
  });
});

// The notifications are deleted with the users (helpers); make sure nothing for another type slipped in.
it("only plan notifications were written", async () => {
  const rows = await db.select({ type: notifications.type }).from(notifications).where(and(inArray(notifications.userId, created)));
  expect(new Set(rows.map((r) => r.type))).toEqual(new Set(["plan_ended", "plan_ending", "plan_visit_due"]));
});
