import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { SellPlanForm } from "./sell-plan-form";

// P9-T08 (06 §18.2): staff sell a plan by phone — plan, home, UPI or cash, the server's answers.

type Result = { ok: true; id: string } | { ok: false; code: string };
const action = vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, id: "cp1" }));
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const t = en.admin.cu.pl;
const te = en.errors;
const PLANS = [{ id: "p1", name: "AC Care · ₹349" }];
const HOMES = [
  { id: "a1", name: "Home · Ward 7" },
  { id: "a2", name: "Shop · Main Road" },
];
const view = (addresses = HOMES) =>
  render(<SellPlanForm customerId="c1" plans={PLANS} addresses={addresses} action={action as never} done="/en/admin/customers/c1?tab=plans&sold=1" t={t} te={te} />);
const pick = (name: string, value: string) => fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
const sell = () => act(async () => void fireEvent.click(screen.getByRole("button", { name: t.sell })));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("SellPlanForm", () => {
  it("needs a plan and a home; sells by UPI with a reference, then opens the Plans tab", async () => {
    view();
    await sell();
    expect(screen.getByText(t.checkFields)).toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
    pick(t.plan, "p1");
    pick(t.home, "a2");
    fireEvent.change(screen.getByLabelText(t.reference), { target: { value: "UTR123" } });
    await sell();
    expect(action).toHaveBeenCalledWith("c1", { planId: "p1", addressId: "a2", method: "upi", reference: "UTR123" });
    expect(replace).toHaveBeenCalledWith("/en/admin/customers/c1?tab=plans&sold=1");
  });

  it("cash (no reference); one home is picked already; the server's refusals and no connection", async () => {
    view([HOMES[0]!]);
    pick(t.plan, "p1");
    fireEvent.click(screen.getByLabelText(t.cash));
    expect(screen.queryByLabelText(t.reference)).toBeNull();
    action.mockResolvedValueOnce({ ok: false, code: "PLAN_ACTIVE" });
    await sell();
    expect(action).toHaveBeenLastCalledWith("c1", { planId: "p1", addressId: "a1", method: "cash", reference: "" });
    expect(screen.getByText(te.PLAN_ACTIVE)).toBeInTheDocument();
    action.mockResolvedValueOnce({ ok: false, code: "VALIDATION" });
    await sell();
    expect(screen.getByText(t.checkFields)).toBeInTheDocument();
    action.mockRejectedValueOnce(new Error("down"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await sell();
    expect(screen.getByText(te.network)).toBeInTheDocument();
    action.mockRejectedValueOnce(new Error("down"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await sell();
    expect(screen.getByText(te.generic)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(t.upi));
    expect(screen.getByLabelText(t.reference)).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a double tap sells once", async () => {
    let finish: (r: Result) => void = () => {};
    action.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    view([HOMES[0]!]);
    pick(t.plan, "p1");
    const form = screen.getByTestId("sell-plan-form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(action).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true, id: "cp2" }));
    expect(replace).toHaveBeenCalledOnce();
  });
});
