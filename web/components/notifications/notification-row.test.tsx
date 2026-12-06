import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NotificationRow } from "./notification-row";

// P6-T04: one notification in the centre.

const client = vi.hoisted(() => ({ markNotificationsRead: vi.fn(async (_ids?: string[]) => 0 as number | null) }));
vi.mock("@/lib/notifications/client", () => client);

const props = {
  id: "n1",
  href: "/en/app/bookings/b1",
  title: "Technician assigned",
  body: "Ravi Kumar will come on Thu, 10 Dec.",
  time: "4:30 pm",
  dateTime: "2026-12-06T11:00:00.000Z",
  unreadLabel: "Unread",
};
const row = () => screen.getByTestId("notification");

beforeEach(() => client.markNotificationsRead.mockClear());

describe("NotificationRow", () => {
  it("unread: highlighted and announced; a tap opens the page and marks it read once", () => {
    render(<NotificationRow {...props} unread />);
    expect(row()).toHaveAttribute("href", props.href);
    expect(row()).toHaveAttribute("data-unread", "true");
    expect(screen.getByRole("link", { name: /Technician assigned.*Unread/ })).toBeInTheDocument();
    expect(screen.getByText("4:30 pm")).toHaveAttribute("datetime", props.dateTime);

    fireEvent.click(row());
    expect(client.markNotificationsRead).toHaveBeenCalledWith(["n1"]);
    expect(row()).not.toHaveAttribute("data-unread");
    expect(screen.queryByText("Unread")).toBeNull();
    fireEvent.click(row());
    expect(client.markNotificationsRead).toHaveBeenCalledTimes(1);
  });

  it("read: plain, and a tap only opens the page", () => {
    render(<NotificationRow {...props} unread={false} />);
    expect(row()).not.toHaveAttribute("data-unread");
    expect(screen.queryByText("Unread")).toBeNull();
    fireEvent.click(row());
    expect(client.markNotificationsRead).not.toHaveBeenCalled();
  });

  it("the server's word wins after a refresh (Mark all read)", () => {
    const view = render(<NotificationRow {...props} unread />);
    view.rerender(<NotificationRow {...props} unread={false} />);
    expect(row()).not.toHaveAttribute("data-unread");
  });
});
