import { afterEach, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { COLOR_MODE_KEY } from "@/lib/brand/color-mode";
import { ColorModeToggle } from "./color-mode-toggle";

// guides/03 §2.1: the header switch between light and dark.

afterEach(() => {
  document.documentElement.classList.remove("dark");
  localStorage.clear();
});

describe("ColorModeToggle", () => {
  it("switches to dark and back, saving the choice", async () => {
    render(<ColorModeToggle label="Dark mode" className="extra" />);
    const button = screen.getByRole("button", { name: "Dark mode" });
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(button).toHaveClass("extra");
    await act(async () => fireEvent.click(button));
    expect(document.documentElement).toHaveClass("dark");
    expect(localStorage.getItem(COLOR_MODE_KEY)).toBe("dark");
    expect(button).toHaveAttribute("aria-pressed", "true");
    await act(async () => fireEvent.click(button));
    expect(document.documentElement).not.toHaveClass("dark");
    expect(localStorage.getItem(COLOR_MODE_KEY)).toBe("light");
    expect(button).toHaveAttribute("aria-pressed", "false");
  });

  it("server HTML: not pressed, both icons (CSS shows the right one before hydration)", () => {
    const html = renderToString(<ColorModeToggle label="Dark mode" />);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("dark:hidden");
    expect(html).toContain("dark:block");
  });

  it("follows a change made elsewhere (the phone's setting via the head script)", async () => {
    const { unmount } = render(<ColorModeToggle label="Dark mode" />);
    await act(async () => document.documentElement.classList.add("dark"));
    expect(screen.getByRole("button", { name: "Dark mode" })).toHaveAttribute("aria-pressed", "true");
    unmount();
  });
});
