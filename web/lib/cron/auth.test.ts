import { describe, expect, it } from "vitest";
import { checkCronSecret, cronGuard } from "./auth";

// Hostinger cron → /api/cron/<job> (03-data-model §7): the x-cron-secret check.

const SECRET = "s".repeat(40);

describe("checkCronSecret", () => {
  it("accepts only the exact secret", () => {
    expect(checkCronSecret(SECRET, SECRET)).toBe("ok");
    expect(checkCronSecret(`${SECRET}x`, SECRET)).toBe("unauthorized");
    expect(checkCronSecret("short", SECRET)).toBe("unauthorized");
    expect(checkCronSecret(null, SECRET)).toBe("unauthorized");
    expect(checkCronSecret("", SECRET)).toBe("unauthorized");
  });

  it("refuses to run jobs without a proper secret on the server", () => {
    expect(checkCronSecret("anything", undefined)).toBe("not_configured");
    expect(checkCronSecret("", "")).toBe("not_configured");
    expect(checkCronSecret("x".repeat(31), "x".repeat(31))).toBe("not_configured");
  });
});

describe("cronGuard", () => {
  it("answers 401 for a wrong header and lets the right one through", () => {
    const previous = process.env.CRON_SECRET;
    process.env.CRON_SECRET = SECRET;
    try {
      expect(cronGuard(new Request("http://x/api/cron/job", { headers: { "x-cron-secret": "nope" } }))?.status).toBe(401);
      expect(cronGuard(new Request("http://x/api/cron/job", { headers: { "x-cron-secret": SECRET } }))).toBeNull();
      process.env.CRON_SECRET = "";
      expect(cronGuard(new Request("http://x/api/cron/job", { headers: { "x-cron-secret": SECRET } }))?.status).toBe(503);
    } finally {
      process.env.CRON_SECRET = previous;
    }
  });
});
