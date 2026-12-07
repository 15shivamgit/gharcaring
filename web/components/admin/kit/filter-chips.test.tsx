import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { FilterChips } from "./filter-chips";

// AC-T02 (09 §5 Filters): one chip per active filter, each removable, plus Clear all.

describe("FilterChips", () => {
  it("nothing without filters", () => {
    const { container } = render(<FilterChips chips={[]} clearHref="/b" labels={en.admin.kit} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("each chip links to the list without it; Clear all to the plain list", () => {
    render(
      <FilterChips
        chips={[
          { key: "status", label: "Status", value: "Pending", removeHref: "/b?city=Patna" },
          { key: "city", label: "City", value: "Patna", removeHref: "/b?status=pending" },
        ]}
        clearHref="/b"
        labels={en.admin.kit}
      />,
    );
    const list = screen.getByRole("list", { name: en.admin.kit.activeFilters });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Status: Pending", "City: Patna"]);
    expect(screen.getByRole("link", { name: "Remove filter: Status: Pending" })).toHaveAttribute("href", "/b?city=Patna");
    expect(screen.getByRole("link", { name: en.admin.kit.clearAll })).toHaveAttribute("href", "/b");
  });
});
