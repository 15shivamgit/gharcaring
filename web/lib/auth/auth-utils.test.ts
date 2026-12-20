import { describe, expect, it } from "vitest";
import { acceptsTestOtp, getTestOtpConfig, isTestEmail } from "./test-otp";
import { isIndianMobileE164, placeholderEmail, toE164 } from "./phone";
import { uuidv7 } from "@/lib/db/ids";

const env = (vars: Record<string, string | undefined>) => vars as NodeJS.ProcessEnv;

describe("test OTP config", () => {
  it("is off when AUTH_TEST_OTP is missing or not 6 digits", () => {
    expect(getTestOtpConfig(env({ NODE_ENV: "development" }))).toBeNull();
    expect(getTestOtpConfig(env({ NODE_ENV: "development", AUTH_TEST_OTP: "1234" }))).toBeNull();
  });

  it("accepts the code for any number in development", () => {
    const cfg = getTestOtpConfig(env({ NODE_ENV: "development", AUTH_TEST_OTP: "123456" }))!;
    expect(acceptsTestOtp(cfg, "+919876543210", "123456")).toBe(true);
    expect(acceptsTestOtp(cfg, "+919876543210", "654321")).toBe(false);
  });

  it("is ignored in production unless an allow-list is set", () => {
    expect(getTestOtpConfig(env({ NODE_ENV: "production", AUTH_TEST_OTP: "123456" }))).toBeNull();
  });

  it("in production only allow-listed numbers work", () => {
    const cfg = getTestOtpConfig(
      env({ NODE_ENV: "production", AUTH_TEST_OTP: "123456", AUTH_TEST_PHONES: "9999900001, +919999900002" }),
    )!;
    expect(acceptsTestOtp(cfg, "+919999900001", "123456")).toBe(true);
    expect(acceptsTestOtp(cfg, "+919999900002", "123456")).toBe(true);
    expect(acceptsTestOtp(cfg, "+919876543210", "123456")).toBe(false);
  });

  it("supports a trailing * prefix entry (automated tests)", () => {
    const cfg = getTestOtpConfig(
      env({ NODE_ENV: "production", AUTH_TEST_OTP: "123456", AUTH_TEST_PHONES: "+9199999*" }),
    )!;
    expect(acceptsTestOtp(cfg, "+919999912345", "123456")).toBe(true);
    expect(acceptsTestOtp(cfg, "+919876543210", "123456")).toBe(false);
  });
});

describe("test e-mail addresses (P8-T16)", () => {
  it("development: any address unless a list is given", () => {
    const any = getTestOtpConfig(env({ NODE_ENV: "development", AUTH_TEST_OTP: "123456" }))!;
    expect(isTestEmail(any, "who@ever.in")).toBe(true);
    const listed = getTestOtpConfig(env({ NODE_ENV: "development", AUTH_TEST_OTP: "123456", AUTH_TEST_EMAILS: " QA@GharCare.in , *@example.test" }))!;
    expect(isTestEmail(listed, "qa@gharcare.in")).toBe(true);
    expect(isTestEmail(listed, "e2e-1@example.test")).toBe(true);
    expect(isTestEmail(listed, "someone@gmail.com")).toBe(false);
  });

  it("production: only listed addresses; none without a list; never without test OTP", () => {
    const none = getTestOtpConfig(env({ NODE_ENV: "production", AUTH_TEST_OTP: "123456", AUTH_TEST_PHONES: "9999900001" }))!;
    expect(isTestEmail(none, "who@ever.in")).toBe(false);
    const listed = getTestOtpConfig(env({ NODE_ENV: "production", AUTH_TEST_OTP: "123456", AUTH_TEST_PHONES: "9999900001", AUTH_TEST_EMAILS: "*@example.test" }))!;
    expect(isTestEmail(listed, "a@example.test")).toBe(true);
    expect(isTestEmail(null, "a@example.test")).toBe(false);
  });
});

describe("phone helpers", () => {
  it("validates Indian mobiles in E.164", () => {
    expect(isIndianMobileE164("+919876543210")).toBe(true);
    expect(isIndianMobileE164("+915876543210")).toBe(false);
    expect(isIndianMobileE164("9876543210")).toBe(false);
    expect(isIndianMobileE164("+15551234567")).toBe(false);
  });

  it("builds E.164 and the placeholder email", () => {
    expect(toE164("9876543210")).toBe("+919876543210");
    expect(placeholderEmail("+919876543210")).toBe("919876543210@phone.gharcare.invalid");
  });
});

describe("uuidv7", () => {
  it("has the v7 layout and sorts by time", () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_001);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a < b).toBe(true);
  });
});
