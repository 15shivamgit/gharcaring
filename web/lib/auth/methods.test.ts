import { describe, expect, it } from "vitest";
import { readGoogleConfig, signInMethods } from "./methods";

// P8-T16 (ADR-038): each extra sign-in method shows only when set up (or, WhatsApp / e-mail, in test-OTP mode).

const WHATSAPP = { MSG91_AUTH_KEY: "k", MSG91_WHATSAPP_NUMBER: "919800000000", MSG91_WHATSAPP_OTP_TEMPLATE: "otp" };
const EMAIL = { RESEND_API_KEY: "re", EMAIL_FROM: "no-reply@gharcare.in" };
const GOOGLE = { GOOGLE_CLIENT_ID: "id", GOOGLE_CLIENT_SECRET: "secret" };

describe("signInMethods", () => {
  it("nothing set up: SMS only", () => {
    expect(signInMethods({ NODE_ENV: "production" })).toEqual({ whatsapp: false, email: false, google: false });
  });

  it("each method from its own settings", () => {
    expect(signInMethods({ NODE_ENV: "production", ...WHATSAPP, ...EMAIL, ...GOOGLE })).toEqual({ whatsapp: true, email: true, google: true });
    expect(signInMethods({ NODE_ENV: "production", ...GOOGLE, GOOGLE_CLIENT_SECRET: "" }).google).toBe(false);
  });

  it("test-OTP mode offers WhatsApp and e-mail (nothing is sent), not Google", () => {
    expect(signInMethods({ NODE_ENV: "development", AUTH_TEST_OTP: "123456" })).toEqual({ whatsapp: true, email: true, google: false });
    // A production build with test phones but no test e-mail addresses: no e-mail tab.
    expect(signInMethods({ NODE_ENV: "production", AUTH_TEST_OTP: "123456", AUTH_TEST_PHONES: "9999900001" })).toEqual({ whatsapp: true, email: false, google: false });
    expect(signInMethods({ NODE_ENV: "production", AUTH_TEST_OTP: "123456", AUTH_TEST_PHONES: "9999900001", AUTH_TEST_EMAILS: "*@example.test" }).email).toBe(true);
  });
});

it("readGoogleConfig trims and needs both", () => {
  expect(readGoogleConfig({ GOOGLE_CLIENT_ID: " id ", GOOGLE_CLIENT_SECRET: " s " })).toEqual({ clientId: "id", clientSecret: "s" });
  expect(readGoogleConfig({ GOOGLE_CLIENT_ID: "id" })).toBeNull();
});
