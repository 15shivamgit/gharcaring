import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import en from "@/messages/en.json";
import { CouponField, type AppliedCoupon } from "./coupon-field";

// P9-T01 (06 §17.1): the wizard's coupon box — open, apply (once), show the discount, remove.

type Result = { ok: true; code: string; discountPaise: number } | { ok: false; code: string };
const actions = vi.hoisted(() => ({ checkCouponAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, code: "SAVE50", discountPaise: 5_000 })) }));
vi.mock("@/lib/actions/bookings", () => actions);

const t = en.coupon;
const te = en.errors;
const changes: (AppliedCoupon | null)[] = [];

function Harness() {
  const [applied, setApplied] = useState<AppliedCoupon | null>(null);
  return (
    <CouponField
      categoryId="cat1"
      applied={applied}
      onChange={(c) => {
        changes.push(c);
        setApplied(c);
      }}
      locale="en"
      t={t}
      te={te}
    />
  );
}

const input = () => screen.getByLabelText(t.codeLabel);
const apply = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.apply })));

beforeEach(() => {
  vi.clearAllMocks();
  changes.length = 0;
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: t.haveCode }));
});

describe("CouponField", () => {
  it("asks for a code before calling the server", async () => {
    await apply();
    expect(screen.getByText(t.enterCode)).toBeInTheDocument();
    expect(actions.checkCouponAction).not.toHaveBeenCalled();
  });

  it("applies a code (upper-cased), shows the discount, and removes it", async () => {
    fireEvent.change(input(), { target: { value: "save50" } });
    expect(input()).toHaveValue("SAVE50");
    await apply();
    expect(actions.checkCouponAction).toHaveBeenCalledWith("SAVE50", "cat1");
    expect(screen.getByTestId("coupon-applied")).toHaveTextContent("SAVE50 applied — ₹50 off the visit fee");
    fireEvent.click(screen.getByRole("button", { name: t.remove }));
    expect(changes).toEqual([{ code: "SAVE50", discountPaise: 5_000 }, null]);
    expect(input()).toHaveValue("");
  });

  it("Enter applies; a double tap sends once", async () => {
    let finish: (r: Result) => void = () => {};
    actions.checkCouponAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    fireEvent.change(input(), { target: { value: "SAVE50" } });
    fireEvent.keyDown(input(), { key: "a" });
    fireEvent.keyDown(input(), { key: "Enter" });
    fireEvent.keyDown(input(), { key: "Enter" });
    expect(actions.checkCouponAction).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("button", { name: t.applying })).toBeDisabled();
    await act(async () => finish({ ok: true, code: "SAVE50", discountPaise: 5_000 }));
    expect(screen.getByTestId("coupon-applied")).toBeInTheDocument();
  });

  it("shows the refusal, an unknown code's fallback, and no connection", async () => {
    fireEvent.change(input(), { target: { value: "OLD" } });
    actions.checkCouponAction.mockResolvedValueOnce({ ok: false, code: "COUPON_EXPIRED" });
    await apply();
    expect(screen.getByText(te.COUPON_EXPIRED)).toBeInTheDocument();
    expect(input()).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(input(), { target: { value: "OLD2" } });
    expect(screen.queryByText(te.COUPON_EXPIRED)).toBeNull();
    actions.checkCouponAction.mockResolvedValueOnce({ ok: false, code: "SOMETHING_NEW" });
    await apply();
    expect(screen.getByText(te.generic)).toBeInTheDocument();
    actions.checkCouponAction.mockRejectedValueOnce(new Error("down"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await apply();
    expect(screen.getByText(te.network)).toBeInTheDocument();
    actions.checkCouponAction.mockRejectedValueOnce(new Error("down"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await apply();
    expect(screen.getByText(te.generic)).toBeInTheDocument();
  });
});
