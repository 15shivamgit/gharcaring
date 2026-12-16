import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyOtp, verifyTwoFactor } from "./client-api";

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
});
