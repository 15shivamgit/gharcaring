import { describe, expect, it } from "vitest";
import { eventPayload } from "./events";
import { analyticsPath } from "@/components/analytics/page-view-tracker";
import { createRateLimiter } from "@/lib/utils/rate-limit";

const anonId = "0123456789abcdef0123";

describe("analytics payload (ADR-018)", () => {
  it("accepts an allow-listed event with non-personal props", () => {
    const r = eventPayload.safeParse({ event: "booking_step_viewed", anonId, props: { step: 1, service: "ac-repair", locale: "en" } });
    expect(r.success).toBe(true);
    expect(eventPayload.parse({ event: "page_view", anonId }).props).toEqual({});
  });

  it("banner_clicked: the banner's id may be a UUID even with a run of digits", () => {
    const banner = "01934567-8901-7234-8567-890123456789";
    expect(eventPayload.parse({ event: "banner_clicked", anonId, props: { banner, surface: "app_home" } }).props).toEqual({ banner, surface: "app_home" });
    expect(eventPayload.safeParse({ event: "banner_clicked", anonId, props: { banner: "9876543210" } }).success).toBe(false);
  });

  it("maps events (P4-T03): a failed search's length and how a pin was set, never the text", () => {
    const failed = { surface: "address_picker", outcome: "no_results", city: "begusarai", query_length: 12 };
    expect(eventPayload.parse({ event: "maps_lookup_failed", anonId, props: failed }).props).toEqual(failed);
    const pin = { method: "drag", outcome: "not_found", city: "begusarai" };
    expect(eventPayload.parse({ event: "address_pin_set", anonId, props: pin }).props).toEqual(pin);
    expect(eventPayload.safeParse({ event: "maps_lookup_failed", anonId, props: { query: "Ward 12 Vishnupur" } }).success).toBe(false);
  });

  it("rejects unknown event names", () => {
    expect(eventPayload.safeParse({ event: "user_signed_up", anonId }).success).toBe(false);
  });

  it("rejects personal-data props: unknown keys, phones, e-mails, query strings", () => {
    const bad = [
      { phone: "9876543210" },
      { name: "Ravi" },
      { lat: 25.41 },
      { source: "98765 43210" },
      { source: "+91-98765-43210" },
      { city: "a@b.in" },
      { path: "/en/login?phone=9876543210" },
    ];
    for (const props of bad) expect(eventPayload.safeParse({ event: "page_view", anonId, props }).success, JSON.stringify(props)).toBe(false);
  });

  it("rejects bad anon ids, extra fields and too many props", () => {
    expect(eventPayload.safeParse({ event: "page_view", anonId: "x" }).success).toBe(false);
    expect(eventPayload.safeParse({ event: "page_view", anonId, userId: "u1" }).success).toBe(false);
    const nine = { path: "/", locale: "en", step: 1, service: "s", city: "c", surface: "app", source: "x", outcome: "y", method: "z" };
    expect(eventPayload.safeParse({ event: "page_view", anonId, props: nine }).success).toBe(false);
  });

  it("page paths: record ids become :id", () => {
    expect(analyticsPath("/en/app/bookings/0193a7c4-1b2c-7d3e-8f40-123456789abc")).toBe("/en/app/bookings/:id");
    expect(eventPayload.safeParse({ event: "page_view", anonId, props: { path: "/en/app/bookings/:id" } }).success).toBe(true);
  });
});

describe("rate limiter", () => {
  it("allows `limit` hits per window per key", () => {
    const allow = createRateLimiter({ limit: 2, windowMs: 1000 });
    expect([allow("a", 0), allow("a", 1), allow("a", 2), allow("b", 2)]).toEqual([true, true, false, true]);
    expect(allow("a", 1001)).toBe(true);
  });
});
