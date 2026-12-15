import { describe, expect, it } from "vitest";
import { assetLinks, normalizeFingerprint, parseFingerprints } from "./asset-links";
import { isPackageName } from "./apps";

// P7-T11 (02-architecture §5.1): asset links list each Play app's signing-key fingerprints.

const HEX = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
const FP = "A1:B2:C3:D4:E5:F6:07:18:29:3A:4B:5C:6D:7E:8F:90:A1:B2:C3:D4:E5:F6:07:18:29:3A:4B:5C:6D:7E:8F:90";
const FP2 = `${"00:".repeat(31)}FF`;

describe("fingerprints", () => {
  it("normalises plain hex or colon form in any case; refuses anything else", () => {
    expect(normalizeFingerprint(HEX)).toBe(FP);
    expect(normalizeFingerprint(FP.toLowerCase())).toBe(FP);
    expect(normalizeFingerprint(HEX.slice(2))).toBeNull();
    expect(normalizeFingerprint(`${HEX}00`)).toBeNull();
    expect(normalizeFingerprint(HEX.replace("a", "g"))).toBeNull();
  });

  it("splits by commas, spaces or semicolons; drops bad and repeated ones", () => {
    expect(parseFingerprints(undefined)).toEqual([]);
    expect(parseFingerprints("")).toEqual([]);
    expect(parseFingerprints(` ${HEX}, nope;${FP}\n${FP2.toLowerCase()} `)).toEqual([FP, FP2]);
  });
});

describe("assetLinks", () => {
  it("no fingerprints → nothing", () => {
    expect(assetLinks({})).toEqual([]);
  });

  it("one statement per app with fingerprints, default or own package names", () => {
    expect(assetLinks({ TWA_CUSTOMER_SHA256: `${HEX},${FP2}`, TWA_PARTNER_SHA256: FP })).toEqual([
      { relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "in.gharcare.app", sha256_cert_fingerprints: [FP, FP2] } },
      { relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: "in.gharcare.partner", sha256_cert_fingerprints: [FP] } },
    ]);
    const own = assetLinks({ TWA_PARTNER_SHA256: FP, TWA_PARTNER_PACKAGE: " in.gharcare.mechanic ", TWA_CUSTOMER_PACKAGE: "in.gharcare.customer" });
    expect(own.map((s) => s.target.package_name)).toEqual(["in.gharcare.mechanic"]);
  });

  it("a malformed package name is left out", () => {
    expect(assetLinks({ TWA_CUSTOMER_SHA256: FP, TWA_CUSTOMER_PACKAGE: "gharcare" })).toEqual([]);
    expect(assetLinks({ TWA_CUSTOMER_SHA256: FP, TWA_CUSTOMER_PACKAGE: "in.1gharcare" })).toEqual([]);
  });

  it("reads process.env by default", () => {
    expect(Array.isArray(assetLinks())).toBe(true);
  });
});

describe("isPackageName", () => {
  it("two or more parts, each starting with a letter", () => {
    for (const ok of ["in.gharcare.app", "com.example", "in.gharcare.partner_app2"]) expect(isPackageName(ok), ok).toBe(true);
    for (const bad of ["", "gharcare", "in..app", "in.gharcare.", ".in.app", "in.gharcare-app", `in.${"a".repeat(150)}`]) expect(isPackageName(bad), bad).toBe(false);
  });
});
