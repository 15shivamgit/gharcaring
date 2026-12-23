import { beforeEach, describe, expect, it, vi } from "vitest";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";
import { AppError } from "@/lib/errors";

// P9-T01: the coupon form's action validates, saves through the service, refreshes, answers codes.

const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ saveCoupon: vi.fn() }));
vi.mock("@/lib/services/coupons", () => service);
const { saveCouponAction } = await import("./admin-coupons");

const error = vi.spyOn(console, "error").mockImplementation(() => {});
const actor = expect.objectContaining({ userId: "u1" });
const form = { code: "save50", kind: "flat", amountRupees: "50", percent: "", maxRupees: "" };

beforeEach(() => {
  vi.clearAllMocks();
  auth.getSession.mockResolvedValue({ actor: { userId: "u1", role: "admin", staff: { role: "ops_manager", cities: [], permissions: ROLE_PERMISSIONS.ops_manager } } });
});

describe("saveCouponAction", () => {
  it("creates or updates", async () => {
    service.saveCoupon.mockResolvedValue({ id: "c1" });
    expect(await saveCouponAction(null, form)).toEqual({ ok: true, id: "c1" });
    expect(service.saveCoupon).toHaveBeenLastCalledWith(actor, null, expect.objectContaining({ code: "SAVE50", value: 5_000 }));
    await saveCouponAction("c1", form);
    expect(service.saveCoupon).toHaveBeenLastCalledWith(actor, "c1", expect.anything());
    expect(cache.refresh).toHaveBeenCalledTimes(2);
  });

  it("bad fields, refusals and crashes", async () => {
    expect(await saveCouponAction(null, { ...form, code: "x", amountRupees: "" })).toEqual({ ok: false, code: "VALIDATION", fields: ["code", "amountRupees"] });
    service.saveCoupon.mockRejectedValueOnce(new AppError("COUPON_CODE_TAKEN"));
    expect(await saveCouponAction(null, form)).toEqual({ ok: false, code: "COUPON_CODE_TAKEN", fields: ["code"] });
    service.saveCoupon.mockRejectedValueOnce(new AppError("VALIDATION", "categoryIds"));
    expect(await saveCouponAction(null, form)).toEqual({ ok: false, code: "VALIDATION", fields: ["categoryIds"] });
    service.saveCoupon.mockRejectedValueOnce(new AppError("NOT_FOUND"));
    expect(await saveCouponAction("c9", form)).toEqual({ ok: false, code: "NOT_FOUND", fields: undefined });
    service.saveCoupon.mockRejectedValueOnce(new Error("db down"));
    expect(await saveCouponAction(null, form)).toEqual({ ok: false, code: "VALIDATION" });
    expect(error).toHaveBeenCalled();
  });

  it("staff without coupon.manage are refused", async () => {
    auth.getSession.mockResolvedValue({ actor: { userId: "u2", role: "admin", staff: { role: "ops_agent", cities: [], permissions: ROLE_PERMISSIONS.ops_agent } } });
    expect(await saveCouponAction(null, form)).toEqual({ ok: false, code: "FORBIDDEN" });
    expect(service.saveCoupon).not.toHaveBeenCalled();
  });
});
