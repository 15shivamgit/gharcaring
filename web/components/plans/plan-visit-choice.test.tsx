import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { BookPlanVisit } from "./book-plan-visit";
import { PlanVisitChoice } from "./plan-visit-choice";

// P9-T09 (06 §18.3): "Use my plan — no visit fee" in the wizard, and "Book a visit" on the receipt.

vi.mock("next/link", () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const PLAN = { customerPlanId: "cp1", nameEn: "AC Care", nameHi: "एसी केयर", visits: 3, visitsUsed: 1, endsOn: "2027-12-24" };

afterEach(cleanup);

describe("PlanVisitChoice", () => {
  it("the plan, visits left and last day; ticking it tells the parent", () => {
    const onChange = vi.fn();
    const { rerender } = render(<PlanVisitChoice plan={PLAN} checked onChange={onChange} locale="en" t={en.book} />);
    expect(screen.getByText("Use my plan — no visit fee")).toBeTruthy();
    expect(screen.getByTestId("plan-choice").textContent).toContain("AC Care · 2 of 3 visits left · valid till 24 Dec 2027");
    const box = screen.getByRole("checkbox") as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(false);

    rerender(<PlanVisitChoice plan={PLAN} checked={false} onChange={onChange} locale="hi" t={hi.book} />);
    expect(screen.getByTestId("plan-choice").textContent).toContain("एसी केयर · 3 में से 2 विज़िट बाकी");
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onChange).toHaveBeenLastCalledWith(true);
  });
});

describe("BookPlanVisit", () => {
  it("opens the service's wizard with the plan's home picked", () => {
    sessionStorage.clear();
    render(<BookPlanVisit href="/en/app/book/ac-repair" service="ac-repair" addressId="a1" label={en.plans.bookVisit} />);
    const link = screen.getByRole("link", { name: "Book a visit" });
    expect(link.getAttribute("href")).toBe("/en/app/book/ac-repair");
    link.addEventListener("click", (e) => e.preventDefault()); // jsdom can't navigate
    fireEvent.click(link);
    expect(JSON.parse(sessionStorage.getItem("gc-book:ac-repair")!)).toMatchObject({ addressId: "a1" });
  });
});
