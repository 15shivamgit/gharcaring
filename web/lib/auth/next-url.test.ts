import { describe, expect, it } from "vitest";
import { isCustomerIntent, postLoginPath, safeNextPath, withLocale } from "./next-url";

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

  it("sends a deleted account to the restore screen, whatever next says (P8-T02)", () => {
    const deletedAt = new Date();
    expect(postLoginPath({ role: "customer", ...done, deletedAt }, "hi", "/hi/app/bookings")).toBe("/hi/login/restore");
    expect(postLoginPath({ role: "mechanic", ...done, deletedAt }, "en", null)).toBe("/en/login/restore");
    expect(postLoginPath({ role: "customer", ...done, deletedAt: null }, "en", null)).toBe("/en/app");
  });
});

describe("saved language (P1-T06)", () => {
  const done = { fullName: "Ravi", consentAt: new Date() };

  it("lands an onboarded user in their saved language, keeping next", () => {
    expect(postLoginPath({ role: "customer", ...done, preferredLocale: "hi" }, "en", null)).toBe("/hi/app");
    expect(
      postLoginPath({ role: "customer", ...done, preferredLocale: "hi" }, "en", "/en/services/ac-repair?x=1"),
    ).toBe("/hi/services/ac-repair?x=1");
    expect(postLoginPath({ role: "mechanic", ...done, preferredLocale: "en" }, "hi", "/hi/app")).toBe("/en/partner");
  });

  it("keeps onboarding steps in the current language", () => {
    expect(postLoginPath({ role: null, fullName: null, consentAt: null, preferredLocale: "en" }, "hi", null)).toBe(
      "/hi/login/role",
    );
  });

  it("withLocale swaps only the first segment", () => {
    expect(withLocale("/en", "hi")).toBe("/hi");
    expect(withLocale("/en/app/profile", "hi")).toBe("/hi/app/profile");
    expect(withLocale("/hi?x=1", "en")).toBe("/en?x=1");
    expect(withLocale("/hi/en/x", "en")).toBe("/en/en/x");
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
