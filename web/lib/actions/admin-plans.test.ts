import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// P9-T07: the plan form's action validates, saves through the service, refreshes, answers codes.

const cache = vi.hoisted(() => ({ refresh: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/lib/plans/cached", () => ({ PLANS_TAG: "plans" }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ savePlan: vi.fn(), sellPlan: vi.fn() }));
vi.mock("@/lib/services/plans", () => service);
vi.mock("@/lib/services/plan-purchases", () => service);
const { savePlanAction, sellPlanAction } = await import("./admin-plans");

const error = vi.spyOn(console, "error").mockImplementation(() => {});
const actor = expect.objectContaining({ userId: "u1" });
const form = { nameEn: "AC Care", nameHi: "AC केयर", categoryId: "0190a0b0-0000-7000-8000-000000000001", visits: "2", months: "12", priceRupees: "349", payRupees: "150" };

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "ops_manager", cities: [], permissions: ROLE_PERMISSIONS.ops_manager } } });
});

describe("savePlanAction", () => {
  it("creates or updates", async () => {
    service.savePlan.mockResolvedValue({ id: "p1" });
    expect(await savePlanAction(null, form)).toEqual({ ok: true, id: "p1" });
    expect(service.savePlan).toHaveBeenLastCalledWith(actor, null, expect.objectContaining({ pricePaise: 34_900, technicianPayPaise: 15_000 }));
    await savePlanAction("p1", form);
    expect(service.savePlan).toHaveBeenLastCalledWith(actor, "p1", expect.anything());
    expect(cache.refresh).toHaveBeenCalledTimes(2);
    expect(cache.updateTag).toHaveBeenCalledWith("plans");
  });

  it("bad fields, refusals and crashes", async () => {
    expect(await savePlanAction(null, { ...form, nameEn: "x", visits: "0" })).toEqual({ ok: false, code: "VALIDATION", fields: ["nameEn", "visits"] });
    service.savePlan.mockRejectedValueOnce(new AppError("PLAN_MARGIN"));
    expect(await savePlanAction(null, form)).toEqual({ ok: false, code: "PLAN_MARGIN", fields: ["payRupees"] });
    service.savePlan.mockRejectedValueOnce(new AppError("VALIDATION", "categoryId"));
    expect(await savePlanAction(null, form)).toEqual({ ok: false, code: "VALIDATION", fields: ["categoryId"] });
    service.savePlan.mockRejectedValueOnce(new AppError("NOT_FOUND"));
    expect(await savePlanAction("p9", form)).toEqual({ ok: false, code: "NOT_FOUND", fields: undefined });
    service.savePlan.mockRejectedValueOnce(new Error("db down"));
    expect(await savePlanAction(null, form)).toEqual({ ok: false, code: "VALIDATION" });
    expect(error).toHaveBeenCalled();
  });

  it("staff without plan.manage are refused", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "finance", cities: [], permissions: ROLE_PERMISSIONS.finance } } });
    expect(await savePlanAction(null, form)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(service.savePlan).not.toHaveBeenCalled();
  });
});

describe("sellPlanAction (P9-T08)", () => {
  it("sells through the service, refreshes, answers codes", async () => {
    service.sellPlan.mockResolvedValue({ id: "cp1" });
    const sale = { planId: "p1", addressId: "a1", method: "cash" };
    expect(await sellPlanAction("c1", sale)).toEqual({ ok: true, id: "cp1" });
    expect(service.sellPlan).toHaveBeenCalledWith(actor, "c1", sale);
    expect(cache.refresh).toHaveBeenCalledOnce();
    await sellPlanAction(5, sale);
    expect(service.sellPlan).toHaveBeenLastCalledWith(actor, "", sale);
    service.sellPlan.mockRejectedValueOnce(new AppError("PLAN_ACTIVE"));
    expect(await sellPlanAction("c1", sale)).toEqual({ ok: false, code: "PLAN_ACTIVE" });
    service.sellPlan.mockRejectedValueOnce(new Error("db down"));
    expect(await sellPlanAction("c1", sale)).toEqual({ ok: false, code: "generic" });
  });
});
