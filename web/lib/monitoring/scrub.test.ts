import { describe, expect, it } from "vitest";
import { scrubPath, scrubText, scrubValue } from "./scrub";

// P8-T08 (guides/05 §2): error reports carry no phone numbers, addresses, OTPs, coordinates or tokens.

describe("scrub", () => {
  it("masks personal data in text", () => {
    expect(scrubText("call +91 98765 43210 or 9876543210, mail a.b@x.in")).toBe("call [phone] or [phone], mail [email]");
    expect(scrubText("at 25.418234,86.127211 otp 123456 pin 851134")).toBe("at [coord],[coord] otp [number] pin [number]");
    expect(scrubText(`token ${"a".repeat(45)} end`)).toBe("token [secret] end");
    expect(scrubText("booking 01a2b3c4-0000-7000-8000-000000000001 failed at line 12")).toBe("booking 01a2b3c4-0000-7000-8000-000000000001 failed at line 12");
    expect(scrubText("v1.2.3 and 12345 and 1234567")).toBe("v1.2.3 and 12345 and 1234567");
  });

  it("cuts the query string from paths", () => {
    expect(scrubPath("/en/app/bookings/b1?phone=9876543210#x")).toBe("/en/app/bookings/b1");
    expect(scrubPath("/hi/track/9876543210")).toBe("/hi/track/[phone]");
  });

  it("drops private keys, masks strings, caps depth and size", () => {
    const value = { customerPhone: "9876543210", fullName: "Ravi", address_line1: "x", lat: 1, note: "ring 9876543210", nested: { a: { b: { c: { d: 1 } } } }, list: Array.from({ length: 25 }, (_, i) => i), n: 5, ok: true, nothing: null };
    const out = scrubValue(value) as Record<string, unknown>;
    expect(out).toMatchObject({ customerPhone: "[private]", fullName: "[private]", address_line1: "[private]", lat: "[private]", note: "ring [phone]", n: 5, ok: true, nothing: null });
    expect(out.nested).toEqual({ a: { b: { c: "[…]" } } });
    expect(out.list).toHaveLength(20);
    expect(scrubValue("x ".repeat(1500))).toHaveLength(2000);
    expect(Object.keys(scrubValue(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, i]))) as object)).toHaveLength(30);
  });
});
