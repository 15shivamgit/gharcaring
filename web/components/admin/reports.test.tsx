import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { Fact, FunnelTable, GroupTable, ReportCard, ReportFilterForm, ReportTabs, minutesText } from "./reports";
import { funnelSteps } from "@/lib/reports/funnel";
import { parseReportFilters } from "@/lib/reports/filters";

// P8-T14 (09 §6.7): the report pages' parts.

const r = en.admin.rp;
const NOW = new Date("2026-12-20T06:00:00Z");

describe("ReportTabs", () => {
  it("Funnel and Operations, the current one marked", () => {
    render(<ReportTabs locale="en" current="ops" showOps r={r} />);
    expect(screen.getByRole("link", { name: "Funnel" })).toHaveAttribute("href", "/en/admin/reports/funnel");
    expect(screen.getByRole("link", { name: "Operations" })).toHaveAttribute("aria-current", "page");
  });

  it("only the funnel without booking access", () => {
    render(<ReportTabs locale="hi" current="funnel" showOps={false} r={r} />);
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Funnel" })).toHaveAttribute("aria-current", "page");
  });
});

describe("ReportFilterForm", () => {
  const services = [{ value: "ac-repair", label: "AC Repair" }];

  it("funnel: dates, city, service, entry source and language, as a GET form", () => {
    const filters = { ...parseReportFilters({ city: "Patna", source: "google", lang: "hi" }, NOW) };
    render(<ReportFilterForm kind="funnel" filters={filters} today="2026-12-20" cities={["Begusarai", "Patna"]} services={services} sources={["direct", "google"]} t={en} />);
    const form = screen.getByRole("form", { name: "Filters" });
    expect(form).toHaveAttribute("method", "get");
    expect(within(form).getByLabelText("From")).toHaveValue("2026-12-14");
    expect(within(form).getByLabelText("To")).toHaveAttribute("max", "2026-12-20");
    expect(within(form).getByRole("combobox", { name: "City" })).toHaveValue("Patna");
    expect(within(form).getByRole("combobox", { name: "Entry source" })).toHaveValue("google");
    expect(within(form).getByRole("combobox", { name: "Language" })).toHaveValue("hi");
    expect(within(form).queryByRole("combobox", { name: "Booked through" })).toBeNull();
  });

  it("operations: the booking channel instead; one city → no city picker", () => {
    render(<ReportFilterForm kind="ops" filters={parseReportFilters({ bookingSource: "phone" }, NOW)} today="2026-12-20" cities={["Begusarai"]} services={services} sources={[]} t={en} />);
    expect(screen.getByRole("combobox", { name: "Booked through" })).toHaveValue("phone");
    expect(screen.queryByRole("combobox", { name: "City" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Language" })).toBeNull();
    expect(screen.getByRole("combobox", { name: "Service" })).toHaveValue("");
  });
});

describe("tables and facts", () => {
  it("the funnel table: counts, shares, red drop-off", () => {
    render(<FunnelTable steps={funnelSteps({ viewed: 10, step1: 5, step2: 5, step3: 2, confirmed: 1 })} r={r} />);
    const rows = screen.getByTestId("funnel-table").querySelectorAll("tbody tr");
    expect(rows).toHaveLength(5);
    expect(within(rows[0] as HTMLElement).getByRole("rowheader")).toHaveTextContent("Viewed the service");
    expect(rows[0]!.querySelector('[data-cell="drop"]')).toHaveTextContent("—");
    expect(rows[1]!.querySelector('[data-cell="drop"]')).toHaveTextContent("50%");
    expect(rows[1]!.querySelector('[data-cell="drop"]')).toHaveClass("text-red-600");
    expect(rows[2]!.querySelector('[data-cell="drop"]')).not.toHaveClass("text-red-600");
  });

  it("no visitors: empty bars and no percentages", () => {
    render(<FunnelTable steps={funnelSteps({ viewed: 0, step1: 0, step2: 0, step3: 0, confirmed: 0 })} r={r} />);
    const first = screen.getByTestId("funnel-table").querySelector("tbody tr")!;
    expect(first.querySelector("[style]")).toHaveStyle({ width: "0%" });
    expect(first).toHaveTextContent("Viewed the service0———");
  });

  it("a group table names its rows", () => {
    render(
      <GroupTable
        rows={[
          { key: "", viewed: 4, confirmed: 1, conversion: 25 },
          { key: "x", viewed: 0, confirmed: 0, conversion: null },
        ]}
        nameOf={(k) => k || "(none)"}
        r={r}
        testId="g"
      />,
    );
    const rows = screen.getByTestId("g").querySelectorAll("tbody tr");
    expect(rows[0]).toHaveTextContent("(none)4125%");
    expect(rows[1]).toHaveTextContent("x00—");
  });

  it("cards, facts and minutes", () => {
    render(
      <ReportCard id="c" title="Card" testId="card" className="extra">
        <Fact label="Total" value="3" hint="hint" testId="fact" />
        <Fact label="Plain" value="1" testId="plain" />
      </ReportCard>,
    );
    expect(screen.getByRole("region", { name: "Card" })).toHaveClass("extra");
    expect(screen.getByTestId("fact")).toHaveTextContent("Total3hint");
    expect(screen.getByTestId("plain")).toHaveTextContent("Plain1");
    expect(minutesText(null, r)).toBe("—");
    expect(minutesText(12, r)).toBe("12 min");
  });
});
