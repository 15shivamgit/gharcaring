import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";

// P9-T08: the customer's buy-a-plan actions attach the session, pass ids only, and answer codes.

const cache = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/cache", () => cache);
const auth = vi.hoisted(() => ({ getActiveSession: vi.fn() }));
vi.mock("@/lib/auth/session", () => auth);
const service = vi.hoisted(() => ({ startPlanPurchase: vi.fn(), confirmPlanPurchase: vi.fn() }));
vi.mock("@/lib/services/plan-purchases", () => service);
const { confirmPlanPurchaseAction, startPlanPurchaseAction } = await import("./plans");

const error = vi.spyOn(console, "error").mockImplementation(() => {});
const actor = { userId: "u1", role: "customer" };

beforeEach(() => {
  vi.clearAllMocks();
  auth.getActiveSession.mockResolvedValue({ actor });
});

describe("plan purchase actions", () => {
  it("start: ids to the service; the answer as data", async () => {
    service.startPlanPurchase.mockResolvedValue({ orderId: "order_x" });
    expect(await startPlanPurchaseAction("p1", "a1")).toEqual({ ok: true, data: { orderId: "order_x" } });
    expect(service.startPlanPurchase).toHaveBeenCalledWith(actor, { planId: "p1", addressId: "a1" });
  });

  it("confirm: Checkout's fields to the service, then a refresh", async () => {
    service.confirmPlanPurchase.mockResolvedValue({ id: "cp1", repeat: false, refundDue: false });
    const answer = { razorpay_order_id: "order_x", razorpay_payment_id: "pay_y", razorpay_signature: "s" };
    expect(await confirmPlanPurchaseAction("cp1", answer)).toEqual({ ok: true, data: { id: "cp1", repeat: false, refundDue: false } });
    expect(service.confirmPlanPurchase).toHaveBeenCalledWith(actor, "cp1", { orderId: "order_x", paymentId: "pay_y", signature: "s" });
    expect(cache.refresh).toHaveBeenCalledOnce();
    await confirmPlanPurchaseAction(7, null);
    expect(service.confirmPlanPurchase).toHaveBeenLastCalledWith(actor, "", { orderId: undefined, paymentId: undefined, signature: undefined });
  });

  it("signed out, refusals and crashes", async () => {
    auth.getActiveSession.mockResolvedValueOnce(null);
    expect(await startPlanPurchaseAction("p1", "a1")).toEqual({ ok: false, code: "UNAUTHENTICATED" });
    service.startPlanPurchase.mockRejectedValueOnce(new AppError("PLAN_ACTIVE"));
    expect(await startPlanPurchaseAction("p1", "a1")).toEqual({ ok: false, code: "PLAN_ACTIVE" });
    service.confirmPlanPurchase.mockRejectedValueOnce(new Error("db down"));
    expect(await confirmPlanPurchaseAction("cp1", {})).toEqual({ ok: false, code: "generic" });
    service.confirmPlanPurchase.mockRejectedValueOnce("odd");
    expect(await confirmPlanPurchaseAction("cp1", {})).toEqual({ ok: false, code: "generic" });
    expect(cache.refresh).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(2);
  });
});
