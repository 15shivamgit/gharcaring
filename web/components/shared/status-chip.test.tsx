import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { StatusChip } from "./status-chip";

describe("StatusChip", () => {
  it("shows the translated label (never colour alone)", () => {
    render(<StatusChip status="estimate_sent" label="Estimate sent" />);
    expect(screen.getByText("Estimate sent")).toBeInTheDocument();
  });

  it("uses the needs-action colour for estimate_sent", () => {
    render(<StatusChip status="estimate_sent" label="Estimate sent" />);
    expect(screen.getByText("Estimate sent").className).toContain("text-orange-700");
  });
});
