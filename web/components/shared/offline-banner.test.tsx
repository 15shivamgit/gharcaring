import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { OfflineBanner } from "./offline-banner";

// The global offline strip; P6-T08: the page refreshes when the connection comes back.

const net = vi.hoisted(() => ({ offline: false }));
vi.mock("next/offline", () => ({ useOffline: () => net.offline }));
const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const MESSAGE = "You are offline. Some actions are paused until you reconnect.";

beforeEach(() => {
  vi.clearAllMocks();
  net.offline = false;
});

describe("OfflineBanner", () => {
  it("hidden while online; never offline, never refreshed", () => {
    const { rerender } = render(<OfflineBanner message={MESSAGE} />);
    expect(screen.queryByRole("status")).toBeNull();
    rerender(<OfflineBanner message={MESSAGE} />);
    expect(router.refresh).not.toHaveBeenCalled();
  });

  it("says so while offline; back online it goes and the page refreshes once", () => {
    net.offline = true;
    const { rerender } = render(<OfflineBanner message={MESSAGE} />);
    expect(screen.getByRole("status")).toHaveTextContent(MESSAGE);
    expect(router.refresh).not.toHaveBeenCalled();
    net.offline = false;
    rerender(<OfflineBanner message={MESSAGE} />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    rerender(<OfflineBanner message={MESSAGE} />);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
