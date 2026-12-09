import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { BarList, MiniMap, Sparkline } from "./dashboard-charts";

// AC-T03 (09 §4): the dashboard's inline SVG charts and bars.

describe("Sparkline", () => {
  it("is an image with the values read out", () => {
    render(<Sparkline values={[0, 5, 10]} label="Bookings: 0, 5, 10" />);
    const img = screen.getByRole("img", { name: "Bookings: 0, 5, 10" });
    expect(img.querySelector("path")).toHaveAttribute("d", "M0 24 L50 12 L100 0");
  });
});

describe("MiniMap", () => {
  it("a dot per technician, coloured by state", () => {
    render(
      <MiniMap
        label="2 active"
        empty="none"
        dots={[
          { lat: 25, lng: 86, kind: "online" },
          { lat: 25.1, lng: 86.1, kind: "job" },
        ]}
      />,
    );
    const circles = screen.getByRole("img", { name: "2 active" }).querySelectorAll("circle");
    expect([...circles].map((c) => c.getAttribute("data-kind"))).toEqual(["online", "job"]);
    expect(circles[0]).toHaveClass("fill-green-600");
  });

  it("says so when nobody is active", () => {
    render(<MiniMap label="x" empty="Nobody active" dots={[]} />);
    expect(screen.getByText("Nobody active")).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });
});

describe("BarList", () => {
  it("prints each number; the longest bar is full width", () => {
    render(
      <BarList
        testId="bars"
        rows={[
          { key: "ac", label: "AC", n: 4 },
          { key: "ro", label: "RO", n: 2 },
        ]}
      />,
    );
    const rows = screen.getByTestId("bars").querySelectorAll("li");
    expect([...rows].map((r) => r.textContent)).toEqual(["AC4", "RO2"]);
    expect(rows[0]!.querySelector("[style]")).toHaveStyle({ width: "100%" });
    expect(rows[1]!.querySelector("[style]")).toHaveStyle({ width: "50%" });
  });

  it("all zero: no division by zero", () => {
    render(<BarList rows={[{ key: "a", label: "A", n: 0 }]} />);
    expect(document.querySelector("[style]")).toHaveStyle({ width: "0%" });
  });
});
