import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { BottomNav, type BottomNavItem } from "./bottom-nav";

// P6-T04: the unread badge on the Alerts tab.

const hook = vi.hoisted(() => ({ useUnreadCount: vi.fn((_enabled: boolean): number | null => null) }));
vi.mock("@/lib/hooks/use-unread-count", () => hook);
vi.mock("next/navigation", () => ({ usePathname: () => "/en/app/notifications" }));

const ITEMS: BottomNavItem[] = [
  { href: "/en/app", label: "Home", icon: "home", exact: true },
  { href: "/en/app/notifications", label: "Alerts", icon: "alerts", badge: "{count} unread" },
];
const badge = () => screen.queryByTestId("unread-badge");

beforeEach(() => hook.useUnreadCount.mockReset().mockReturnValue(null));

describe("BottomNav badge", () => {
  it("the unread count on the Alerts tab, read out with its label", () => {
    hook.useUnreadCount.mockReturnValue(3);
    render(<BottomNav label="App navigation" items={ITEMS} />);
    expect(hook.useUnreadCount).toHaveBeenCalledWith(true);
    expect(badge()).toHaveTextContent("3");
    expect(screen.getByRole("link", { name: "Alerts, 3 unread" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  });

  it("9+ for many; nothing at 0 or before the first answer", () => {
    hook.useUnreadCount.mockReturnValue(42);
    const view = render(<BottomNav label="App navigation" items={ITEMS} />);
    expect(badge()).toHaveTextContent("9+");
    expect(screen.getByRole("link", { name: "Alerts, 42 unread" })).toBeInTheDocument();

    hook.useUnreadCount.mockReturnValue(0);
    view.rerender(<BottomNav label="App navigation" items={ITEMS} />);
    expect(badge()).toBeNull();
    expect(screen.getByRole("link", { name: "Alerts" })).toHaveAccessibleName("Alerts");

    hook.useUnreadCount.mockReturnValue(null);
    view.rerender(<BottomNav label="App navigation" items={ITEMS} />);
    expect(badge()).toBeNull();
  });

  it("a nav without an Alerts badge doesn't ask", () => {
    render(<BottomNav label="App navigation" items={ITEMS.slice(0, 1)} />);
    expect(hook.useUnreadCount).toHaveBeenCalledWith(false);
  });
});
