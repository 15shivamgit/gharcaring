import { describe, expect, it, vi } from "vitest";
import { RESEND_URL, readEmailConfig, sendEmail } from "./resend";

// P8-T16 (05 §11): one e-mail through Resend's HTTPS API.

const ENV = { RESEND_API_KEY: "re_key", EMAIL_FROM: "GharCare <no-reply@gharcare.in>" };
const MESSAGE = { to: "a@b.test", subject: "S", text: "T", html: "<p>T</p>", idempotencyKey: "otp-1" };
const answer = (status: number, body: unknown) => vi.fn(async () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status }));

describe("readEmailConfig", () => {
  it("needs the key and a sender address", () => {
    expect(readEmailConfig(ENV)).toEqual({ apiKey: "re_key", from: "GharCare <no-reply@gharcare.in>" });
    expect(readEmailConfig({ ...ENV, EMAIL_FROM: "no-reply@gharcare.in" })?.from).toBe("no-reply@gharcare.in");
    expect(readEmailConfig({ ...ENV, EMAIL_FROM: "GharCare" })).toBeNull();
    expect(readEmailConfig({ ...ENV, EMAIL_FROM: "a@b.in\r\nBcc: x@y.z" })).toBeNull();
    expect(readEmailConfig({ ...ENV, RESEND_API_KEY: " " })).toBeNull();
    expect(readEmailConfig({})).toBeNull();
  });
});

describe("sendEmail", () => {
  it("posts one message with the bearer key and the idempotency key", async () => {
    const fetchImpl = answer(200, { id: "49a3999c" });
    expect(await sendEmail(MESSAGE, { fetchImpl, env: ENV })).toEqual({ ok: true, id: "49a3999c" });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(RESEND_URL);
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe("Bearer re_key");
    expect(headers["idempotency-key"]).toBe("otp-1");
    expect(JSON.parse(String(init.body))).toEqual({ from: ENV.EMAIL_FROM, to: ["a@b.test"], subject: "S", text: "T", html: "<p>T</p>" });
    expect(await sendEmail(MESSAGE, { fetchImpl: answer(200, "not json"), env: ENV })).toEqual({ ok: true, id: null });
  });

  it("answers why it failed, never throwing", async () => {
    expect(await sendEmail(MESSAGE, { env: {} })).toEqual({ ok: false, error: "not_configured" });
    expect(await sendEmail(MESSAGE, { fetchImpl: answer(403, { name: "validation_error" }), env: ENV })).toEqual({ ok: false, error: "http_403_validation_error" });
    expect(await sendEmail(MESSAGE, { fetchImpl: answer(429, { name: "Not A Name!" }), env: ENV })).toEqual({ ok: false, error: "http_429" });
    const timeout = vi.fn(async () => {
      throw Object.assign(new Error("t"), { name: "TimeoutError" });
    });
    expect(await sendEmail(MESSAGE, { fetchImpl: timeout, env: ENV })).toEqual({ ok: false, error: "timeout" });
    const offline = vi.fn(async () => {
      throw new TypeError("offline");
    });
    expect(await sendEmail(MESSAGE, { fetchImpl: offline, env: ENV })).toEqual({ ok: false, error: "network" });
  });
});
