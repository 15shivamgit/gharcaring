import { describe, expect, it } from "vitest";
import {
  ACTIVE_COMPLAINT_STATUSES,
  COMPLAINT_WINDOW_DAYS,
  canMove,
  complaintBlock,
  complaintInput,
  customerSees,
  resolutionInput,
  staffNoteInput,
} from "./rules";

const done = new Date("2033-01-01T10:00:00Z");
const day = 24 * 60 * 60_000;

describe("complaint rules", () => {
  it("allow a completed booking for 7 days, once", () => {
    expect(COMPLAINT_WINDOW_DAYS).toBe(7);
    const booking = { status: "completed" as const, completedAt: done };
    expect(complaintBlock(booking, { exists: false, now: new Date(done.getTime() + 7 * day) })).toBeNull();
    expect(complaintBlock(booking, { exists: false, now: new Date(done.getTime() + 7 * day + 1) })).toBe("window_closed");
    expect(complaintBlock(booking, { exists: true, now: done })).toBe("exists");
    expect(complaintBlock({ status: "completed", completedAt: null }, { exists: false })).toBe("window_closed");
    expect(complaintBlock({ status: "assigned", completedAt: null }, { exists: false })).toBe("not_completed");
    expect(complaintBlock({ status: "completed", completedAt: new Date() }, { exists: false })).toBeNull();
  });

  it("check what the customer and staff send", () => {
    expect(complaintInput.safeParse({ category: "overcharge", description: "  He asked for 500 more.  " }).data).toEqual({ category: "overcharge", description: "He asked for 500 more." });
    expect(complaintInput.safeParse({ category: "late", description: "Came two hours late" }).success).toBe(false);
    expect(complaintInput.safeParse({ category: "other", description: "short" }).success).toBe(false);
    expect(complaintInput.safeParse({ category: "other", description: "x".repeat(1001) }).success).toBe(false);
    expect(complaintInput.safeParse({ category: "other", description: "Long enough text", extra: 1 }).success).toBe(false);
    expect(resolutionInput.safeParse("Refunded").success).toBe(false);
    expect(resolutionInput.safeParse("Refunded ₹300 to your UPI.").success).toBe(true);
    expect(staffNoteInput.safeParse("ok").success).toBe(true);
    expect(staffNoteInput.safeParse("   ").success).toBe(false);
  });

  it("move open → in progress → resolved, and back when reopened", () => {
    expect(canMove("open", "start")).toBe(true);
    expect(canMove("in_progress", "start")).toBe(false);
    expect(canMove("open", "resolve")).toBe(true);
    expect(canMove("in_progress", "resolve")).toBe(true);
    expect(canMove("resolved", "resolve")).toBe(false);
    expect(canMove("resolved", "reopen")).toBe(true);
    expect(canMove("in_progress", "reopen")).toBe(false);
    expect(ACTIVE_COMPLAINT_STATUSES).toEqual(["open", "in_progress"]);
  });

  it("show the customer only the main steps", () => {
    expect(customerSees("raised")).toBe(true);
    expect(customerSees("started")).toBe(true);
    expect(customerSees("resolved")).toBe(true);
    expect(customerSees("note")).toBe(false);
    expect(customerSees("reopened")).toBe(false);
  });
});
