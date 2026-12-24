import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { CheckoutOptions } from "@/lib/payments/checkout-client";
import { BuyPlan } from "./buy-plan";

// P9-T08 (06 §18.2): buy a plan — pick the home, the server's order, Checkout, the server's check.

type Result = { ok: true; data: unknown } | { ok: false; code: string };
const actions = vi.hoisted(() => ({
  startPlanPurchaseAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, data: {} })),
  confirmPlanPurchaseAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, data: { id: "cp1", repeat: false } })),
}));
vi.mock("@/lib/actions/plans", () => actions);
const checkout = vi.hoisted(() => ({ options: null as CheckoutOptions | null, open: vi.fn(), failed: null as null | ((r: unknown) => void), load: vi.fn() }));
vi.mock("@/lib/payments/checkout-client", () => ({ checkoutColor: () => "#123b69", loadCheckout: checkout.load }));
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const net = vi.hoisted(() => ({ offline: false }));
vi.mock("next/offline", () => ({ useOffline: () => net.offline }));

const t = en.plans;
const START = { keyId: "rzp_test_AbCdEf123456", orderId: "order_IEIaMR65cu6nz3", amountPaise: 34_900, currency: "INR", customerPlanId: "cp1", receiptNo: "GCP-0ABC12EF", name: "", phone: "+919876543210" };
const SUCCESS = { razorpay_order_id: START.orderId, razorpay_payment_id: "pay_IH4NVgf4Dreq1l", razorpay_signature: "a".repeat(64) };
const HOMES = [
  { id: "a1", label: "Home", line: "Ward 7, Ulao, Begusarai" },
  { id: "a2", label: "Shop", line: "Main Road, Begusarai" },
];

class FakeCheckout {
  constructor(options: CheckoutOptions) {
    checkout.options = options;
  }
  open() {
    checkout.open();
  }
  on(_event: string, callback: (r: unknown) => void) {
    checkout.failed = callback;
  }
}

const view = (addresses = HOMES) => render(<BuyPlan planId="p1" planName="AC Care" amount="₹349" addresses={addresses} locale="en" t={t} te={en.errors} />);
const button = () => screen.getByTestId("buy-plan-pay");
const tap = () => act(async () => void fireEvent.click(button()));

beforeEach(() => {
  vi.clearAllMocks();
  checkout.options = null;
  checkout.failed = null;
  checkout.load.mockResolvedValue(FakeCheckout);
  actions.startPlanPurchaseAction.mockResolvedValue({ ok: true, data: START });
  actions.confirmPlanPurchaseAction.mockResolvedValue({ ok: true, data: { id: "cp1", repeat: false } });
  net.offline = false;
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("BuyPlan", () => {
  it("the first home is picked; another can be; pays the server's order and opens the receipt", async () => {
    view();
    expect(button()).toHaveTextContent("Pay ₹349");
    expect(screen.getByLabelText(/^Home/)).toBeChecked();
    fireEvent.click(screen.getByLabelText(/^Shop/));
    await tap();
    expect(actions.startPlanPurchaseAction).toHaveBeenCalledWith("p1", "a2");
    expect(checkout.options).toMatchObject({ key: START.keyId, amount: 34_900, order_id: START.orderId, description: "AC Care · GCP-0ABC12EF", prefill: { name: undefined, contact: START.phone } });
    expect(button()).toBeDisabled();
    await act(async () => checkout.options!.handler(SUCCESS));
    expect(actions.confirmPlanPurchaseAction).toHaveBeenCalledWith("cp1", SUCCESS);
    expect(router.replace).toHaveBeenCalledWith("/en/app/plans/cp1?bought=1");
  });

  it("closed without paying, a failed try, the server's refusals, no connection", async () => {
    view();
    await tap();
    act(() => checkout.failed!({}));
    expect(screen.getByText(t.payFailed)).toBeInTheDocument();
    act(() => checkout.options!.modal!.ondismiss!());
    expect(button()).toBeEnabled();

    actions.startPlanPurchaseAction.mockResolvedValueOnce({ ok: false, code: "PAYMENTS_OFF" });
    await tap();
    expect(screen.getByText(t.paymentsOff)).toBeInTheDocument();
    actions.startPlanPurchaseAction.mockResolvedValueOnce({ ok: false, code: "PLAN_ACTIVE" });
    await tap();
    expect(screen.getByText(en.errors.PLAN_ACTIVE)).toBeInTheDocument();
    actions.startPlanPurchaseAction.mockResolvedValueOnce({ ok: false, code: "SOMETHING_NEW" });
    await tap();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();

    await tap();
    actions.confirmPlanPurchaseAction.mockResolvedValueOnce({ ok: false, code: "PAYMENT_INVALID" });
    await act(async () => checkout.options!.handler(SUCCESS));
    expect(screen.getByText(t.payNotConfirmed)).toBeInTheDocument();
    // Plan wording where the general text is about bookings; a changed price reloads the terms.
    actions.startPlanPurchaseAction.mockResolvedValueOnce({ ok: false, code: "CUSTOMER_BLOCKED" });
    await tap();
    expect(screen.getByText(t.blocked)).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();
    actions.startPlanPurchaseAction.mockResolvedValueOnce({ ok: false, code: "PAYMENT_MISMATCH" });
    await tap();
    expect(screen.getByText(t.priceChanged)).toBeInTheDocument();
    expect(router.refresh).toHaveBeenCalledOnce();
    await tap();
    actions.confirmPlanPurchaseAction.mockRejectedValueOnce(new Error("down"));
    await act(async () => checkout.options!.handler(SUCCESS));
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();

    checkout.load.mockRejectedValueOnce(new Error("blocked"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await tap();
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await tap();
    actions.confirmPlanPurchaseAction.mockRejectedValueOnce(new Error("down"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await act(async () => checkout.options!.handler(SUCCESS));
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("prefills the name when the profile has one, and no phone when it has none", async () => {
    actions.startPlanPurchaseAction.mockResolvedValueOnce({ ok: true, data: { ...START, name: "Rahul", phone: "" } });
    view();
    await tap();
    expect(checkout.options!.prefill).toEqual({ name: "Rahul", contact: undefined });
    act(() => checkout.options!.modal!.ondismiss!());
    checkout.load.mockRejectedValueOnce(new Error("blocked"));
    await tap();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
  });

  it("no home to pick: the button stays off", () => {
    view([]);
    expect(button()).toBeDisabled();
  });
});
