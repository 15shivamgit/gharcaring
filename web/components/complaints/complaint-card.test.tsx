import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import type { OwnComplaint } from "@/lib/data/complaints";
import { ComplaintCard } from "./complaint-card";

// P8-T03 (06 §15): the customer's complaint on their booking — steps, what we did, what they wrote.

const t = en.complaints;
const at = (h: number) => new Date(Date.UTC(2033, 0, 10, h));
const base: OwnComplaint = {
  id: "c1",
  category: "damage",
  description: "The door got scratched.",
  photoFileIds: ["f1", "f2"],
  status: "open",
  resolutionNote: null,
  createdAt: at(4),
  steps: [{ event: "raised", createdAt: at(4) }],
};
const card = (c: Partial<OwnComplaint>) => render(<ComplaintCard complaint={{ ...base, ...c }} locale="en" t={t} />);
const steps = () => within(screen.getByRole("list", { name: t.cardTitle })).getAllByRole("listitem");

describe("ComplaintCard", () => {
  it("a new complaint: Received with its time, the rest still to come; what they wrote and their photos", () => {
    card({});
    expect(screen.getByTestId("complaint-status")).toHaveTextContent(t.statuses.open);
    expect(screen.getByText(t.categories.damage)).toBeInTheDocument();
    expect(steps()[0]).toHaveTextContent(/Received.*10 Jan/);
    expect(steps()[1]).toHaveTextContent(new RegExp(`^${t.steps.started}$`));
    expect(screen.queryByTestId("complaint-resolution")).toBeNull();
    expect(screen.getByText("The door got scratched.")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Your photo 2" })).toHaveAttribute("src", "/api/files/f2");
  });

  it("resolved: every step has a time and the note is shown", () => {
    card({
      status: "resolved",
      resolutionNote: "We refunded ₹200.",
      steps: [
        { event: "raised", createdAt: at(4) },
        { event: "started", createdAt: at(5) },
        { event: "resolved", createdAt: at(6) },
      ],
    });
    expect(screen.getByTestId("complaint-status")).toHaveTextContent(t.statuses.resolved);
    expect(steps().every((li) => /Jan/.test(li.textContent ?? ""))).toBe(true);
    expect(screen.getByTestId("complaint-resolution")).toHaveTextContent("We refunded ₹200.");
  });

  it("reopened: the old Resolved step and note don't show; an erased text shows a dash, no photos", () => {
    card({
      status: "in_progress",
      resolutionNote: null,
      description: "",
      photoFileIds: [],
      steps: [
        { event: "raised", createdAt: at(4) },
        { event: "resolved", createdAt: at(6) },
        { event: "started", createdAt: at(7) },
      ],
    });
    expect(steps()[1]).toHaveTextContent(/Jan/);
    expect(steps()[2]).toHaveTextContent(new RegExp(`^${t.steps.resolved}$`));
    expect(screen.queryByTestId("complaint-resolution")).toBeNull();
    expect(screen.getByText(t.erased)).toBeInTheDocument();
    expect(screen.queryAllByRole("img")).toHaveLength(0);
  });
});
