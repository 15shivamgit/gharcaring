import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "./csp";

const directives = (policy: string) => Object.fromEntries(policy.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));

describe("contentSecurityPolicy", () => {
  it("locks down everything but our origin, Razorpay Checkout and the opt-in tags", () => {
    const d = directives(contentSecurityPolicy());
    expect(d["default-src"]).toEqual(["'self'"]);
    expect(d["object-src"]).toEqual(["'none'"]);
    expect(d["base-uri"]).toEqual(["'self'"]);
    expect(d["form-action"]).toEqual(["'self'"]);
    expect(d["frame-ancestors"]).toEqual(["'none'"]);
    expect(d["frame-src"]).toEqual(["https://*.razorpay.com"]);
    expect(d["script-src"]).toEqual(["'self'", "'unsafe-inline'", "https://checkout.razorpay.com", "https://www.googletagmanager.com", "https://connect.facebook.net"]);
    expect(d["connect-src"]).toContain("https://*.razorpay.com");
    // P4-T03: the map's style, fonts and tiles; its worker comes from our origin.
    expect(d["connect-src"]).toContain("https://api.olamaps.io");
    expect(d["worker-src"]).toEqual(["'self'"]);
    expect(d["connect-src"]).not.toContain("*");
    expect(d["upgrade-insecure-requests"]).toBeUndefined();
  });

  it("allows eval and the reload socket only in development; upgrades only on https", () => {
    const dev = directives(contentSecurityPolicy({ dev: true }));
    expect(dev["script-src"]).toContain("'unsafe-eval'");
    expect(dev["connect-src"]).toContain("ws:");
    expect(directives(contentSecurityPolicy({ https: true }))["upgrade-insecure-requests"]).toEqual([]);
  });
});
