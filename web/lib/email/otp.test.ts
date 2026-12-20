import { describe, expect, it, vi } from "vitest";
import { APIError } from "better-auth/api";
import { buildOtpEmail, sendOtpEmail } from "./otp";

// P8-T16 (05 §11): the sign-in code e-mail, English and Hindi.

describe("buildOtpEmail", () => {
  it("has the code, the 10 minutes and the ignore line, in the screen's language", async () => {
    const en = await buildOtpEmail("482915", "en");
    expect(en.subject).toBe("Your GharCare sign-in code");
    expect(en.text).toContain("482915");
    expect(en.text).toContain("10 minutes");
    expect(en.html).toContain(">482915<");
    expect(en.html).toContain('lang="en"');
    const hi = await buildOtpEmail("482915", "hi");
    expect(hi.subject).toBe("आपका GharCare साइन-इन कोड");
    expect(hi.html).toContain('lang="hi"');
  });

  it("escapes what it puts in HTML", async () => {
    expect((await buildOtpEmail("<b>", "en")).html).toContain("&#60;b&#62;");
  });
});

describe("sendOtpEmail", () => {
  it("one idempotency key per address and code", async () => {
    const send = vi.fn(async () => ({ ok: true as const, id: "x" }));
    await sendOtpEmail("a@b.test", "482915", "en", { send });
    await sendOtpEmail("a@b.test", "482915", "en", { send });
    await sendOtpEmail("a@b.test", "111111", "en", { send });
    const keys = send.mock.calls.map((c) => (c as unknown as [{ idempotencyKey: string; to: string }])[0].idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).not.toBe(keys[2]);
    expect(keys[0]).not.toContain("482915");
  });

  it("a failed send answers 503 and logs only the reason", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const send = vi.fn(async () => ({ ok: false as const, error: "http_403_validation_error" }));
    const error = await sendOtpEmail("a@b.test", "482915", "en", { send }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(APIError);
    expect((error as APIError).body?.code).toBe("EMAIL_SEND_FAILED");
    const logged = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(logged).toContain("http_403_validation_error");
    expect(logged).not.toContain("a@b.test");
    expect(logged).not.toContain("482915");
    log.mockRestore();
  });
});
