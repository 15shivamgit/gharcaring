import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { FaqList } from "./faq-list";

// P8-T07: the questions on the service and city pages.

describe("FaqList", () => {
  it("questions open to their Markdown answers", () => {
    render(<FaqList title="Common questions" items={[{ id: "q1", q: "How much?", a: "**₹199** to start" }]} />);
    expect(screen.getByRole("heading", { name: "Common questions" })).toBeInTheDocument();
    expect(screen.getByText("How much?")).toBeInTheDocument();
    expect(screen.getByText("₹199").tagName).toBe("STRONG");
  });

  it("nothing without questions", () => {
    const { container } = render(<FaqList title="Common questions" items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
