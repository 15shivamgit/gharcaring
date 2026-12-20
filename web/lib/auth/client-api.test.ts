import { afterEach, describe, expect, it, vi } from "vitest";
import { sendEmailOtp, sendOtp, startGoogleSignIn, verifyEmailOtp, verifyOtp, verifyTwoFactor } from "./client-api";

// P8-T04: the OTP answer says when staff still owe the code step; the code step's errors.

const fetchMock = vi.fn();
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});
const respond = (status: number, body: unknown) => {
  vi.stubGlobal("fetch", fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status })));
};

describe("verifyOtp", () => {
  it("flags the two-step challenge", async () => {
    respond(200, { twoFactorRedirect: true });
    await expect(verifyOtp("9999900001", "123456")).resolves.toEqual({ ok: true, twoFactor: true });
    respond(200, { token: "t" });
    await expect(verifyOtp("9999900001", "123456")).resolves.toEqual({ ok: true });
  });
});

describe("sign-in methods (P8-T16)", () => {
  const headersOf = () => (fetchMock.mock.lastCall as unknown as [string, RequestInit])[1].headers as Record<string, string>;

  it("WhatsApp asks for the WhatsApp channel; SMS sends no channel header", async () => {
    respond(200, { message: "code sent" });
    await expect(sendOtp("+919999900001", "whatsapp")).resolves.toEqual({ ok: true });
    expect(headersOf()["x-otp-channel"]).toBe("whatsapp");
    await sendOtp("+919999900001");
    expect(headersOf()["x-otp-channel"]).toBeUndefined();
  });

  it("e-mail codes: the sign-in type and the screen's language; errors mapped", async () => {
    respond(200, { success: true });
    await expect(sendEmailOtp("a@b.test", "hi")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/auth/email-otp/send-verification-otp", expect.objectContaining({ body: '{"email":"a@b.test","type":"sign-in"}' }));
    expect(headersOf()["x-gharcare-locale"]).toBe("hi");
    respond(400, { code: "INVALID_EMAIL" });
    await expect(sendEmailOtp("bad", "en")).resolves.toEqual({ ok: false, error: "invalidEmail" });
    respond(503, { code: "EMAIL_SEND_FAILED" });
    await expect(sendEmailOtp("a@b.test", "en")).resolves.toEqual({ ok: false, error: "sendEmailFailed" });
    respond(400, { code: "INVALID_OTP" });
    await expect(verifyEmailOtp("a@b.test", "000000")).resolves.toEqual({ ok: false, error: "invalidOtp" });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/auth/sign-in/email-otp", expect.anything());
  });

  it("limits, offline, odd answers", async () => {
    vi.stubGlobal("fetch", fetchMock.mockResolvedValue(new Response("{}", { status: 429, headers: { "X-Retry-After": "42" } })));
    await expect(sendOtp("+919999900001")).resolves.toEqual({ ok: false, error: "rateLimited", retryAfter: 42 });
    vi.stubGlobal("fetch", fetchMock.mockResolvedValue(new Response("{}", { status: 429 })));
    await expect(sendOtp("+919999900001")).resolves.toEqual({ ok: false, error: "rateLimited", retryAfter: undefined });
    vi.stubGlobal("fetch", fetchMock.mockResolvedValue(new Response("not json", { status: 200 })));
    await expect(sendEmailOtp("a@b.test", "en")).resolves.toEqual({ ok: true });
    vi.stubGlobal("fetch", fetchMock.mockResolvedValue(new Response("not json", { status: 500 })));
    await expect(verifyEmailOtp("a@b.test", "123456")).resolves.toEqual({ ok: false, error: "verifyFailed" });
    vi.stubGlobal("fetch", fetchMock.mockResolvedValue(new Response("not json", { status: 200 })));
    await expect(startGoogleSignIn("/en/login/continue", "/en/login")).resolves.toEqual({ ok: false, error: "googleFailed" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(sendOtp("+919999900001")).resolves.toEqual({ ok: false, error: "network" });
  });

  it("Google: only a Google consent URL is followed", async () => {
    respond(200, { url: "https://accounts.google.com/o/oauth2/v2/auth?x=1", redirect: false });
    await expect(startGoogleSignIn("/en/login/continue", "/en/login")).resolves.toEqual({ ok: true, url: "https://accounts.google.com/o/oauth2/v2/auth?x=1" });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/auth/sign-in/social",
      expect.objectContaining({ body: '{"provider":"google","callbackURL":"/en/login/continue","errorCallbackURL":"/en/login","disableRedirect":true}' }),
    );
    respond(200, { url: "https://evil.test/" });
    await expect(startGoogleSignIn("/en/login/continue", "/en/login")).resolves.toEqual({ ok: false, error: "googleFailed" });
    respond(404, { code: "PROVIDER_NOT_FOUND" });
    await expect(startGoogleSignIn("/en/login/continue", "/en/login")).resolves.toEqual({ ok: false, error: "googleFailed" });
    respond(429, {});
    await expect(startGoogleSignIn("/en/login/continue", "/en/login")).resolves.toEqual({ ok: false, error: "rateLimited" });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(startGoogleSignIn("/en/login/continue", "/en/login")).resolves.toEqual({ ok: false, error: "network" });
  });
});

describe("verifyTwoFactor", () => {
  it("posts the code to the app or backup-code endpoint", async () => {
    respond(200, { token: "t" });
    await expect(verifyTwoFactor("totp", "123456")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/auth/two-factor/verify-totp", expect.objectContaining({ method: "POST", body: '{"code":"123456"}' }));
    await verifyTwoFactor("backup", "abcde-fghij");
    expect(fetchMock).toHaveBeenLastCalledWith("/api/auth/two-factor/verify-backup-code", expect.anything());
  });

  it.each([
    [401, { code: "INVALID_CODE" }, "invalidCode"],
    [401, { code: "INVALID_BACKUP_CODE" }, "invalidCode"],
    [401, { code: "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE" }, "restart"],
    [401, { code: "INVALID_TWO_FACTOR_COOKIE" }, "restart"],
    [403, { code: "ACCOUNT_TEMPORARILY_LOCKED" }, "locked"],
    [429, {}, "rateLimited"],
    [500, { code: "SOMETHING_ELSE" }, "failed"],
  ])("%i %o → %s", async (status, body, error) => {
    respond(status, body);
    await expect(verifyTwoFactor("totp", "123456")).resolves.toEqual({ ok: false, error });
  });

  it("no connection → network", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await expect(verifyTwoFactor("totp", "123456")).resolves.toEqual({ ok: false, error: "network" });
  });

  it("an answer that is not JSON → failed", async () => {
    vi.stubGlobal("fetch", fetchMock.mockResolvedValue(new Response("oops", { status: 502 })));
    await expect(verifyTwoFactor("totp", "123456")).resolves.toEqual({ ok: false, error: "failed" });
  });
});
