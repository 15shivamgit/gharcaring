import { describe, expect, it, vi } from "vitest";
import { MFA_DISABLED_PATHS, MFA_SESSION_PATHS, cleanCode, markMfaSession, mfaState, totpKeyFromUri } from "./mfa-rules";

describe("mfaState", () => {
  const at = new Date("2026-12-16T10:00:00Z");
  it("asks nothing of customers, partners and users without a role", () => {
    expect(mfaState("customer", false, null)).toBe("passed");
    expect(mfaState("partner", true, null)).toBe("passed");
    expect(mfaState(null, false, null)).toBe("passed");
  });
  it("lets staff through only on a session that passed the step", () => {
    expect(mfaState("admin", true, at)).toBe("passed");
    expect(mfaState("admin", false, null)).toBe("enrol");
    expect(mfaState("admin", true, null)).toBe("relogin");
  });
});

describe("totpKeyFromUri", () => {
  it("returns the secret upper-cased in groups of four", () => {
    expect(totpKeyFromUri("otpauth://totp/GharCare%20Admin:a?secret=mfrggzdfmztwq2lk&issuer=x")).toBe("MFRG GZDF MZTW Q2LK");
    expect(totpKeyFromUri("otpauth://totp/x?secret=ABCDEF")).toBe("ABCD EF");
  });
  it("is null for a bad URI or one without a secret", () => {
    expect(totpKeyFromUri("not a url")).toBeNull();
    expect(totpKeyFromUri("otpauth://totp/x?issuer=y")).toBeNull();
  });
});

describe("cleanCode", () => {
  it("accepts six digits, spaces removed", () => {
    expect(cleanCode(" 123 456 ", "totp")).toBe("123456");
    expect(cleanCode("12345", "totp")).toBeNull();
    expect(cleanCode("12345a", "totp")).toBeNull();
  });
  it("accepts backup codes of letters, digits and dashes", () => {
    expect(cleanCode("aB3dE-fG5hJ", "backup")).toBe("aB3dE-fG5hJ");
    expect(cleanCode(" aB3dE fG5hJ ", "backup")).toBe("aB3dEfG5hJ");
    expect(cleanCode("short", "backup")).toBeNull();
    expect(cleanCode("bad_code!!", "backup")).toBeNull();
  });
});

describe("markMfaSession", () => {
  it("marks only sessions made by the code / backup-code endpoints", () => {
    vi.useFakeTimers({ now: new Date("2026-12-16T10:00:00Z") });
    try {
      expect(markMfaSession({ token: "t" }, "/two-factor/verify-totp")).toEqual({ token: "t", mfaVerifiedAt: new Date("2026-12-16T10:00:00Z") });
      expect(markMfaSession({ token: "t" }, "/two-factor/verify-backup-code").mfaVerifiedAt).toBeInstanceOf(Date);
      expect(markMfaSession({ token: "t" }, "/phone-number/verify").mfaVerifiedAt).toBeNull();
      expect(markMfaSession({ token: "t" }, undefined).mfaVerifiedAt).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it("never lists a session endpoint as closed", () => {
    for (const path of MFA_DISABLED_PATHS) expect(MFA_SESSION_PATHS.has(path)).toBe(false);
  });
});
