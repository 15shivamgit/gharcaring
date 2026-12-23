import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { EMPTY_COUPON_FORM } from "@/lib/coupons/form";
import { CouponForm } from "./coupon-form";

// P9-T01: Admin → Coupons form — fields, flat / percent, services, the server's answers.

type Result = { ok: true; id: string } | { ok: false; code: string; fields?: string[] };
const actions = vi.hoisted(() => ({ saveCouponAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, id: "c1" })) }));
vi.mock("@/lib/actions/admin-coupons", () => actions);
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const t = en.admin.cpn;
const te = en.errors;
const services = [
  { id: "s1", name: "AC repair" },
  { id: "s2", name: "Fridge repair" },
];
const field = (label: string) => screen.getByLabelText(new RegExp(`^${label.replace(/[()₹%]/g, "\\$&")}`));
const fill = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const save = (name = t.create) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("CouponForm", () => {
  it("creates a percent coupon with every field, then opens it", async () => {
    render(<CouponForm id={null} initial={EMPTY_COUPON_FORM} services={services} locale="en" t={t} te={te} />);
    fill(t.code, "diwali10");
    expect(field(t.code)).toHaveValue("DIWALI10");
    fireEvent.click(screen.getByLabelText(t.percent));
    fill(t.percentLabel, "10");
    fill(t.maxLabel, "150");
    fireEvent.click(screen.getByLabelText("AC repair"));
    fireEvent.click(screen.getByLabelText("Fridge repair"));
    fireEvent.click(screen.getByLabelText("Fridge repair"));
    fill(t.validFrom, "2026-12-01");
    fill(t.validUntil, "2026-12-31");
    fill(t.maxUses, "100");
    fireEvent.click(screen.getByLabelText(new RegExp(t.firstOnly)));
    fill(t.note, "Diwali");
    fireEvent.click(screen.getByLabelText(t.activeLabel));
    await save();
    expect(actions.saveCouponAction).toHaveBeenCalledWith(null, {
      code: "DIWALI10",
      kind: "percent",
      amountRupees: "",
      percent: "10",
      maxRupees: "150",
      categoryIds: ["s1"],
      validFrom: "2026-12-01",
      validUntil: "2026-12-31",
      maxUses: "100",
      firstBookingOnly: true,
      note: "Diwali",
      active: false,
    });
    expect(replace).toHaveBeenCalledWith("/en/admin/coupons/c1?saved=1");
  });

  it("a flat amount; the server's field notes, refusals and no connection", async () => {
    render(<CouponForm id="c1" initial={{ ...EMPTY_COUPON_FORM, code: "SAVE50" }} services={services} codeLocked locale="en" t={t} te={te} />);
    expect(screen.getByText(t.codeLocked)).toBeInTheDocument();
    expect(field(t.code)).toHaveAttribute("readonly");
    fill(t.amount, "50");
    actions.saveCouponAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", fields: ["amountRupees", "validUntil"] });
    await save(t.save);
    expect(screen.getByText(t.checkFields)).toBeInTheDocument();
    expect(screen.getByText(t.fieldErrors.amountRupees)).toBeInTheDocument();
    expect(screen.getByText(t.fieldErrors.validUntil)).toBeInTheDocument();
    expect(field(t.amount)).toHaveAttribute("aria-invalid", "true");
    actions.saveCouponAction.mockResolvedValueOnce({ ok: false, code: "COUPON_CODE_TAKEN", fields: ["code"] });
    await save(t.save);
    expect(screen.getByText(te.COUPON_CODE_TAKEN)).toBeInTheDocument();
    actions.saveCouponAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION" });
    await save(t.save);
    expect(screen.getByText(te.generic)).toBeInTheDocument();
    actions.saveCouponAction.mockRejectedValueOnce(new Error("down"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await save(t.save);
    expect(screen.getByText(te.network)).toBeInTheDocument();
    actions.saveCouponAction.mockRejectedValueOnce(new Error("down"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await save(t.save);
    expect(screen.getByText(te.generic)).toBeInTheDocument();
    expect(actions.saveCouponAction).toHaveBeenLastCalledWith("c1", expect.objectContaining({ kind: "flat", amountRupees: "50" }));
  });

  it("a double tap saves once", async () => {
    let finish: (r: Result) => void = () => {};
    actions.saveCouponAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    render(<CouponForm id={null} initial={EMPTY_COUPON_FORM} services={[]} locale="en" t={t} te={te} />);
    const form = screen.getByTestId("coupon-form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(actions.saveCouponAction).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true, id: "c2" }));
    expect(replace).toHaveBeenCalledWith("/en/admin/coupons/c2?saved=1");
  });
});
