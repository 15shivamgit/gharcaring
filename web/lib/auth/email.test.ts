import { describe, expect, it } from "vitest";
import { LOGIN_EMAIL_MAX, isPlaceholderEmail, normaliseLoginEmail } from "./email";

// P8-T16 (ADR-038): sign-in addresses — ASCII, ≤ 200 characters, never a `.invalid` placeholder.

describe("normaliseLoginEmail", () => {
  it("trims and lower-cases a normal address", () => {
    expect(normaliseLoginEmail("  Rahul.Kumar+home@Gmail.com ")).toBe("rahul.kumar+home@gmail.com");
    expect(normaliseLoginEmail("a@b.co.in")).toBe("a@b.co.in");
  });

  it.each([
    [42],
    [""],
    ["no-at-sign"],
    ["a@b"],
    ["a@@b.in"],
    ["a b@c.in"],
    ["a..b@c.in"],
    [".a@c.in"],
    ["rāhul@gmail.com"],
    ["राहुल@gmail.com"],
    ["919876543210@phone.gharcare.invalid"],
    ["x@whatever.invalid"],
    ["a@-b.in"],
    [`${"a".repeat(65)}@b.in`],
  ])("refuses %s", (value) => {
    expect(normaliseLoginEmail(value)).toBeNull();
  });

  it(`refuses more than ${LOGIN_EMAIL_MAX} characters`, () => {
    const domain = `${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.in`;
    expect(normaliseLoginEmail(`a@${domain}`)).toBe(`a@${domain}`);
    expect(normaliseLoginEmail(`${"a".repeat(20)}@${domain}`)).toBeNull();
  });
});

it("isPlaceholderEmail", () => {
  expect(isPlaceholderEmail("919876543210@phone.gharcare.invalid")).toBe(true);
  expect(isPlaceholderEmail("A@B.INVALID")).toBe(true);
  expect(isPlaceholderEmail("a@gmail.com")).toBe(false);
});
