import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { BookingSnapshot } from "@/lib/offline/bookings";
import { RememberBookings } from "./remember-bookings";

// P6-T08: a page keeps the bookings it shows on the phone.

const store = vi.hoisted(() => ({ rememberBookings: vi.fn() }));
vi.mock("@/lib/offline/bookings", () => store);

const one: BookingSnapshot = { id: "1", code: "GC1", nameEn: "AC", nameHi: "एसी", status: "assigned", scheduledDate: "2026-12-07", timeSlot: "09_12" };

beforeEach(() => vi.clearAllMocks());

describe("RememberBookings", () => {
  it("saves once per change of what the page shows, and renders nothing", () => {
    const { container, rerender } = render(<RememberBookings owner="u1" bookings={[one]} />);
    expect(container).toBeEmptyDOMElement();
    expect(store.rememberBookings).toHaveBeenCalledWith("u1", [one], { complete: false });
    rerender(<RememberBookings owner="u1" bookings={[{ ...one }]} />); // same data, new array
    expect(store.rememberBookings).toHaveBeenCalledTimes(1);
    rerender(<RememberBookings owner="u1" bookings={[]} complete />);
    expect(store.rememberBookings).toHaveBeenLastCalledWith("u1", [], { complete: true });
  });
});
