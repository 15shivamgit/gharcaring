import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MarkAllRead } from "./mark-all-read";

// P6-T04: "Mark all read".

const client = vi.hoisted(() => ({ markNotificationsRead: vi.fn(async (_ids?: string[]) => 0 as number | null) }));
vi.mock("@/lib/notifications/client", () => client);
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const button = () => screen.getByRole("button", { name: "Mark all read" });

beforeEach(() => vi.clearAllMocks());

describe("MarkAllRead", () => {
  it("marks every one read, then reloads the list", async () => {
    render(<MarkAllRead label="Mark all read" />);
    await act(async () => void fireEvent.click(button()));
    expect(client.markNotificationsRead).toHaveBeenCalledWith();
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("busy while it works; a failure leaves the list as it is", async () => {
    let answer: (n: number | null) => void = () => undefined;
    client.markNotificationsRead.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    render(<MarkAllRead label="Mark all read" />);
    await act(async () => void fireEvent.click(button()));
    expect(button()).toBeDisabled();
    await act(async () => answer(null));
    expect(button()).toBeEnabled();
    expect(router.refresh).not.toHaveBeenCalled();
  });
});
