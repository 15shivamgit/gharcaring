import { afterEach, describe, expect, it, vi } from "vitest";
import { APIError } from "better-auth/api";
import { MSG91_FLOW_URL } from "./msg91";
import { OTP_SMS_VAR, sendOtpSms } from "./index";

// P1-T02: the sign-in code through MSG91's Flow API (the request itself is tested in msg91.test.ts).

const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function failure(p: Promise<unknown>) {
  const error = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(APIError);
  return error as APIError;
}

describe("sendOtpSms", () => {
  it("sends the OTP template to 91XXXXXXXXXX with the code as `otp`", async () => {
    vi.stubEnv("MSG91_AUTH_KEY", " key-1 ");
    vi.stubEnv("MSG91_TEMPLATE_ID", "otp-template-1");
    const fetchImpl = answer(200, { type: "success", message: "req-1" });
    await sendOtpSms("+919876543210", "482915", { fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(MSG91_FLOW_URL);
    expect((init.headers as Record<string, string>).authkey).toBe("key-1");
    expect(JSON.parse(String(init.body))).toEqual({ template_id: "otp-template-1", short_url: "0", recipients: [{ [OTP_SMS_VAR]: "482915", mobiles: "919876543210" }] });
  });

  it("not set up: 503 SMS_NOT_CONFIGURED, nothing sent, the number never logged", async () => {
    vi.stubEnv("MSG91_AUTH_KEY", "key-1");
    vi.stubEnv("MSG91_TEMPLATE_ID", "");
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchImpl = answer(200, { type: "success" });
    const error = await failure(sendOtpSms("+919876543210", "482915", { fetchImpl }));
    expect(error.statusCode).toBe(503);
    expect(error.body?.code).toBe("SMS_NOT_CONFIGURED");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/9876543210|482915/);
  });

  it("MSG91 refuses: 503 SMS_SEND_FAILED, neither the code nor the number logged", async () => {
    vi.stubEnv("MSG91_AUTH_KEY", "key-1");
    vi.stubEnv("MSG91_TEMPLATE_ID", "otp-template-1");
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = await failure(sendOtpSms("+919876543210", "482915", { fetchImpl: answer(401, { type: "error", message: "bad key" }) }));
    expect(error.statusCode).toBe(503);
    expect(error.body?.code).toBe("SMS_SEND_FAILED");
    expect(log).toHaveBeenCalledWith("[sms] sign-in code not sent: http_401_error");
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/9876543210|482915/);
  });
});
