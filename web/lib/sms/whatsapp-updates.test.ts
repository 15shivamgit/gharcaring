import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MSG91_WHATSAPP_URL,
  isPartnerWhatsAppTemplate,
  isWhatsAppTemplate,
  partnerWhatsAppTemplateFor,
  readWhatsAppConfig,
  sendWhatsAppTemplate,
  wantsWhatsApp,
  whatsAppBody,
  whatsAppEnvName,
  whatsAppMaxAgeMs,
  whatsAppReady,
  whatsAppTemplateName,
  whatsAppText,
  whatsAppValues,
  type WhatsAppFacts,
} from "./whatsapp-updates";

// P9-T05 (05 §3.3): WhatsApp booking updates through MSG91's template API.

const ENV = {
  MSG91_AUTH_KEY: "key-1",
  MSG91_WHATSAPP_NUMBER: "+919800000000",
  MSG91_WHATSAPP_TEMPLATE_BOOKING_CONFIRMED: "gc_booking_confirmed",
  MSG91_WHATSAPP_TEMPLATE_BOOKING_CONFIRMED_HI: "gc_booking_confirmed",
  MSG91_WHATSAPP_TEMPLATE_ON_THE_WAY: "gc_on_the_way",
  MSG91_WHATSAPP_TEMPLATE_JOB_COMPLETED: "Bad Name",
};

const FACTS: WhatsAppFacts = {
  code: "GC-7K2M",
  date: "2026-12-08",
  slot: "12_15",
  link: "https://gharcare.in/track?code=GC-7K2M",
  mechanicName: "राजू  शर्मा\n",
  mechanicPhone: "+919811112222",
  otp: "4826",
  totalDuePaise: 125050,
  service: "AC Repair",
  area: "Vishnupur",
  jobLink: "https://gharcare.in/hi/partner/jobs/j1",
};

const answer = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status }));

afterEach(() => vi.restoreAllMocks());

describe("config", () => {
  it("needs the key and the number; a template only with a valid name; Hindi falls back to English", () => {
    const config = readWhatsAppConfig(ENV);
    expect(config).toEqual({
      authKey: "key-1",
      number: "919800000000",
      templates: {
        booking_confirmed: { en: { name: "gc_booking_confirmed", language: "en" }, hi: { name: "gc_booking_confirmed", language: "hi" } },
        on_the_way: { en: { name: "gc_on_the_way", language: "en" }, hi: null },
      },
    });
    expect(whatsAppTemplateName(config, "booking_confirmed", "hi")).toEqual({ name: "gc_booking_confirmed", language: "hi" });
    expect(whatsAppTemplateName(config, "on_the_way", "hi")).toEqual({ name: "gc_on_the_way", language: "en" });
    expect(whatsAppTemplateName(config, "job_completed", "en")).toBeNull();
    expect(whatsAppTemplateName(null, "on_the_way", "en")).toBeNull();
    expect(readWhatsAppConfig({ ...ENV, MSG91_WHATSAPP_LANGUAGE: "en_US" })?.templates.on_the_way?.en.language).toBe("en_US");
    expect(readWhatsAppConfig({ ...ENV, MSG91_WHATSAPP_LANGUAGE: "english!" })?.templates.on_the_way?.en.language).toBe("en");
    expect(readWhatsAppConfig({ ...ENV, MSG91_AUTH_KEY: " " })).toBeNull();
    expect(readWhatsAppConfig({ ...ENV, MSG91_WHATSAPP_NUMBER: "98-00" })).toBeNull();
    expect(readWhatsAppConfig({ MSG91_AUTH_KEY: "k" })).toBeNull();
    expect(whatsAppEnvName("technician_assigned")).toBe("MSG91_WHATSAPP_TEMPLATE_TECHNICIAN_ASSIGNED");
  });

  it("ready only when the update's template is set", () => {
    expect(whatsAppReady("on_the_way", ENV)).toBe(true);
    expect(whatsAppReady("revisit_approved", ENV)).toBe(false);
    expect(whatsAppReady("on_the_way", {})).toBe(false);
    vi.stubEnv("MSG91_AUTH_KEY", "");
    expect(whatsAppReady("on_the_way")).toBe(false);
    vi.unstubAllEnvs();
  });

  it("the five booking updates and three partner job updates; not the partner welcome", () => {
    expect(isWhatsAppTemplate("revisit_approved")).toBe(true);
    expect(isWhatsAppTemplate("partner_job_cancelled")).toBe(true);
    expect(isWhatsAppTemplate("partner_welcome")).toBe(false);
    expect(isPartnerWhatsAppTemplate("partner_job_assigned")).toBe(true);
    expect(isPartnerWhatsAppTemplate("on_the_way")).toBe(false);
  });

  it("which technician notices have a WhatsApp twin (offers stay push only)", () => {
    expect(partnerWhatsAppTemplateFor("job_assigned")).toBe("partner_job_assigned");
    expect(partnerWhatsAppTemplateFor("job_rescheduled")).toBe("partner_job_rescheduled");
    expect(partnerWhatsAppTemplateFor("job_cancelled")).toBe("partner_job_cancelled");
    expect(partnerWhatsAppTemplateFor("job_removed")).toBe("partner_job_cancelled");
    expect(partnerWhatsAppTemplateFor("offer_sent")).toBeNull();
    expect(partnerWhatsAppTemplateFor("job_reminder")).toBeNull();
  });

  it("too late: on the way after 30 min, partners and the rest after 12 h", () => {
    expect(whatsAppMaxAgeMs("on_the_way")).toBe(30 * 60_000);
    expect(whatsAppMaxAgeMs("booking_confirmed")).toBe(12 * 60 * 60_000);
    expect(whatsAppMaxAgeMs("partner_job_rescheduled")).toBe(12 * 60 * 60_000);
  });

  it("goes only to opted-in customers while on and set up", () => {
    expect(wantsWhatsApp({ enabled: true, optedIn: true, ready: true })).toBe(true);
    expect(wantsWhatsApp({ enabled: false, optedIn: true, ready: true })).toBe(false);
    expect(wantsWhatsApp({ enabled: true, optedIn: false, ready: true })).toBe(false);
    expect(wantsWhatsApp({ enabled: true, optedIn: true, ready: false })).toBe(false);
  });
});

describe("values", () => {
  it("one line, single spaces, 60 characters at most", () => {
    expect(whatsAppText("  Ravi\t\nKumar  ", "Technician")).toBe("Ravi Kumar");
    expect(whatsAppText(" \n ", "Technician")).toBe("Technician");
    expect(whatsAppText("x".repeat(80), "T")).toHaveLength(60);
  });

  it("in the order of each template's text; Unicode kept", () => {
    expect(whatsAppValues("booking_confirmed", FACTS)).toEqual(["GC-7K2M", "8 Dec", "12 – 3 PM", "https://gharcare.in/track?code=GC-7K2M"]);
    expect(whatsAppValues("technician_assigned", FACTS)).toEqual(["राजू शर्मा", "9811112222", "GC-7K2M", "4826"]);
    expect(whatsAppValues("on_the_way", FACTS)).toEqual(["राजू शर्मा", "GC-7K2M"]);
    expect(whatsAppValues("job_completed", FACTS)).toEqual(["GC-7K2M", "₹1,250.50"]);
    expect(whatsAppValues("revisit_approved", { ...FACTS, slot: "09_12" })).toEqual(["GC-7K2M", "8 Dec", "9 AM – 12 PM"]);
  });

  it("partner job updates: code, service, day, slot, area and the job page", () => {
    expect(whatsAppValues("partner_job_assigned", FACTS)).toEqual(["GC-7K2M", "AC Repair", "8 Dec", "12 – 3 PM", "Vishnupur", "https://gharcare.in/hi/partner/jobs/j1"]);
    expect(whatsAppValues("partner_job_assigned", { ...FACTS, service: "", area: " " })).toEqual(["GC-7K2M", "Repair", "8 Dec", "12 – 3 PM", "—", FACTS.jobLink]);
    expect(whatsAppValues("partner_job_rescheduled", { ...FACTS, slot: "15_18" })).toEqual(["GC-7K2M", "8 Dec", "3 – 6 PM", FACTS.jobLink]);
    expect(whatsAppValues("partner_job_cancelled", { ...FACTS, slot: "18_20" })).toEqual(["GC-7K2M", "8 Dec", "6 – 8 PM"]);
  });

  it("null when the booking can't fill them yet", () => {
    expect(whatsAppValues("technician_assigned", { ...FACTS, otp: null })).toBeNull();
    expect(whatsAppValues("technician_assigned", { ...FACTS, mechanicPhone: null })).toBeNull();
    expect(whatsAppValues("on_the_way", { ...FACTS, mechanicName: null })).toBeNull();
  });
});

describe("sending", () => {
  const config = readWhatsAppConfig(ENV)!;
  const name = { name: "gc_on_the_way", language: "en" };

  it("posts the template with body_1…n to MSG91", async () => {
    const fetchImpl = answer(200, { status: "success", hasError: false, request_id: "req-9" });
    expect(await sendWhatsAppTemplate(config, name, "+919876543210", ["Ravi", "GC-1"], { fetchImpl })).toEqual({ ok: true, ref: "req-9" });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(MSG91_WHATSAPP_URL);
    expect(init?.headers).toMatchObject({ authkey: "key-1" });
    expect(JSON.parse(init?.body as string)).toEqual(whatsAppBody("919800000000", name, "+919876543210", ["Ravi", "GC-1"]));
    expect(whatsAppBody("919800000000", name, "+919876543210", ["Ravi", "GC-1"]).payload.template).toEqual({
      name: "gc_on_the_way",
      language: { code: "en", policy: "deterministic" },
      to_and_components: [{ to: ["919876543210"], components: { body_1: { type: "text", value: "Ravi" }, body_2: { type: "text", value: "GC-1" } } }],
    });
  });

  it("no request id is fine", async () => {
    expect(await sendWhatsAppTemplate(config, name, "+919876543210", ["a"], { fetchImpl: answer(200, { status: "success" }) })).toEqual({ ok: true, ref: null });
  });

  it("refused, an error flag, no JSON, offline or slow: a short reason", async () => {
    expect(await sendWhatsAppTemplate(config, name, "+91", [], { fetchImpl: answer(400, { status: "fail" }) })).toEqual({ ok: false, error: "http_400" });
    expect(await sendWhatsAppTemplate(config, name, "+91", [], { fetchImpl: answer(200, { status: "success", hasError: true }) })).toEqual({ ok: false, error: "http_200_error" });
    const notJson = vi.fn<typeof fetch>(async () => new Response("<html>", { status: 502 }));
    expect(await sendWhatsAppTemplate(config, name, "+91", [], { fetchImpl: notJson })).toEqual({ ok: false, error: "http_502" });
    const offline = vi.fn<typeof fetch>(async () => Promise.reject(new TypeError("fetch failed")));
    expect(await sendWhatsAppTemplate(config, name, "+91", [], { fetchImpl: offline })).toEqual({ ok: false, error: "network" });
    const slow = vi.fn<typeof fetch>(async () => Promise.reject(Object.assign(new Error("t"), { name: "TimeoutError" })));
    expect(await sendWhatsAppTemplate(config, name, "+91", [], { fetchImpl: slow })).toEqual({ ok: false, error: "timeout" });
    const nothing = vi.fn<typeof fetch>(async () => Promise.reject(null));
    expect(await sendWhatsAppTemplate(config, name, "+91", [], { fetchImpl: nothing })).toEqual({ ok: false, error: "network" });
  });

  it("uses the global fetch by default", async () => {
    const fetchImpl = answer(200, { status: "success" });
    vi.stubGlobal("fetch", fetchImpl);
    expect(await sendWhatsAppTemplate(config, name, "+919876543210", ["a"])).toEqual({ ok: true, ref: null });
    vi.unstubAllGlobals();
  });
});
