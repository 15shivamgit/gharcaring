import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MenuAnchor } from "./menu-link";
import type { MenuLink } from "@/lib/cms/menus";

// AC-T19 (09 §7.10): one menu link — site page, outside address, text only, new tab, "New".

const t = { newTab: "(opens in a new tab)", badge: "New" };
const link = (extra: Partial<MenuLink>): MenuLink => ({ id: "a", label: "Careers", href: "/en/careers", external: false, newTab: false, badge: false, children: [], ...extra });

describe("MenuAnchor", () => {
  it("a site page; with New and a new tab", () => {
    const { rerender } = render(<MenuAnchor link={link({})} t={t} className="x" />);
    const a = screen.getByRole("link", { name: "Careers" });
    expect(a).toHaveAttribute("href", "/en/careers");
    expect(a).toHaveClass("x");
    expect(a).not.toHaveAttribute("target");
    rerender(<MenuAnchor link={link({ newTab: true, badge: true })} t={t} />);
    const b = screen.getByRole("link", { name: "Careers New (opens in a new tab)" });
    expect(b).toHaveAttribute("target", "_blank");
    expect(b).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("an outside address, in this tab or a new one", () => {
    const { rerender } = render(<MenuAnchor link={link({ href: "https://example.org/jobs", external: true })} t={t} />);
    const a = screen.getByRole("link", { name: "Careers" });
    expect(a).toHaveAttribute("href", "https://example.org/jobs");
    expect(a).toHaveAttribute("rel", "noopener noreferrer");
    expect(a).not.toHaveAttribute("target");
    rerender(<MenuAnchor link={link({ href: "https://example.org/jobs", external: true, newTab: true })} t={t} />);
    expect(screen.getByRole("link")).toHaveAttribute("target", "_blank");
  });

  it("no address: text (a city)", () => {
    render(<MenuAnchor link={link({ label: "Patna", href: null })} t={t} className="y" />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Patna")).toHaveClass("y");
  });
});
