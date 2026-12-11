import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import type { PayoutActionResult } from "@/lib/actions/admin-payouts";
import { PayoutRowForm } from "./payout-row-form";

// P7-T06 (09 §6.5): "Mark paid / received" for one partner.

type Result = PayoutActionResult;
const action = vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true }));
const t = en.admin.po;
const id = "6f1c1c1e-7a4b-4c55-9a3e-1b2c3d4e5f60";

function setup(duePaise: number) {
  render(<PayoutRowForm mechanicId={id} until="2026-12-06" duePaise={duePaise} dueText="₹1,800.20" action={action} t={t} te={en.errors} />);
  const amount = screen.getByLabelText(t.amount);
  const reference = screen.getByLabelText(t.reference);
  const submit = () => act(async () => void fireEvent.click(screen.getByTestId("payout-submit")));
  return { amount, reference, submit };
}

beforeEach(() => vi.clearAllMocks());

describe("PayoutRowForm", () => {
  it("starts at the full due, needs a reference, then records and says so", async () => {
    const { amount, reference, submit } = setup(180020);
    expect(amount).toHaveValue("1800.20");
    expect(screen.getByTestId("payout-submit")).toHaveTextContent(t.markPaid);
    await submit();
    expect(reference).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(t.badReference)).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
    fireEvent.change(reference, { target: { value: "  UTR12345 " } });
    await submit();
    expect(action).toHaveBeenCalledWith({ mechanicId: id, until: "2026-12-06", amountPaise: 180020, reference: "UTR12345" });
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
  });

  it("allows a part payment but not more than due or nonsense", async () => {
    const { amount, reference, submit } = setup(180020);
    fireEvent.change(reference, { target: { value: "UTR12345" } });
    for (const value of ["1800.21", "0", "abc"]) {
      fireEvent.change(amount, { target: { value } });
      await submit();
      expect(amount).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByText("Enter an amount up to ₹1,800.20.")).toBeInTheDocument();
    }
    expect(action).not.toHaveBeenCalled();
    fireEvent.change(amount, { target: { value: "1,000" } });
    await submit();
    expect(action).toHaveBeenLastCalledWith(expect.objectContaining({ amountPaise: 100000 }));
  });

  it("collects when the partner owes, shows a refusal, and a spinner while it runs", async () => {
    const { amount, reference, submit } = setup(-59900);
    expect(amount).toHaveValue("599");
    expect(screen.getByTestId("payout-submit")).toHaveTextContent(t.markReceived);
    fireEvent.change(reference, { target: { value: "CASH-0001" } });
    action.mockResolvedValueOnce({ ok: false, code: "PAYOUT_REFERENCE_USED" });
    await submit();
    expect(screen.getByRole("alert")).toHaveTextContent(en.errors.PAYOUT_REFERENCE_USED);
    let finish: (r: Result) => void = () => {};
    action.mockImplementationOnce(() => new Promise<Result>((resolve) => (finish = resolve)));
    await act(async () => void fireEvent.submit(screen.getByTestId("payout-form")));
    expect(screen.getByTestId("payout-submit")).toBeDisabled();
    expect(screen.getByTestId("payout-submit")).toHaveTextContent(t.saving);
    await act(async () => finish({ ok: true }));
    expect(screen.getByRole("status")).toHaveTextContent(t.saved);
  });
});
