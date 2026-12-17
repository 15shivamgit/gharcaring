import { describe, expect, it } from "vitest";
import { readOtpSmsConfig, readSmsConfig, smsReady, smsTemplateId, templateEnvName } from "./config";

// P6-T10 (05 §3.1): MSG91 settings come from the environment; anything missing turns that part off.

const ENV = {
  MSG91_AUTH_KEY: " key-123 ",
  MSG91_TEMPLATE_BOOKING_CONFIRMED: "tpl_en_1",
  MSG91_TEMPLATE_BOOKING_CONFIRMED_HI: "tpl_hi_1",
  MSG91_TEMPLATE_ON_THE_WAY: "tpl_en_3",
  MSG91_TEMPLATE_JOB_COMPLETED: "not a valid id!",
};

describe("readOtpSmsConfig (P1-T02)", () => {
  it("needs the auth key and a valid OTP template id", () => {
    expect(readOtpSmsConfig({ MSG91_AUTH_KEY: " k ", MSG91_TEMPLATE_ID: " t-1 " })).toEqual({ authKey: "k", templateId: "t-1" });
    expect(readOtpSmsConfig({ MSG91_AUTH_KEY: "k" })).toBeNull();
    expect(readOtpSmsConfig({ MSG91_TEMPLATE_ID: "t-1" })).toBeNull();
    expect(readOtpSmsConfig({ MSG91_AUTH_KEY: "k", MSG91_TEMPLATE_ID: "bad id!" })).toBeNull();
  });
});

describe("readSmsConfig", () => {
  it("no auth key → SMS off", () => {
    expect(readSmsConfig({})).toBeNull();
    expect(readSmsConfig({ MSG91_AUTH_KEY: "  " })).toBeNull();
  });

  it("keeps the ids that are set and well-formed", () => {
    expect(readSmsConfig(ENV)).toEqual({
      authKey: "key-123",
      templates: { booking_confirmed: { en: "tpl_en_1", hi: "tpl_hi_1" }, on_the_way: { en: "tpl_en_3", hi: null } },
    });
  });

  it("reads the real environment by default", () => {
    const before = process.env.MSG91_AUTH_KEY;
    delete process.env.MSG91_AUTH_KEY;
    try {
      expect(readSmsConfig()).toBeNull();
      expect(smsReady("booking_confirmed")).toBe(false);
    } finally {
      if (before !== undefined) process.env.MSG91_AUTH_KEY = before;
    }
  });
});

describe("smsTemplateId", () => {
  const config = readSmsConfig(ENV);
  it("the Hindi template for Hindi readers when there is one, else English", () => {
    expect(smsTemplateId(config, "booking_confirmed", "hi")).toBe("tpl_hi_1");
    expect(smsTemplateId(config, "booking_confirmed", "en")).toBe("tpl_en_1");
    expect(smsTemplateId(config, "on_the_way", "hi")).toBe("tpl_en_3");
  });

  it("null when SMS or the template is off", () => {
    expect(smsTemplateId(null, "booking_confirmed", "en")).toBeNull();
    expect(smsTemplateId(config, "job_completed", "en")).toBeNull();
    expect(smsTemplateId(config, "partner_welcome", "en")).toBeNull();
  });
});

it("smsReady and the env names", () => {
  expect(smsReady("on_the_way", ENV)).toBe(true);
  expect(smsReady("technician_assigned", ENV)).toBe(false);
  expect(templateEnvName("partner_welcome")).toBe("MSG91_TEMPLATE_PARTNER_WELCOME");
});
