import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import { EMPTY_PLAN_FORM } from "@/lib/plans/form";
import { formatINR } from "@/lib/utils/money";
import { PlanForm } from "./plan-form";

// P9-T07: Admin → Plans form — fields, the live margin, the server's answers.

type Result = { ok: true; id: string } | { ok: false; code: string; fields?: string[] };
const actions = vi.hoisted(() => ({ savePlanAction: vi.fn(async (..._args: unknown[]): Promise<Result> => ({ ok: true, id: "p1" })) }));
vi.mock("@/lib/actions/admin-plans", () => actions);
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }));

const t = en.admin.pln;
const te = en.errors;
const services = [
  { id: "s1", name: "AC repair" },
  { id: "s2", name: "RO service" },
];
const field = (label: string) => screen.getByLabelText(new RegExp(`^${label.replace(/[()₹%]/g, "\\$&")}`));
const fill = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const save = (name = t.create) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const margin = () => screen.getByTestId("plan-margin");

beforeEach(() => {
  vi.clearAllMocks();
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
});

describe("PlanForm", () => {
  it("creates a plan with every field and shows the margin as it is typed", async () => {
    render(<PlanForm id={null} initial={EMPTY_PLAN_FORM} services={services} locale="en" t={t} te={te} />);
    expect(margin()).toHaveTextContent("—");
    fill(t.nameEn, "AC Care");
    fill(t.nameHi, "AC केयर");
    fill(t.summaryEn, "2 services");
    fill(t.summaryHi, "2 सर्विस");
    fireEvent.change(screen.getByRole("combobox", { name: t.service }), { target: { value: "s1" } });
    fill(t.visits, "2");
    fill(t.months, "12");
    fill(t.price, "349");
    fill(t.pay, "150");
    expect(margin()).toHaveTextContent(formatINR(4_900, "en"));
    expect(margin()).toHaveTextContent(t.marginHint);
    fill(t.pay, "200");
    expect(margin()).toHaveTextContent(`−${formatINR(5_100, "en")}`);
    expect(margin()).toHaveTextContent(t.marginNegative);
    fill(t.pay, "150");
    fill(t.sortOrder, "10");
    fireEvent.click(screen.getByLabelText(new RegExp(t.activeLabel)));
    await save();
    expect(actions.savePlanAction).toHaveBeenCalledWith(null, {
      nameEn: "AC Care",
      nameHi: "AC केयर",
      summaryEn: "2 services",
      summaryHi: "2 सर्विस",
      categoryId: "s1",
      visits: "2",
      months: "12",
      priceRupees: "349",
      payRupees: "150",
      sortOrder: "10",
      active: true,
    });
    expect(replace).toHaveBeenCalledWith("/en/admin/plans/p1?saved=1");
  });

  it("the server's field notes, refusals and no connection", async () => {
    render(<PlanForm id="p1" initial={{ ...EMPTY_PLAN_FORM, nameEn: "AC Care" }} services={services} locale="en" t={t} te={te} />);
    actions.savePlanAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION", fields: ["nameHi", "categoryId", "priceRupees"] });
    await save(t.save);
    expect(screen.getByText(t.checkFields)).toBeInTheDocument();
    expect(screen.getByText(t.fieldErrors.nameHi)).toBeInTheDocument();
    expect(screen.getByText(t.fieldErrors.categoryId)).toBeInTheDocument();
    expect(field(t.price)).toHaveAttribute("aria-invalid", "true");
    actions.savePlanAction.mockResolvedValueOnce({ ok: false, code: "PLAN_MARGIN", fields: ["payRupees"] });
    await save(t.save);
    expect(screen.getByText(te.PLAN_MARGIN)).toBeInTheDocument();
    expect(field(t.pay)).toHaveAttribute("aria-invalid", "true");
    actions.savePlanAction.mockResolvedValueOnce({ ok: false, code: "VALIDATION" });
    await save(t.save);
    expect(screen.getByText(te.generic)).toBeInTheDocument();
    actions.savePlanAction.mockRejectedValueOnce(new Error("down"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    await save(t.save);
    expect(screen.getByText(te.network)).toBeInTheDocument();
    actions.savePlanAction.mockRejectedValueOnce(new Error("down"));
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    await save(t.save);
    expect(screen.getByText(te.generic)).toBeInTheDocument();
    expect(actions.savePlanAction).toHaveBeenLastCalledWith("p1", expect.objectContaining({ nameEn: "AC Care" }));
  });

  it("a double tap saves once", async () => {
    let finish: (r: Result) => void = () => {};
    actions.savePlanAction.mockImplementationOnce(() => new Promise<Result>((r) => (finish = r)));
    render(<PlanForm id={null} initial={EMPTY_PLAN_FORM} services={[]} locale="en" t={t} te={te} />);
    const form = screen.getByTestId("plan-form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(actions.savePlanAction).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ok: true, id: "p2" }));
    expect(replace).toHaveBeenCalledWith("/en/admin/plans/p2?saved=1");
  });
});
