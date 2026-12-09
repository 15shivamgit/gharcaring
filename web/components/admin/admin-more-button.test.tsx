import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AdminMoreButton } from "./admin-more-button";

// AC-T03 (09 §4 mobile): "More" in the bottom bar opens the header's menu.

describe("AdminMoreButton", () => {
  it("opens the menu and moves focus to it", () => {
    render(
      <>
        <details id="admin-menu">
          <summary>Menu</summary>
        </details>
        <AdminMoreButton label="More" menuId="admin-menu" />
      </>,
    );
    const menu = document.getElementById("admin-menu") as HTMLDetailsElement;
    expect(menu.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(menu.open).toBe(true);
    expect(screen.getByText("Menu")).toHaveFocus();
  });

  it("does nothing when the menu isn't there", () => {
    render(<AdminMoreButton label="More" menuId="missing" />);
    expect(() => fireEvent.click(screen.getByRole("button", { name: "More" }))).not.toThrow();
  });
});
