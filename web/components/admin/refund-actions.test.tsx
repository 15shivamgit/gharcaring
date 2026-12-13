import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { RefundActionResult, WaiveActionResult } from "@/lib/actions/admin-refunds";
import { RefundForm, WaiveFee } from "./refund-actions";

// P7-T08 (05 §6.4, 06 §7): refund an online payment; waive a late-cancel fee.

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});

const t = en.admin.bk.pay;
const PAYMENT = "6f1c1c1e-7a4b-4c55-9a3e-1b2c3d4e5f60";
const refund = vi.fn(async (..._args: unknown[]): Promise<RefundActionResult> => ({ ok: true, status: "pending" }));
const waive = vi.fn(async (..._args: unknown[]): Promise<WaiveActionResult> => ({ ok: true }));

beforeEach(() => vi.clearAllMocks());

function setupRefund(refundablePaise = 409_900) {
  render(<RefundForm paymentId={PAYMENT} refundablePaise={refundablePaise} action={refund} locale="en" t={t} te={en.errors} />);
  const amount = screen.getByLabelText(t.amountLabel);
  const open = () => act(async () => void fireEvent.click(screen.getByTestId("refund-open")));
  const reason = () => screen.getByLabelText(t.reasonLabel);
  const confirm = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.confirm })));
  return { amount, open, reason, confirm };
}

describe("RefundForm", () => {
  it("starts at what can be refunded, asks for a reason, then refunds that amount and says it started", async () => {
    const { amount, open, reason, confirm } = setupRefund();
    expect(amount).toHaveValue("4099");
    expect(screen.getByText("Can still be refunded: ₹4,099")).toBeInTheDocument();
    await open();
    expect(screen.getByRole("dialog", { name: "Refund ₹4,099 to the customer?" })).toHaveTextContent(t.confirmBody);
    fireEvent.change(reason(), { target: { value: "ok" } });
    await confirm();
    expect(screen.getByText(t.reasonNeeded)).toBeInTheDocument();
    expect(refund).not.toHaveBeenCalled();
    fireEvent.change(reason(), { target: { value: "  Paid twice — cash too  " } });
    await confirm();
    expect(refund).toHaveBeenCalledWith({ paymentId: PAYMENT, amountPaise: 409_900, reason: "Paid twice — cash too" });
    expect(screen.getByRole("status")).toHaveTextContent("Refund of ₹4,099 started.");
  });

  it("a part refund; refuses more than is left or nonsense; Razorpay done at once says done", async () => {
    const { amount, open, reason, confirm } = setupRefund(10_050);
    expect(amount).toHaveValue("100.50");
    for (const value of ["100.51", "0.99", "0", "abc"]) {
      fireEvent.change(amount, { target: { value } });
      await open();
      expect(amount).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByText("Enter an amount from ₹1 up to ₹100.50.")).toBeInTheDocument();
    }
    fireEvent.change(amount, { target: { value: "49" } });
    await open();
    refund.mockResolvedValueOnce({ ok: true, status: "processed" });
    fireEvent.change(reason(), { target: { value: "Late-cancel fee waived after call" } });
    await confirm();
    expect(refund).toHaveBeenLastCalledWith(expect.objectContaining({ amountPaise: 4900 }));
    expect(screen.getByRole("status")).toHaveTextContent("Refund of ₹49 done.");
  });

  it("shows Razorpay's refusal in the dialog and keeps it open; Go back closes it", async () => {
    const { open, reason, confirm } = setupRefund();
    await open();
    refund.mockResolvedValueOnce({ ok: false, code: "REFUND_UNSURE" });
    fireEvent.change(reason(), { target: { value: "Customer complaint" } });
    await confirm();
    expect(screen.getByText(en.errors.REFUND_UNSURE)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t.keep }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("a denied result (no session) never reports success", async () => {
    const denied = vi.fn(async () => ({ ok: false as const, code: "FORBIDDEN" as const }));
    render(<RefundForm paymentId={PAYMENT} refundablePaise={500} action={denied} locale="en" t={t} te={en.errors} />);
    await act(async () => void fireEvent.click(screen.getByTestId("refund-open")));
    fireEvent.change(screen.getByLabelText(t.reasonLabel), { target: { value: "Testing refusal" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.confirm })));
    expect(screen.getByText(en.errors.FORBIDDEN)).toBeInTheDocument();
  });
});

describe("WaiveFee", () => {
  it("asks for a reason, waives, says so; a refusal stays in the dialog", async () => {
    render(<WaiveFee bookingId="b1" feeText="₹49" action={waive} t={t} te={en.errors} />);
    fireEvent.click(screen.getByTestId("waive-open"));
    expect(screen.getByRole("dialog", { name: "Waive the ₹49 late-cancel fee?" })).toHaveTextContent(t.waiveBody);
    waive.mockResolvedValueOnce({ ok: false, code: "NOT_ALLOWED" });
    fireEvent.change(screen.getByLabelText(t.reasonLabel), { target: { value: "Called before the technician left" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.waiveConfirm })));
    expect(screen.getByText(en.errors.NOT_ALLOWED)).toBeInTheDocument();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: t.waiveConfirm })));
    expect(waive).toHaveBeenLastCalledWith("b1", "Called before the technician left");
    expect(screen.getByRole("status")).toHaveTextContent(t.waived);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
