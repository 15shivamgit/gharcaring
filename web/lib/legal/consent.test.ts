import { describe, expect, it } from "vitest";
import {
  CONSENT_BUMPS_KEPT,
  CONSENT_VERSION,
  consentAudience,
  consentVersionAt,
  currentConsentVersion,
  nextConsentVersion,
  pagesToAccept,
  parseConsentState,
  withBump,
  type ConsentState,
} from "./consent";

// AC-T11 (09 §7.3 "Re-consent"): versions from "Requires users to re-accept" publishes.

const state: ConsentState = {
  bumps: [
    { version: "2026-12-10T05:00:00Z", slug: "privacy", partnersOnly: false },
    { version: "2026-12-11T05:00:00Z", slug: "partner-terms", partnersOnly: true },
    { version: "2026-12-12T05:00:00Z", slug: "terms", partnersOnly: false },
    { version: "2026-12-13T05:00:00Z", slug: "privacy", partnersOnly: false },
  ],
};

describe("consent versions", () => {
  it("audiences: customers and partners; staff aren't asked", () => {
    expect(consentAudience("customer")).toBe("customer");
    expect(consentAudience("mechanic")).toBe("partner");
    expect(consentAudience("admin")).toBeNull();
    expect(consentAudience(null)).toBeNull();
  });

  it("parses the stored row; anything else means no bumps", () => {
    expect(parseConsentState(state)).toEqual(state);
    expect(parseConsentState(null)).toEqual({ bumps: [] });
    expect(parseConsentState({ bumps: [{ version: 1 }] })).toEqual({ bumps: [] });
  });

  it("a version is the publish time to the second; never the same twice", () => {
    expect(consentVersionAt(new Date("2026-12-13T10:15:30.123Z"))).toBe("2026-12-13T10:15:30Z");
    expect(nextConsentVersion({ bumps: [] }, new Date("2026-12-13T10:15:30.500Z"))).toBe("2026-12-13T10:15:30Z");
    expect(nextConsentVersion(state, new Date("2026-12-14T00:00:00Z"))).toBe("2026-12-14T00:00:00Z");
    // Same second (or a clock behind): one second after the newest.
    expect(nextConsentVersion(state, new Date("2026-12-13T05:00:00.900Z"))).toBe("2026-12-13T05:00:01Z");
    // A stored version that isn't a time: one second after now.
    expect(nextConsentVersion({ bumps: [{ version: "zzz", slug: "terms", partnersOnly: false }] }, new Date("2026-12-13T05:00:00Z"))).toBe("2026-12-13T05:00:01Z");
  });

  it("keeps the newest bumps only", () => {
    let s: ConsentState = { bumps: [] };
    for (let i = 0; i < CONSENT_BUMPS_KEPT + 3; i++) s = withBump(s, { version: `v${String(i).padStart(2, "0")}`, slug: "terms", partnersOnly: false });
    expect(s.bumps).toHaveLength(CONSENT_BUMPS_KEPT);
    expect(s.bumps[0]!.version).toBe("v03");
  });

  it("the current version: customers skip partner-only bumps; none → the sign-up notice", () => {
    expect(currentConsentVersion(state, "customer")).toBe("2026-12-13T05:00:00Z");
    expect(currentConsentVersion({ bumps: state.bumps.slice(0, 2) }, "customer")).toBe("2026-12-10T05:00:00Z");
    expect(currentConsentVersion({ bumps: state.bumps.slice(0, 2) }, "partner")).toBe("2026-12-11T05:00:00Z");
    expect(currentConsentVersion({ bumps: [] }, "partner")).toBe(CONSENT_VERSION);
  });

  it("pages to accept: changed since the user's version, newest first, each once", () => {
    expect(pagesToAccept(state, "customer", "2026-12-13T05:00:00Z")).toBeNull();
    expect(pagesToAccept(state, "customer", CONSENT_VERSION)).toEqual(["privacy", "terms"]);
    expect(pagesToAccept(state, "partner", CONSENT_VERSION)).toEqual(["privacy", "terms", "partner-terms"]);
    expect(pagesToAccept(state, "partner", "2026-12-12T05:00:00Z")).toEqual(["privacy"]);
    expect(pagesToAccept(state, "customer", null)).toEqual(["privacy", "terms"]);
    // Nothing published with re-accept yet: nobody is asked, whatever they accepted.
    expect(pagesToAccept({ bumps: [] }, "customer", null)).toBeNull();
    expect(pagesToAccept({ bumps: [] }, "customer", CONSENT_VERSION)).toBeNull();
  });
});
