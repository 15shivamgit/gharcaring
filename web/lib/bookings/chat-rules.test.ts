import { describe, expect, it } from "vitest";
import { CHAT_AFTER_END_MS, CHAT_TECH_READ_MS, chatFrom, chatOpen, chatPreview, customerMayReadChat, technicianMayReadChat, type ChatBooking } from "./chat-rules";

// P9-T11 (06 §19.1): when the chat is open, who reads it, and the notice's preview.

const NOW = new Date("2026-12-26T10:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const b = (over: Partial<ChatBooking> = {}): ChatBooking => ({ status: "assigned", mechanicId: "m1", completedAt: null, cancelledAt: null, ...over });

describe("chatOpen", () => {
  it("is open while a technician is on the job", () => {
    for (const status of ["assigned", "on_the_way", "arrived", "inspecting", "estimate_sent", "in_repair"] as const) expect(chatOpen(b({ status }), NOW)).toBe(true);
  });

  it("is closed with nobody assigned", () => {
    expect(chatOpen(b({ status: "pending", mechanicId: null }), NOW)).toBe(false);
    expect(chatOpen(b({ mechanicId: null }), NOW)).toBe(false);
  });

  it("stays open 24 h after completion or cancellation", () => {
    expect(chatOpen(b({ status: "completed", completedAt: ago(CHAT_AFTER_END_MS - 1) }), NOW)).toBe(true);
    expect(chatOpen(b({ status: "completed", completedAt: ago(CHAT_AFTER_END_MS) }), NOW)).toBe(false);
    expect(chatOpen(b({ status: "cancelled", cancelledAt: ago(60_000) }), NOW)).toBe(true);
    expect(chatOpen(b({ status: "cancelled", cancelledAt: ago(CHAT_AFTER_END_MS + 1) }), NOW)).toBe(false);
    // An ended booking without its time (shouldn't happen) is closed; pending is never "ended".
    expect(chatOpen(b({ status: "completed" }), NOW)).toBe(false);
    expect(chatOpen(b({ status: "pending", completedAt: ago(1) }), NOW)).toBe(false);
  });

  it("uses the current time by default", () => {
    expect(chatOpen(b())).toBe(true);
  });
});

describe("who reads", () => {
  it("the booking's technician reads while on the job and 7 days after the end; nobody else", () => {
    expect(technicianMayReadChat(b(), "m1", NOW)).toBe(true);
    expect(technicianMayReadChat(b(), "m2", NOW)).toBe(false);
    expect(technicianMayReadChat(b({ status: "completed", completedAt: ago(CHAT_TECH_READ_MS - 1) }), "m1", NOW)).toBe(true);
    expect(technicianMayReadChat(b({ status: "cancelled", cancelledAt: ago(CHAT_TECH_READ_MS) }), "m1", NOW)).toBe(false);
    expect(technicianMayReadChat(b({ status: "completed" }), "m1", NOW)).toBe(false);
    expect(technicianMayReadChat(b(), "m1")).toBe(true);
  });

  it("the customer reads once a technician is assigned, or while there are messages", () => {
    expect(customerMayReadChat({ mechanicId: "m1" }, false)).toBe(true);
    expect(customerMayReadChat({ mechanicId: null }, true)).toBe(true);
    expect(customerMayReadChat({ mechanicId: null }, false)).toBe(false);
  });

  it("a message is mine, or the other side's role", () => {
    expect(chatFrom({ senderId: "u1", senderRole: "customer" }, "u1")).toBe("me");
    expect(chatFrom({ senderId: "u1", senderRole: "customer" }, "m1")).toBe("customer");
    expect(chatFrom({ senderId: "m1", senderRole: "technician" }, "u1")).toBe("technician");
  });
});

describe("chatPreview", () => {
  it("one line of at most 80 characters", () => {
    expect(chatPreview("  Gate no. 2\n\nnear   the temple ")).toBe("Gate no. 2 near the temple");
    const long = "x".repeat(100);
    expect(chatPreview(long)).toBe(`${"x".repeat(79)}…`);
    expect(chatPreview("y".repeat(80))).toBe("y".repeat(80));
  });
});
