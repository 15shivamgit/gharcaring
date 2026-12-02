import { describe, expect, it } from "vitest";
import { isCustomerIntent, postLoginPath, safeNextPath } from "./next-url";

describe("safeNextPath", () => {
  it("keeps same-site app paths", () => {
    expect(safeNextPath("/en/services/ac-repair")).toBe("/en/services/ac-repair");
    expect(safeNextPath("/hi/app/bookings?tab=open")).toBe("/hi/app/bookings?tab=open");
  });

  it.each([
    "https://evil.com",
    "//evil.com/en",
    "/\\evil.com",
    "javascript:alert(1)",
    "/fr/app",
    "/en/login",
    "/en/login/verify",
    "",
    42,
    null,
  ])("rejects %s", (value) => {
    expect(safeNextPath(value)).toBeNull();
  });
});

describe("postLoginPath", () => {
  const done = { fullName: "Ravi", consentAt: new Date() };

  it("sends new users to the role page, keeping next", () => {
    expect(postLoginPath({ role: null, fullName: null, consentAt: null }, "en", "/en/services/ac-repair")).toBe(
      "/en/login/role?next=%2Fen%2Fservices%2Fac-repair",
    );
  });

  it("asks for name + consent before anything else", () => {
    expect(postLoginPath({ role: "customer", fullName: null, consentAt: null }, "hi", null)).toBe("/hi/login/profile");
    expect(postLoginPath({ role: "customer", fullName: "Ravi", consentAt: null }, "en", null)).toBe("/en/login/profile");
  });

  it("returns to next when the role may see it", () => {
    expect(postLoginPath({ role: "customer", ...done }, "en", "/en/services/ac-repair")).toBe("/en/services/ac-repair");
    expect(postLoginPath({ role: "customer", ...done }, "en", "/en/app/bookings")).toBe("/en/app/bookings");
  });

  it("ignores next pointing at another role's surface", () => {
    expect(postLoginPath({ role: "customer", ...done }, "en", "/en/admin")).toBe("/en/app");
    expect(postLoginPath({ role: "mechanic", ...done }, "en", "/en/app")).toBe("/en/partner");
  });

  it("goes to the role's home by default", () => {
    expect(postLoginPath({ role: "customer", ...done }, "en", null)).toBe("/en/app");
    expect(postLoginPath({ role: "mechanic", ...done }, "hi", null)).toBe("/hi/partner");
    expect(postLoginPath({ role: "admin", ...done }, "en", null)).toBe("/en/admin");
  });
});

describe("isCustomerIntent", () => {
  it("is true for service and customer-app destinations", () => {
    expect(isCustomerIntent("/en/services/ac-repair")).toBe(true);
    expect(isCustomerIntent("/hi/app/bookings")).toBe(true);
    expect(isCustomerIntent("/en/app")).toBe(true);
  });

  it("is false otherwise", () => {
    expect(isCustomerIntent(null)).toBe(false);
    expect(isCustomerIntent("/en/partner")).toBe(false);
    expect(isCustomerIntent("/en")).toBe(false);
    expect(isCustomerIntent("/en/apple")).toBe(false);
  });
});
