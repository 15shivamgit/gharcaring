import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { CheckoutOptions } from "@/lib/payments/checkout-client";
import { PayOnline } from "./pay-online";

// P7-T02 (05 §6.2): "Pay ₹X online" — the server's order, Checkout on the tap, the server's check.

type Result = { ok: true; data: unknown } | { ok: false; code: string };
const actions = vi.hoisted(() => ({
  startOnlinePaymentAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, data: {} })),
  confirmOnlinePaymentAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, data: { paid: true, repeat: false } })),
}));
vi.mock("@/lib/actions/payments", () => actions);
const checkout = vi.hoisted(() => ({
  options: null as CheckoutOptions | null,
  open: vi.fn(),
  failed: null as null | ((r: unknown) => void),
  load: vi.fn(),
}));
vi.mock("@/lib/payments/checkout-client", () => ({
  checkoutColor: () => "#123b69",
  loadCheckout: checkout.load,
}));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const net = vi.hoisted(() => ({ offline: false }));
vi.mock("next/offline", () => ({ useOffline: () => net.offline }));

const t = en.bookings.payment;
const START = { keyId: "rzp_test_AbCdEf123456", orderId: "order_IEIaMR65cu6nz3", amountPaise: 409_900, currency: "INR", bookingCode: "GC2612-00042", name: "Rahul", phone: "+919876543210" };
const SUCCESS = { razorpay_order_id: START.orderId, razorpay_payment_id: "pay_IH4NVgf4Dreq1l", razorpay_signature: "a".repeat(64) };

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

const view = () => render(<PayOnline bookingId="b1" amount="₹4,099" t={t} te={en.errors} />);
const button = () => screen.getByTestId("pay-online-button");
const tap = () => act(async () => void fireEvent.click(button()));

beforeEach(() => {
  vi.clearAllMocks();
  checkout.options = null;
  checkout.failed = null;
  checkout.load.mockResolvedValue(FakeCheckout);
  actions.startOnlinePaymentAction.mockResolvedValue({ ok: true, data: START });
  actions.confirmOnlinePaymentAction.mockResolvedValue({ ok: true, data: { paid: true, repeat: false } });
  net.offline = false;
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("PayOnline", () => {
  it("shows the amount and how; nothing is loaded before the tap", () => {
    view();
    expect(button()).toHaveTextContent("Pay ₹4,099 online");
    expect(screen.getByText(t.payOnlineHint)).toBeInTheDocument();
    expect(checkout.load).not.toHaveBeenCalled();
  });

  it("a late-cancel fee (P7-T08) has its own hint: no technician to pay", () => {
    render(<PayOnline bookingId="b1" amount="₹49" hint={t.feeHint} t={t} te={en.errors} />);
    expect(button()).toHaveTextContent("Pay ₹49 online");
    expect(screen.getByText(t.feeHint)).toBeInTheDocument();
    expect(screen.queryByText(t.payOnlineHint)).not.toBeInTheDocument();
  });

  it("opens Checkout with the server's order (only the booking id is sent), then confirms the signed answer", async () => {
    view();
    await tap();
    expect(actions.startOnlinePaymentAction).toHaveBeenCalledWith("b1");
    expect(checkout.open).toHaveBeenCalledOnce();
    expect(checkout.options).toMatchObject({
      key: START.keyId,
      amount: 409_900,
      currency: "INR",
      order_id: START.orderId,
      name: "GharCare",
      description: START.bookingCode,
      prefill: { name: "Rahul", contact: "+919876543210" },
      theme: { color: "#123b69" },
    });
    expect(button()).toBeDisabled(); // Checkout is open
    await act(async () => checkout.options!.handler(SUCCESS));
    expect(actions.confirmOnlinePaymentAction).toHaveBeenCalledWith("b1", SUCCESS);
    expect(screen.getByTestId("pay-online-done")).toHaveTextContent(t.paySuccess);
  });

  it("no name on file: no name prefill", async () => {
    actions.startOnlinePaymentAction.mockResolvedValue({ ok: true, data: { ...START, name: "", phone: "" } });
    view();
    await tap();
    expect(checkout.options?.prefill).toEqual({ name: undefined, contact: undefined });
  });

  it("closing Checkout changes nothing; the button works again", async () => {
    view();
    await tap();
    await act(async () => checkout.options!.modal!.ondismiss!());
    expect(button()).toBeEnabled();
    expect(screen.queryByRole("alert")).toBeNull();
    await tap();
    expect(actions.startOnlinePaymentAction).toHaveBeenCalledTimes(2);
  });

  it("a failed payment says so (money comes back by itself)", async () => {
    view();
    await tap();
    await act(async () => checkout.failed!({ error: { code: "BAD_REQUEST_ERROR" } }));
    await act(async () => checkout.options!.modal!.ondismiss!());
    expect(screen.getByText(t.payFailed)).toBeInTheDocument();
  });

  it("already paid (cash meanwhile): the message, and the page refreshes", async () => {
    actions.startOnlinePaymentAction.mockResolvedValue({ ok: false, code: "ALREADY_PAID" });
    view();
    await tap();
    expect(screen.getByText(en.errors.ALREADY_PAID)).toBeInTheDocument();
    expect(router.refresh).toHaveBeenCalled();
    expect(checkout.load).not.toHaveBeenCalled();
    expect(button()).toBeEnabled();
  });

  it("payments off, or an unknown code: its message / the generic one, no refresh", async () => {
    actions.startOnlinePaymentAction.mockResolvedValue({ ok: false, code: "PAYMENTS_OFF" });
    view();
    await tap();
    expect(screen.getByText(en.errors.PAYMENTS_OFF)).toBeInTheDocument();
    actions.startOnlinePaymentAction.mockResolvedValue({ ok: false, code: "SOMETHING_NEW" });
    await tap();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("a refused signature shows PAYMENT_INVALID and the button again", async () => {
    actions.confirmOnlinePaymentAction.mockResolvedValue({ ok: false, code: "PAYMENT_INVALID" });
    view();
    await tap();
    await act(async () => checkout.options!.handler(SUCCESS));
    expect(screen.getByText(en.errors.PAYMENT_INVALID)).toBeInTheDocument();
    expect(button()).toBeEnabled();
  });

  it("checkout.js didn't load / the confirm call failed: network or generic", async () => {
    checkout.load.mockRejectedValue(new Error("load failed"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    view();
    await tap();
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();

    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await tap();
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();

    checkout.load.mockResolvedValue(FakeCheckout);
    actions.confirmOnlinePaymentAction.mockRejectedValue(new Error("boom"));
    await tap();
    await act(async () => checkout.options!.handler(SUCCESS));
    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await tap();
    await act(async () => checkout.options!.handler(SUCCESS));
    expect(screen.getByText(en.errors.network)).toBeInTheDocument();
  });

  it("a double tap starts one payment; offline keeps the button off", async () => {
    let release: (r: Result) => void = () => {};
    actions.startOnlinePaymentAction.mockReturnValue(new Promise<Result>((r) => (release = r)));
    view();
    fireEvent.click(button());
    fireEvent.click(button());
    expect(button()).toHaveTextContent(t.opening);
    await act(async () => release({ ok: true, data: START }));
    expect(actions.startOnlinePaymentAction).toHaveBeenCalledOnce();

    net.offline = true;
    view();
    expect(screen.getAllByTestId("pay-online-button").at(-1)).toBeDisabled();
  });

  it("says it is confirming while the server checks", async () => {
    let release: (r: Result) => void = () => {};
    actions.confirmOnlinePaymentAction.mockReturnValue(new Promise<Result>((r) => (release = r)));
    view();
    await tap();
    act(() => checkout.options!.handler(SUCCESS));
    expect(button()).toHaveTextContent(t.confirming);
    await act(async () => release({ ok: true, data: { paid: true, repeat: false } }));
  });
});
