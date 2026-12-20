import { afterEach, describe, expect, it, vi } from "vitest";
import { APIError } from "better-auth/api";
import { MSG91_WHATSAPP_URL, readWhatsAppOtpConfig, sendOtpWhatsApp, whatsAppOtpBody } from "./whatsapp";

// P8-T16 (05 §3.2): the sign-in code on WhatsApp through MSG91's template API.

const ENV = { MSG91_AUTH_KEY: "key-1", MSG91_WHATSAPP_NUMBER: "+919800000000", MSG91_WHATSAPP_OTP_TEMPLATE: "gharcare_login_otp" };
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

afterEach(() => vi.restoreAllMocks());

async function failure(p: Promise<unknown>) {
  const error = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(APIError);
  return error as APIError;
}

describe("readWhatsAppOtpConfig", () => {
  it("needs the key, a number and a template name; defaults English, button off", () => {
    expect(readWhatsAppOtpConfig(ENV)).toEqual({ authKey: "key-1", number: "919800000000", template: "gharcare_login_otp", language: "en", button: false });
    expect(readWhatsAppOtpConfig({ ...ENV, MSG91_WHATSAPP_OTP_LANGUAGE: "hi", MSG91_WHATSAPP_OTP_BUTTON: "ON" })).toMatchObject({ language: "hi", button: true });
    expect(readWhatsAppOtpConfig({ ...ENV, MSG91_WHATSAPP_OTP_LANGUAGE: "english!" })?.language).toBe("en");
    expect(readWhatsAppOtpConfig({ ...ENV, MSG91_AUTH_KEY: "" })).toBeNull();
    expect(readWhatsAppOtpConfig({ ...ENV, MSG91_WHATSAPP_NUMBER: "98-00" })).toBeNull();
    expect(readWhatsAppOtpConfig({ ...ENV, MSG91_WHATSAPP_OTP_TEMPLATE: "Bad Name" })).toBeNull();
    expect(readWhatsAppOtpConfig({})).toBeNull();
  });
});

describe("whatsAppOtpBody", () => {
  it("puts the code in body_1, and in button_1 when the template has the Copy code button", () => {
    const config = readWhatsAppOtpConfig(ENV)!;
    const body = whatsAppOtpBody(config, "+919876543210", "482915");
    expect(body).toEqual({
      integrated_number: "919800000000",
      content_type: "template",
      payload: {
        messaging_product: "whatsapp",
        type: "template",
        template: {
          name: "gharcare_login_otp",
          language: { code: "en", policy: "deterministic" },
          to_and_components: [{ to: ["919876543210"], components: { body_1: { type: "text", value: "482915" } } }],
        },
      },
    });
    const withButton = whatsAppOtpBody({ ...config, button: true }, "+919876543210", "482915");
    expect(withButton.payload.template.to_and_components[0]?.components.button_1).toEqual({ subtype: "url", type: "text", value: "482915" });
  });
});

describe("sendOtpWhatsApp", () => {
  it("posts to MSG91 with the auth key", async () => {
    const fetchImpl = answer(200, { status: "success", hasError: false });
    await sendOtpWhatsApp("+919876543210", "482915", { fetchImpl, env: ENV });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(MSG91_WHATSAPP_URL);
    expect((init.headers as Record<string, string>).authkey).toBe("key-1");
  });

  it("an answer that is not JSON counts as not sent", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchImpl = vi.fn().mockResolvedValue(new Response("<html>", { status: 200 }));
    expect((await failure(sendOtpWhatsApp("+919876543210", "482915", { fetchImpl, env: ENV }))).body?.code).toBe("WHATSAPP_SEND_FAILED");
  });

  it("not set up / refused / timed out / offline: 503, the code and number never logged", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await failure(sendOtpWhatsApp("+919876543210", "482915", { env: {} }))).body?.code).toBe("WHATSAPP_NOT_CONFIGURED");
    expect((await failure(sendOtpWhatsApp("+919876543210", "482915", { fetchImpl: answer(400, { status: "fail", hasError: true }), env: ENV }))).body?.code).toBe("WHATSAPP_SEND_FAILED");
    expect((await failure(sendOtpWhatsApp("+919876543210", "482915", { fetchImpl: answer(200, { status: "success", hasError: true }), env: ENV }))).body?.code).toBe("WHATSAPP_SEND_FAILED");
    expect((await failure(sendOtpWhatsApp("+919876543210", "482915", { fetchImpl: answer(500, "oops"), env: ENV }))).statusCode).toBe(503);
    const timeout = vi.fn(async () => {
      throw Object.assign(new Error("t"), { name: "TimeoutError" });
    });
    await failure(sendOtpWhatsApp("+919876543210", "482915", { fetchImpl: timeout, env: ENV }));
    const offline = vi.fn(async () => {
      throw new TypeError("offline");
    });
    await failure(sendOtpWhatsApp("+919876543210", "482915", { fetchImpl: offline, env: ENV }));
    const logged = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(logged).toContain("http_400_error");
    expect(logged).toContain("timeout");
    expect(logged).toContain("network");
    expect(logged).not.toContain("482915");
    expect(logged).not.toContain("9876543210");
  });
});
