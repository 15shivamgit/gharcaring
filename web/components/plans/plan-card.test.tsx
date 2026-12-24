import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import { PlanCard } from "./plan-card";
import { PlanStateChip } from "./plan-state-chip";
import { PlansHomeCard } from "./plans-home-card";
import { addressLine, planName } from "@/lib/plans/view";

// P9-T08: the plan card, the bought plan's state chip, the Home card and the display helpers.

const PLAN = {
  id: "p1",
  nameEn: "AC Care",
  nameHi: "AC केयर",
  summaryEn: "2 services a year",
  summaryHi: "साल में 2 सर्विस",
  categoryId: "c1",
  visits: 2,
  months: 12,
  pricePaise: 34_900,
  serviceEn: "AC Repair",
  serviceHi: "AC रिपेयर",
};

describe("plan display", () => {
  it("a plan in English with its action, and in Hindi without a summary", () => {
    const { unmount } = render(<PlanCard plan={PLAN} locale="en" t={en.plans} action={<button>Buy</button>} />);
    expect(screen.getByRole("heading", { name: "AC Care" })).toBeInTheDocument();
    expect(screen.getByText("AC Repair")).toBeInTheDocument();
    expect(screen.getByText("2 services a year")).toBeInTheDocument();
    expect(screen.getByText("2 visits · 12 months")).toBeInTheDocument();
    expect(screen.getByText("₹349 once")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Buy" })).toBeInTheDocument();
    unmount();
    render(<PlanCard plan={{ ...PLAN, summaryHi: "" }} locale="hi" t={hi.plans} action={null} />);
    expect(screen.getByRole("heading", { name: "AC केयर" })).toBeInTheDocument();
    expect(screen.getByText("AC रिपेयर")).toBeInTheDocument();
    expect(screen.queryByText("साल में 2 सर्विस")).toBeNull();
  });

  it("the state chip and the Home card", () => {
    render(<PlanStateChip view="pending" label={en.plans.states.pending} />);
    expect(screen.getByText("Payment not finished")).toHaveAttribute("data-plan-state", "pending");
    render(<PlansHomeCard href="/en/app/plans" fromPaise={29_900} locale="en" t={en.plans} />);
    expect(screen.getByTestId("plans-home-card")).toHaveAttribute("href", "/en/app/plans");
    expect(screen.getByText("Yearly visits with no visit fee, from ₹299.")).toBeInTheDocument();
  });

  it("names by language and the filled-in address parts", () => {
    expect(planName(PLAN, "hi")).toBe("AC केयर");
    expect(planName(PLAN, "en")).toBe("AC Care");
    expect(addressLine({ line: "Ward 7", area: null, city: "Begusarai" })).toBe("Ward 7, Begusarai");
  });
});
